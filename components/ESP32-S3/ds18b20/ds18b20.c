/**
 * @file ds18b20.c
 * @brief Hardware-timed (RMT) driver for the DS18B20 1-Wire temperature sensor,
 *        ESP-IDF v6.x (driver/rmt_tx.h, driver/rmt_rx.h, driver/rmt_encoder.h).
 *
 * Signal path
 * ------------
 *   GPIO (open-drain, external pull-up)  <---->  RMT TX channel  (generates slots)
 *                                          <---->  RMT RX channel  (measures slots)
 * Both channels are bound to the same GPIO (the v6 replacement of io_loop_back).
 *
 * One transaction
 * ---------------
 *   1. rmt_receive()  arms the RX channel (idle threshold > longest legal level)
 *   2. rmt_transmit() starts the TX burst:  [reset] [write bytes] [read slots]
 *      - reset      : copy encoder, one symbol  {488 us low, 480 us released}
 *      - write bytes: bytes encoder, bit0/bit1 slot symbols, LSB first
 *      - read slots : copy encoder, N x the "write-1" slot symbol (bus released
 *                     after 6 us so the sensor can answer)
 *   3. The task blocks on a binary semaphore that the RX ISR gives when the bus
 *      has been idle for the configured threshold.
 *   4. The captured symbols are decoded (presence pulse, slot low times).
 *
 * There is no bit-banging and no active waiting anywhere in the driver.
 *
 * @copyright Apache-2.0
 */

#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_idf_version.h"
#include "esp_heap_caps.h"

#if ESP_IDF_VERSION < ESP_IDF_VERSION_VAL(6, 0, 0)
#error "ds18b20 requires ESP-IDF v6.0 or newer: the RMT io_loop_back / io_od_mode flags were removed in v6.0"
#endif

#include "driver/gpio.h"
#include "driver/rmt_encoder.h"
#include "driver/rmt_rx.h"
#include "driver/rmt_tx.h"
#include "esp_attr.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "soc/soc_caps.h"

#include "ds18b20.h"

/* -------------------------------------------------------------------------------------------------
 * Constants
 * ---------------------------------------------------------------------------------------------- */

static const char *TAG = "ds18b20";

/* 1-Wire ROM commands */
#define DS18B20_CMD_SEARCH_ROM 0xF0U
#define DS18B20_CMD_MATCH_ROM  0x55U
#define DS18B20_CMD_SKIP_ROM   0xCCU
/* DS18B20 function commands */
#define DS18B20_CMD_CONVERT_T         0x44U
#define DS18B20_CMD_WRITE_SCRATCHPAD  0x4EU
#define DS18B20_CMD_READ_SCRATCHPAD   0xBEU
#define DS18B20_CMD_COPY_SCRATCHPAD   0x48U
#define DS18B20_CMD_READ_POWER_SUPPLY 0xB4U

#define DS18B20_READ_SCRATCHPAD_BITS   (DS18B20_SCRATCHPAD_SIZE * 8U)   /**< 72 */
#define DS18B20_MAX_WRITE_BYTES        (1U + DS18B20_ROM_SIZE + 1U + 3U) /**< 13: ROM cmd + ROM + FN cmd + data */
#define DS18B20_MAX_DEVICES_LIMIT      64U
#define DS18B20_XFER_TIMEOUT_MARGIN_MS 25U
#define DS18B20_LOCK_TIMEOUT_MS        5000U
#define DS18B20_T_READ0_MIN_US         12U /**< slot low time >= this is a '0' bit (read-0 >= 15, write-1 = 6) */
#define DS18B20_SEARCH_ROM_BITS        (DS18B20_ROM_SIZE * 8U)
#define DS18B20_ROM_BITS               (DS18B20_ROM_SIZE * 8U)

/* -------------------------------------------------------------------------------------------------
 * Types
 * ---------------------------------------------------------------------------------------------- */

/** @brief One bus transaction, consumed by the composite RMT encoder. */
typedef struct {
    bool with_reset;   /**< emit the reset/presence window first */
    const uint8_t *wr; /**< bytes to transmit LSB-first (ROM command, function command, data) */
    size_t wr_len;     /**< number of bytes in wr */
    size_t rd_bits;    /**< number of read time slots appended after the write phase */
} ds18b20_txn_t;

/** @brief Stage of the composite encoder (reset -> write -> read -> done). */
typedef enum {
    DS18B20_ENC_STATE_RESET = 0,
    DS18B20_ENC_STATE_WRITE = 1,
    DS18B20_ENC_STATE_READ = 2,
} ds18b20_enc_state_t;

/** @brief Composite RMT encoder: copy encoder (reset, read slots) + bytes encoder (data). */
typedef struct {
    rmt_encoder_t base;                 /**< RMT encoder interface (must be the first member) */
    rmt_encoder_handle_t copy_encoder;  /**< emits pre-built symbols */
    rmt_encoder_handle_t bytes_encoder; /**< emits slot symbols for data bytes */
    const rmt_symbol_word_t *read_slots;/**< table of read-slot symbols (one per bit) */
    ds18b20_enc_state_t state;          /**< current stage of the transaction being encoded */
} ds18b20_rmt_encoder_t;

/** @brief Device object (lives in the bus-owned device table). */
typedef struct ds18b20_device_t ds18b20_device_t;
typedef struct ds18b20_bus_t ds18b20_bus_t;

struct ds18b20_device_t {
    ds18b20_bus_handle_t bus;                                    /**< owning bus */
    uint8_t rom[DS18B20_ROM_SIZE];                               /**< 64-bit ROM code (family code first) */
    bool skip_rom;                                               /**< address with SKIP ROM instead of MATCH ROM */
    bool parasite_power;                                         /**< result of the last Read Power Supply command */
    uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE];                 /**< last CRC-valid scratchpad */
    bool scratchpad_valid;                                       /**< scratchpad holds valid data */
    ds18b20_resolution_t resolution;                             /**< resolution from the last scratchpad (12 bit until read) */
    bool conversion_pending;                                     /**< a conversion was triggered and not yet finished */
    int64_t conversion_start_us;                                 /**< esp_timer timestamp of the trigger */
};

/** @brief Bus object: RMT channels, encoders, sync primitives and the device table. */
struct ds18b20_bus_t {
    gpio_num_t gpio;                 /**< 1-Wire data GPIO */
    rmt_channel_handle_t tx_channel; /**< RMT TX channel */
    rmt_channel_handle_t rx_channel; /**< RMT RX channel */
    rmt_encoder_handle_t copy_encoder;     /**< copy encoder (composite encoder + bit-level bursts) */
    rmt_encoder_handle_t bytes_encoder;    /**< bytes encoder */
    rmt_encoder_handle_t txn_encoder;      /**< composite transaction encoder */
    SemaphoreHandle_t lock;                /**< mutex serialising bus access between tasks */
    SemaphoreHandle_t rx_done;             /**< given by the RX ISR when a reception finished */
    size_t rx_num_symbols;                 /**< symbol count written by the RX ISR */
    rmt_symbol_word_t rx_symbols[DS18B20_RX_SYMBOLS_MAX];            /**< RX capture buffer */
    rmt_symbol_word_t read_slots[DS18B20_READ_SCRATCHPAD_BITS];      /**< pre-built read-slot symbols (internal RAM) */
    uint8_t retry_count;                   /**< automatic retries for transient errors */
    uint32_t poll_interval_ms;             /**< sleep between conversion polls */
    size_t max_devices;                    /**< capacity of the device table */
    size_t device_count;                   /**< number of registered devices */
    ds18b20_device_handle_t devices;       /**< device table (allocated together with the bus) */
};

/** @brief Running state of the Search ROM algorithm (Maxim AN187). */
typedef struct {
    uint8_t rom[DS18B20_ROM_SIZE]; /**< ROM code being assembled */
    int last_discrepancy;          /**< bit position of the last discrepancy taken as 1 */
    bool last_device_flag;         /**< set when the last device of the bus has been found */
} ds18b20_search_t;

/** @brief Context of a "select device + function command (+ data) (+ read bits)" operation. */
typedef struct {
    ds18b20_device_t *dev; /**< target device */
    bool has_cmd;          /**< false: only the ROM command (used for the conversion-busy poll) */
    uint8_t cmd;           /**< function command byte */
    const uint8_t *data;   /**< payload bytes after the command (may be NULL) */
    size_t data_len;       /**< number of payload bytes */
    size_t rd_bits;        /**< read slots after the write phase */
    uint8_t *rx_bits;      /**< LSB-first packed result of the read slots (may be NULL) */
} ds18b20_exec_ctx_t;

/** @brief Signature of an operation that is executed with automatic retries. */
typedef esp_err_t (*ds18b20_op_fn_t)(void *ctx);

/* -------------------------------------------------------------------------------------------------
 * Static data
 * ---------------------------------------------------------------------------------------------- */

/** Write-0 time slot: 62 us low + 8 us recovery (t_LOW0 60..120, t_REC >= 1). */
#define DS18B20_SLOT_W0                                                                                               \
    { .duration0 = DS18B20_T_LOW0_US, .level0 = 0, .duration1 = DS18B20_T_REC_US, .level1 = 1 }

/** Write-1 time slot: 6 us low + 64 us released (t_LOW1 1..15, t_SLOT 60..120). */
#define DS18B20_SLOT_W1                                                                                               \
    { .duration0 = DS18B20_T_LOW1_US, .level0 = 0, .duration1 = DS18B20_T_SLOT_US - DS18B20_T_LOW1_US, .level1 = 1 }

static const rmt_symbol_word_t s_slot_write0 = DS18B20_SLOT_W0;
static const rmt_symbol_word_t s_slot_write1 = DS18B20_SLOT_W1; /* also used as the read slot */

/** Reset pulse (488 us low) followed by the released presence window (480 us). */
static const rmt_symbol_word_t s_reset_symbol = {
    .duration0 = DS18B20_T_RSTL_US,
    .level0 = 0,
    .duration1 = DS18B20_T_RSTH_US,
    .level1 = 1,
};

static const rmt_transmit_config_t s_tx_config = {
    .loop_count = 0,
    .flags.eot_level = 1, /* bus released (high-Z) when the transmitter is idle */
};

/** Dallas/Maxim CRC-8 lookup table, polynomial x^8 + x^5 + x^4 + 1 (reflected 0x8C), LSB-first. */
static const uint8_t s_crc8_table[256] = {
    0x00, 0x5E, 0xBC, 0xE2, 0x61, 0x3F, 0xDD, 0x83, 0xC2, 0x9C, 0x7E, 0x20, 0xA3, 0xFD, 0x1F, 0x41,
    0x9D, 0xC3, 0x21, 0x7F, 0xFC, 0xA2, 0x40, 0x1E, 0x5F, 0x01, 0xE3, 0xBD, 0x3E, 0x60, 0x82, 0xDC,
    0x23, 0x7D, 0x9F, 0xC1, 0x42, 0x1C, 0xFE, 0xA0, 0xE1, 0xBF, 0x5D, 0x03, 0x80, 0xDE, 0x3C, 0x62,
    0xBE, 0xE0, 0x02, 0x5C, 0xDF, 0x81, 0x63, 0x3D, 0x7C, 0x22, 0xC0, 0x9E, 0x1D, 0x43, 0xA1, 0xFF,
    0x46, 0x18, 0xFA, 0xA4, 0x27, 0x79, 0x9B, 0xC5, 0x84, 0xDA, 0x38, 0x66, 0xE5, 0xBB, 0x59, 0x07,
    0xDB, 0x85, 0x67, 0x39, 0xBA, 0xE4, 0x06, 0x58, 0x19, 0x47, 0xA5, 0xFB, 0x78, 0x26, 0xC4, 0x9A,
    0x65, 0x3B, 0xD9, 0x87, 0x04, 0x5A, 0xB8, 0xE6, 0xA7, 0xF9, 0x1B, 0x45, 0xC6, 0x98, 0x7A, 0x24,
    0xF8, 0xA6, 0x44, 0x1A, 0x99, 0xC7, 0x25, 0x7B, 0x3A, 0x64, 0x86, 0xD8, 0x5B, 0x05, 0xE7, 0xB9,
    0x8C, 0xD2, 0x30, 0x6E, 0xED, 0xB3, 0x51, 0x0F, 0x4E, 0x10, 0xF2, 0xAC, 0x2F, 0x71, 0x93, 0xCD,
    0x11, 0x4F, 0xAD, 0xF3, 0x70, 0x2E, 0xCC, 0x92, 0xD3, 0x8D, 0x6F, 0x31, 0xB2, 0xEC, 0x0E, 0x50,
    0xAF, 0xF1, 0x13, 0x4D, 0xCE, 0x90, 0x72, 0x2C, 0x6D, 0x33, 0xD1, 0x8F, 0x0C, 0x52, 0xB0, 0xEE,
    0x32, 0x6C, 0x8E, 0xD0, 0x53, 0x0D, 0xEF, 0xB1, 0xF0, 0xAE, 0x4C, 0x12, 0x91, 0xCF, 0x2D, 0x73,
    0xCA, 0x94, 0x76, 0x28, 0xAB, 0xF5, 0x17, 0x49, 0x08, 0x56, 0xB4, 0xEA, 0x69, 0x37, 0xD5, 0x8B,
    0x57, 0x09, 0xEB, 0xB5, 0x36, 0x68, 0x8A, 0xD4, 0x95, 0xCB, 0x29, 0x77, 0xF4, 0xAA, 0x48, 0x16,
    0xE9, 0xB7, 0x55, 0x0B, 0x88, 0xD6, 0x34, 0x6A, 0x2B, 0x75, 0x97, 0xC9, 0x4A, 0x14, 0xF6, 0xA8,
    0x74, 0x2A, 0xC8, 0x96, 0x15, 0x4B, 0xA9, 0xF7, 0xB6, 0xE8, 0x0A, 0x54, 0xD7, 0x89, 0x6B, 0x35,
};

/* -------------------------------------------------------------------------------------------------
 * CRC-8
 * ---------------------------------------------------------------------------------------------- */

uint8_t ds18b20_crc8(const uint8_t *data, size_t len, uint8_t crc)
{
    if (data == NULL) {
        return crc;
    }
    for (size_t i = 0U; i < len; i++) {
        crc = s_crc8_table[(uint8_t)(crc ^ data[i])];
    }
    return crc;
}

/* -------------------------------------------------------------------------------------------------
 * Composite RMT encoder (copy encoder + bytes encoder)
 * ---------------------------------------------------------------------------------------------- */

/**
 * @brief Encode one transaction stage by stage until the RMT memory is full or the
 *        transaction is complete. Called from task and ISR context by the RMT driver.
 */
static size_t ds18b20_encoder_encode(rmt_encoder_t *encoder, rmt_channel_handle_t channel, const void *primary_data,
                                     size_t data_size, rmt_encode_state_t *ret_state)
{
    ds18b20_rmt_encoder_t *enc = (ds18b20_rmt_encoder_t *)(void *)encoder; /* base is the first member */
    const ds18b20_txn_t *txn = (const ds18b20_txn_t *)primary_data;
    rmt_encode_state_t sub_state;
    size_t encoded_symbols = 0U;
    bool finished = false;

    (void)data_size;

    if ((enc == NULL) || (txn == NULL)) {
        *ret_state |= RMT_ENCODING_COMPLETE;
        return 0U;
    }

    /* Every iteration either advances the stage or stops because the RMT memory is full.
     * At most three stage transitions can happen, so the loop always terminates. */
    while (!finished) {
        sub_state = RMT_ENCODING_RESET;
        switch (enc->state) {
        case DS18B20_ENC_STATE_RESET:
            if (!txn->with_reset) {
                enc->state = DS18B20_ENC_STATE_WRITE;
                break;
            }
            encoded_symbols += enc->copy_encoder->encode(enc->copy_encoder, channel, &s_reset_symbol,
                                                         sizeof(s_reset_symbol), &sub_state);
            if ((sub_state & RMT_ENCODING_COMPLETE) != 0U) {
                enc->state = DS18B20_ENC_STATE_WRITE;
            } else {
                finished = true; /* memory full: resume here on the next call */
            }
            break;

        case DS18B20_ENC_STATE_WRITE:
            if (txn->wr_len == 0U) {
                enc->state = DS18B20_ENC_STATE_READ;
                break;
            }
            encoded_symbols += enc->bytes_encoder->encode(enc->bytes_encoder, channel, txn->wr, txn->wr_len,
                                                          &sub_state);
            if ((sub_state & RMT_ENCODING_COMPLETE) != 0U) {
                enc->state = DS18B20_ENC_STATE_READ;
            } else {
                finished = true;
            }
            break;

        default: /* DS18B20_ENC_STATE_READ */
            if (txn->rd_bits != 0U) {
                encoded_symbols += enc->copy_encoder->encode(enc->copy_encoder, channel, enc->read_slots,
                                                             txn->rd_bits * sizeof(rmt_symbol_word_t), &sub_state);
                if ((sub_state & RMT_ENCODING_COMPLETE) == 0U) {
                    finished = true;
                    break;
                }
            }
            enc->state = DS18B20_ENC_STATE_RESET;
            *ret_state |= RMT_ENCODING_COMPLETE;
            finished = true;
            break;
        }
    }

    return encoded_symbols;
}

static esp_err_t ds18b20_encoder_reset(rmt_encoder_t *encoder)
{
    ds18b20_rmt_encoder_t *enc = (ds18b20_rmt_encoder_t *)(void *)encoder;
    esp_err_t ret;

    enc->state = DS18B20_ENC_STATE_RESET;
    ret = enc->copy_encoder->reset(enc->copy_encoder);
    if (ret != ESP_OK) {
        return ret;
    }
    return enc->bytes_encoder->reset(enc->bytes_encoder);
}

/* The sub-encoders are owned by the bus and deleted in ds18b20_deinit(). */
static esp_err_t ds18b20_encoder_del(rmt_encoder_t *encoder)
{
    free(encoder);
    return ESP_OK;
}

/* -------------------------------------------------------------------------------------------------
 * Bus helpers
 * ---------------------------------------------------------------------------------------------- */

static esp_err_t bus_lock(ds18b20_bus_t *bus)
{
    if (xSemaphoreTake(bus->lock, pdMS_TO_TICKS(DS18B20_LOCK_TIMEOUT_MS)) != pdPASS) {
        return ESP_ERR_TIMEOUT;
    }
    return ESP_OK;
}

static void bus_unlock(ds18b20_bus_t *bus)
{
    (void)xSemaphoreGive(bus->lock);
}

/** ISR callback: a reception finished. */
static bool IRAM_ATTR ds18b20_rmt_rx_done_cb(rmt_channel_handle_t channel, const rmt_rx_done_event_data_t *edata,
                                             void *user_ctx)
{
    ds18b20_bus_t *bus = (ds18b20_bus_t *)user_ctx;
    BaseType_t task_woken = pdFALSE;

    (void)channel;
    bus->rx_num_symbols = (edata->num_symbols <= DS18B20_RX_SYMBOLS_MAX) ? edata->num_symbols : DS18B20_RX_SYMBOLS_MAX;
    (void)xSemaphoreGiveFromISR(bus->rx_done, &task_woken);
    return (task_woken == pdTRUE);
}

/* -------------------------------------------------------------------------------------------------
 * RX decode
 * ---------------------------------------------------------------------------------------------- */

/**
 * @brief Decode captured RMT symbols into a presence flag and read-slot bits.
 *
 * Symbol stream of a transaction with reset:
 *   [leading high?] {reset low, released} [{pdhigh, presence low}] [slot symbols...]
 * Slot symbols: every slot starts with a falling edge (level0 == 0). A read slot
 * carries a '0' when the bus is still low at the sample point (15 us after the
 * slot start), otherwise '1'.
 */
static esp_err_t decode_symbols(const rmt_symbol_word_t *syms, size_t num, bool with_reset, bool *presence,
                                size_t n_write_slots, size_t n_read_slots, uint8_t *rx_bits)
{
    size_t idx = 0U;
    size_t bit_idx = 0U;

    if (with_reset) {
        /* ignore a leading high phase (bus released before the falling edge was captured) */
        while ((idx < num) && (syms[idx].level0 != 0U)) {
            idx++;
        }
        if ((idx >= num) || (syms[idx].duration0 < DS18B20_T_RESET_MIN_US)) {
            return ESP_ERR_INVALID_RESPONSE;
        }
        *presence = false;
        if ((idx + 1U) < num) {
            const rmt_symbol_word_t *reset_sym = &syms[idx];
            const rmt_symbol_word_t *next_sym = &syms[idx + 1U];
            bool is_presence = (reset_sym->duration1 <= DS18B20_T_PRESENCE_DELAY_MAX_US) &&
                               (next_sym->level0 == 0U) && (next_sym->duration0 >= DS18B20_T_PRESENCE_MIN_US);
            if (is_presence) {
                *presence = true;
                idx += 2U;
            } else {
                idx += 1U;
            }
        } else {
            idx += 1U;
        }
    }

    for (size_t slot = 0U; slot < (n_write_slots + n_read_slots); slot++) {
        if (idx >= num) {
            return ESP_ERR_INVALID_RESPONSE; /* stream shorter than the transaction */
        }
        const rmt_symbol_word_t *sym = &syms[idx];
        if (sym->level0 != 0U) {
            return ESP_ERR_INVALID_RESPONSE; /* every time slot starts with a falling edge */
        }
        if (slot < n_write_slots) {
            idx++; /* write slots are driven by the master: one symbol per slot */
            continue;
        }

        uint8_t bit = 1U;
        if (sym->duration0 >= DS18B20_T_READ0_MIN_US) {
            bit = 0U; /* sensor held the bus low through the sample window */
            idx++;
        } else {
            /* the bus went high before the sample point: follow the level at 15 us in case the
             * sensor re-asserts a low level (split symbol) */
            uint32_t t = 0U;
            for (int guard = 0; guard < 4; guard++) {
                sym = &syms[idx];
                if (sym->level0 != 0U) {
                    return ESP_ERR_INVALID_RESPONSE;
                }
                t += sym->duration0;
                if (t >= DS18B20_T_SAMPLE_US) {
                    bit = 0U;
                    idx++;
                    break;
                }
                t += sym->duration1;
                idx++;
                if (t >= DS18B20_T_SAMPLE_US) {
                    bit = 1U;
                    break;
                }
                if (idx >= num) {
                    return ESP_ERR_INVALID_RESPONSE;
                }
            }
        }
        if ((bit != 0U) && (rx_bits != NULL)) {
            rx_bits[bit_idx >> 3] |= (uint8_t)(1U << (bit_idx & 7U));
        }
        bit_idx++;
    }

    return ESP_OK;
}

/* -------------------------------------------------------------------------------------------------
 * Low-level transaction
 * ---------------------------------------------------------------------------------------------- */

/**
 * @brief Run one RMT transaction: arm RX (if needed), start TX, wait for completion, decode.
 *
 * @note The caller must hold bus->lock.
 */
static esp_err_t bus_xfer(ds18b20_bus_t *bus, bool with_reset, rmt_encoder_handle_t encoder, const void *payload,
                          size_t payload_len, size_t n_write_slots, size_t n_read_slots, bool *presence,
                          uint8_t *rx_bits)
{
    rmt_receive_config_t rx_config;
    uint32_t busy_us;
    uint32_t timeout_ms;
    esp_err_t ret;
    bool need_rx;

    if (gpio_get_level(bus->gpio) == 0) {
        return ESP_ERR_INVALID_STATE; /* bus stuck low while released */
    }
    if (presence != NULL) {
        *presence = false;
    }
    if ((n_read_slots > 0U) && (rx_bits != NULL)) {
        memset(rx_bits, 0, (n_read_slots + 7U) / 8U);
    }

    busy_us = (with_reset ? (DS18B20_T_RSTL_US + DS18B20_T_RSTH_US) : 0U) +
              ((uint32_t)(n_write_slots + n_read_slots) * DS18B20_T_SLOT_US);
    timeout_ms = (busy_us + (with_reset ? DS18B20_IDLE_RESET_US : DS18B20_IDLE_DATA_US)) / 1000U +
                 DS18B20_XFER_TIMEOUT_MARGIN_MS;
    need_rx = with_reset || (n_read_slots > 0U);

    if (need_rx) {
        /* discard a stale completion from an earlier timed-out transaction */
        while (xSemaphoreTake(bus->rx_done, 0) == pdPASS) {
            /* nothing to do */
        }
        rx_config.signal_range_min_ns = DS18B20_GLITCH_FILTER_NS;
        rx_config.signal_range_max_ns = (with_reset ? DS18B20_IDLE_RESET_US : DS18B20_IDLE_DATA_US) * 1000U;
        rx_config.flags.en_partial_rx = 0;
        ret = rmt_receive(bus->rx_channel, bus->rx_symbols, sizeof(bus->rx_symbols), &rx_config);
        if (ret != ESP_OK) {
            return ret; /* ESP_ERR_INVALID_STATE: previous reception still running (bus held low) */
        }
    }

    ret = rmt_transmit(bus->tx_channel, encoder, payload, payload_len, &s_tx_config);
    if (ret != ESP_OK) {
        return ret;
    }

    if (!need_rx) {
        return rmt_tx_wait_all_done(bus->tx_channel, (int)timeout_ms);
    }

    if (xSemaphoreTake(bus->rx_done, pdMS_TO_TICKS(timeout_ms)) != pdPASS) {
        /* the bus never became idle: do not touch the RX channel, it completes by itself
         * once the line is released */
        (void)rmt_tx_wait_all_done(bus->tx_channel, (int)timeout_ms);
        return (gpio_get_level(bus->gpio) == 0) ? ESP_ERR_INVALID_STATE : ESP_ERR_TIMEOUT;
    }
    ret = rmt_tx_wait_all_done(bus->tx_channel, (int)timeout_ms);
    if (ret != ESP_OK) {
        return ret;
    }
    return decode_symbols(bus->rx_symbols, bus->rx_num_symbols, with_reset, presence, n_write_slots, n_read_slots,
                          rx_bits);
}

/* -------------------------------------------------------------------------------------------------
 * Retry helper
 * ---------------------------------------------------------------------------------------------- */

/** Errors that may be caused by EMI or a transient timing fault and are worth a retry. */
static bool error_is_transient(esp_err_t err)
{
    switch (err) {
    case ESP_ERR_NOT_FOUND:
    case ESP_ERR_TIMEOUT:
    case ESP_ERR_INVALID_CRC:
    case ESP_ERR_INVALID_RESPONSE:
        return true;
    default:
        return false;
    }
}

static esp_err_t run_with_retry(ds18b20_bus_t *bus, ds18b20_op_fn_t op, void *ctx)
{
    esp_err_t ret = ESP_OK;
    uint32_t attempt = 0U;

    while (true) {
        ret = op(ctx);
        attempt++;
        if ((ret == ESP_OK) || (attempt > bus->retry_count) || !error_is_transient(ret)) {
            break;
        }
    }
    if (ret != ESP_OK) {
        ESP_LOGW(TAG, "operation failed after %u attempt(s): %s", (unsigned)attempt, esp_err_to_name(ret));
    }
    return ret;
}

/* -------------------------------------------------------------------------------------------------
 * Device commands
 * ---------------------------------------------------------------------------------------------- */

/** Build [ROM command][ROM][function command][data] into tx_buf. Caller holds the bus lock. */
static size_t build_tx(const ds18b20_device_t *dev, bool has_cmd, uint8_t cmd, const uint8_t *data, size_t data_len,
                       uint8_t *tx_buf)
{
    size_t n = 0U;

    if (dev->skip_rom) {
        tx_buf[n++] = DS18B20_CMD_SKIP_ROM;
    } else {
        tx_buf[n++] = DS18B20_CMD_MATCH_ROM;
        memcpy(&tx_buf[n], dev->rom, DS18B20_ROM_SIZE);
        n += DS18B20_ROM_SIZE;
    }
    if (has_cmd) {
        tx_buf[n++] = cmd;
        if ((data != NULL) && (data_len > 0U)) {
            memcpy(&tx_buf[n], data, data_len);
            n += data_len;
        }
    }
    return n;
}

/** Execute one "select + command" transaction (no retry). Caller holds the bus lock. */
static esp_err_t exec_once(ds18b20_exec_ctx_t *ctx)
{
    uint8_t tx_buf[DS18B20_MAX_WRITE_BYTES];
    ds18b20_txn_t txn;
    bool presence = false;
    esp_err_t ret;

    txn.with_reset = true;
    txn.wr = tx_buf;
    txn.wr_len = build_tx(ctx->dev, ctx->has_cmd, ctx->cmd, ctx->data, ctx->data_len, tx_buf);
    txn.rd_bits = ctx->rd_bits;

    ret = bus_xfer(ctx->dev->bus, true, ctx->dev->bus->txn_encoder, &txn, sizeof(txn), txn.wr_len * 8U,
                   ctx->rd_bits, &presence, ctx->rx_bits);
    if (ret != ESP_OK) {
        return ret;
    }
    if (!presence) {
        return ESP_ERR_NOT_FOUND;
    }
    return ESP_OK;
}

static esp_err_t op_exec(void *ctx)
{
    return exec_once((ds18b20_exec_ctx_t *)ctx);
}

/** Execute a device command with automatic retries. Caller holds the bus lock. */
static esp_err_t exec_with_retry(ds18b20_device_t *dev, bool has_cmd, uint8_t cmd, const uint8_t *data,
                                 size_t data_len, size_t rd_bits, uint8_t *rx_bits)
{
    ds18b20_exec_ctx_t ctx;

    ctx.dev = dev;
    ctx.has_cmd = has_cmd;
    ctx.cmd = cmd;
    ctx.data = data;
    ctx.data_len = data_len;
    ctx.rd_bits = rd_bits;
    ctx.rx_bits = rx_bits;

    return run_with_retry(dev->bus, op_exec, &ctx);
}

/** Read the scratchpad once and verify CRC-8 and the configuration byte. Caller holds the bus lock. */
static esp_err_t read_scratchpad_once(ds18b20_device_t *dev)
{
    uint8_t rx_bits[DS18B20_SCRATCHPAD_SIZE];
    uint8_t crc;
    esp_err_t ret;

    ds18b20_exec_ctx_t ctx = {
        .dev = dev,
        .has_cmd = true,
        .cmd = DS18B20_CMD_READ_SCRATCHPAD,
        .data = NULL,
        .data_len = 0U,
        .rd_bits = DS18B20_READ_SCRATCHPAD_BITS,
        .rx_bits = rx_bits,
    };
    ret = exec_once(&ctx);
    if (ret != ESP_OK) {
        return ret;
    }
    crc = ds18b20_crc8(rx_bits, DS18B20_SCRATCHPAD_SIZE - 1U, 0U);
    if (crc != rx_bits[DS18B20_SCRATCHPAD_SIZE - 1U]) {
        return ESP_ERR_INVALID_CRC;
    }
    if ((rx_bits[4] & 0x9FU) != 0x1FU) {
        return ESP_ERR_INVALID_RESPONSE; /* configuration byte: TM=0 and bits 4..0 must be 1 */
    }
    memcpy(dev->scratchpad, rx_bits, DS18B20_SCRATCHPAD_SIZE);
    dev->scratchpad_valid = true;
    dev->resolution = (ds18b20_resolution_t)(9 + (int)((rx_bits[4] >> 5) & 0x03U));
    return ESP_OK;
}

static esp_err_t op_read_scratchpad(void *ctx)
{
    return read_scratchpad_once((ds18b20_device_t *)ctx);
}

static esp_err_t read_scratchpad_with_retry(ds18b20_device_t *dev)
{
    return run_with_retry(dev->bus, op_read_scratchpad, dev);
}

static esp_err_t read_power_supply_locked(ds18b20_device_t *dev)
{
    uint8_t rx_bit = 0U;
    esp_err_t ret;

    ret = exec_with_retry(dev, true, DS18B20_CMD_READ_POWER_SUPPLY, NULL, 0U, 1U, &rx_bit);
    if (ret != ESP_OK) {
        return ret;
    }
    dev->parasite_power = ((rx_bit & 1U) == 0U);
    return ESP_OK;
}

/* -------------------------------------------------------------------------------------------------
 * Search ROM (Maxim AN187)
 * ---------------------------------------------------------------------------------------------- */

static uint8_t rom_get_bit(const uint8_t *rom, int bit)
{
    return (uint8_t)((rom[bit >> 3] >> (bit & 7)) & 1U);
}

static void rom_set_bit(uint8_t *rom, int bit, uint8_t value)
{
    if (value != 0U) {
        rom[bit >> 3] |= (uint8_t)(1U << (bit & 7));
    } else {
        rom[bit >> 3] &= (uint8_t)~(1U << (bit & 7));
    }
}

/**
 * @brief Find the next device on the bus. Caller holds the bus lock.
 * @return ESP_OK (ROM in search->rom) or ESP_ERR_NOT_FOUND when the search is finished.
 */
static esp_err_t search_next_locked(ds18b20_bus_t *bus, ds18b20_search_t *search)
{
    rmt_symbol_word_t slots[3];
    ds18b20_txn_t txn;
    uint8_t rx_bits = 0U;
    uint8_t rom_cmd = DS18B20_CMD_SEARCH_ROM;
    bool presence = false;
    int last_zero = 0;
    uint8_t prev_dir = 0U;
    esp_err_t ret;

    if (search->last_device_flag) {
        return ESP_ERR_NOT_FOUND;
    }

    /* reset + 0xF0 */
    txn.with_reset = true;
    txn.wr = &rom_cmd;
    txn.wr_len = 1U;
    txn.rd_bits = 0U;
    ret = bus_xfer(bus, true, bus->txn_encoder, &txn, sizeof(txn), 8U, 0U, &presence, NULL);
    if (ret != ESP_OK) {
        return ret;
    }
    if (!presence) {
        search->last_device_flag = true;
        return ESP_ERR_NOT_FOUND;
    }

    /* NOTE: search->rom is intentionally NOT cleared here. Bits before last_discrepancy
     * must repeat the path of the previous pass (Maxim AN187). op_scan() clears it once. */
    last_zero = 0;

    for (int bit = 0; bit < (int)DS18B20_SEARCH_ROM_BITS; bit++) {
        size_t n_write = 0U;

        /* the direction bit decided for the previous ROM bit is written first */
        if (bit > 0) {
            slots[0] = (prev_dir != 0U) ? s_slot_write1 : s_slot_write0;
            n_write = 1U;
        }
        slots[n_write] = s_slot_write1;      /* read slot: ROM bit */
        slots[n_write + 1U] = s_slot_write1; /* read slot: complement of the ROM bit */

        rx_bits = 0U;
        ret = bus_xfer(bus, false, bus->copy_encoder, slots, (n_write + 2U) * sizeof(rmt_symbol_word_t), n_write, 2U,
                       NULL, &rx_bits);
        if (ret != ESP_OK) {
            return ret;
        }

        uint8_t id_bit = rx_bits & 1U;
        uint8_t id_bit_comp = (uint8_t)((rx_bits >> 1) & 1U);
        uint8_t dir;

        if ((id_bit == 1U) && (id_bit_comp == 1U)) {
            return ESP_ERR_INVALID_RESPONSE; /* no device on the bus */
        }
        if ((id_bit == 0U) && (id_bit_comp == 0U)) {
            /* discrepancy: take the path recorded in the previous pass */
            if (bit < search->last_discrepancy) {
                dir = rom_get_bit(search->rom, bit);
            } else if (bit == search->last_discrepancy) {
                dir = 1U;
            } else {
                dir = 0U;
            }
            if (dir == 0U) {
                last_zero = bit;
            }
        } else {
            dir = id_bit;
        }
        rom_set_bit(search->rom, bit, dir);
        prev_dir = dir;
    }

    /* write the direction bit of ROM bit 63 */
    slots[0] = (prev_dir != 0U) ? s_slot_write1 : s_slot_write0;
    ret = bus_xfer(bus, false, bus->copy_encoder, slots, sizeof(rmt_symbol_word_t), 1U, 0U, NULL, NULL);
    if (ret != ESP_OK) {
        return ret;
    }

    search->last_discrepancy = last_zero;
    if (last_zero == 0) {
        search->last_device_flag = true;
    }
    if (ds18b20_crc8(search->rom, DS18B20_ROM_SIZE - 1U, 0U) != search->rom[DS18B20_ROM_SIZE - 1U]) {
        return ESP_ERR_INVALID_CRC;
    }
    return ESP_OK;
}

/** Context for a complete scan (so that the whole scan is retried on transient errors). */
typedef struct {
    ds18b20_bus_t *bus;
    ds18b20_device_handle_t *devices;
    size_t max_devices;
} scan_ctx_t;

static esp_err_t op_scan(void *ctx)
{
    scan_ctx_t *scan = (scan_ctx_t *)ctx;
    ds18b20_bus_t *bus = scan->bus;
    ds18b20_search_t search;
    esp_err_t ret = ESP_OK;

    memset(&search, 0, sizeof(search));
    bus->device_count = 0U;

    while (true) {
        ret = search_next_locked(bus, &search);
        if (ret == ESP_ERR_NOT_FOUND) {
            ret = ESP_OK;
            break;
        }
        if (ret != ESP_OK) {
            break;
        }
        if (search.rom[0] != DS18B20_FAMILY_CODE) {
            continue; /* not a DS18B20: skip but keep searching */
        }
        if (bus->device_count >= bus->max_devices) {
            break;
        }
        ds18b20_device_t *dev = &bus->devices[bus->device_count];
        memset(dev, 0, sizeof(*dev));
        dev->bus = bus;
        memcpy(dev->rom, search.rom, DS18B20_ROM_SIZE);
        dev->skip_rom = false;
        dev->resolution = DS18B20_RESOLUTION_12_BIT;
        ret = read_power_supply_locked(dev);
        if (ret != ESP_OK) {
            break;
        }
        if ((scan->devices != NULL) && (bus->device_count < scan->max_devices)) {
            scan->devices[bus->device_count] = dev;
        }
        bus->device_count++;
    }

    if (ret != ESP_OK) {
        bus->device_count = 0U; /* do not leave a partially filled table behind */
        return ret;
    }
    if (bus->device_count == 0U) {
        return ESP_ERR_NOT_FOUND;
    }
    if (scan->devices != NULL) {
        for (size_t i = bus->device_count; i < scan->max_devices; i++) {
            scan->devices[i] = NULL;
        }
    }
    return ESP_OK;
}

/* -------------------------------------------------------------------------------------------------
 * Lifecycle
 * ---------------------------------------------------------------------------------------------- */

esp_err_t ds18b20_init(const ds18b20_config_t *cfg, ds18b20_bus_handle_t *ret_bus)
{
    ds18b20_bus_t *bus = NULL;
    ds18b20_rmt_encoder_t *txn_encoder = NULL;
    rmt_bytes_encoder_config_t bytes_cfg;
    rmt_copy_encoder_config_t copy_cfg = {0};
    rmt_tx_channel_config_t tx_cfg;
    rmt_rx_channel_config_t rx_cfg;
    rmt_rx_event_callbacks_t rx_cbs;
    gpio_config_t io_cfg;
    esp_err_t ret;

    if (ret_bus == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    *ret_bus = NULL;
    if ((cfg == NULL) || !GPIO_IS_VALID_OUTPUT_GPIO(cfg->gpio_num) ||
        (cfg->max_devices == 0U) || (cfg->max_devices > DS18B20_MAX_DEVICES_LIMIT)) {
        return ESP_ERR_INVALID_ARG;
    }

    /* Single allocation: bus context + device table (zero-allocation at runtime). */
    /* ISR callback state, RX symbols and encoder read slots must stay in internal SRAM. */
    bus = heap_caps_calloc(1U, sizeof(*bus) + cfg->max_devices * sizeof(ds18b20_device_t),
                           MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (bus == NULL) {
        return ESP_ERR_NO_MEM;
    }
    bus->devices = (ds18b20_device_handle_t)(void *)(bus + 1);
    bus->gpio = cfg->gpio_num;
    bus->max_devices = cfg->max_devices;
    bus->retry_count = cfg->retry_count;
    bus->poll_interval_ms = (cfg->poll_interval_ms != 0U) ? cfg->poll_interval_ms : DS18B20_DEFAULT_POLL_INTERVAL_MS;
    for (size_t i = 0U; i < DS18B20_READ_SCRATCHPAD_BITS; i++) {
        bus->read_slots[i] = s_slot_write1;
    }

    /* 1. GPIO: open-drain input+output, no internal pull-up (external 4.7k / 2.2k required).
     *    The output register is set to 1 (released) before the output is enabled. */
    (void)gpio_set_level(bus->gpio, 1U);
    io_cfg.pin_bit_mask = (uint64_t)1U << (uint32_t)bus->gpio;
    io_cfg.mode = GPIO_MODE_INPUT_OUTPUT_OD;
    io_cfg.pull_up_en = GPIO_PULLUP_DISABLE;
    io_cfg.pull_down_en = GPIO_PULLDOWN_DISABLE;
    io_cfg.intr_type = GPIO_INTR_DISABLE;
    ret = gpio_config(&io_cfg);
    if (ret != ESP_OK) {
        goto fail;
    }
    (void)gpio_set_level(bus->gpio, 1U);

    /* 2. Encoders: bytes encoder for data bytes, copy encoder for pre-built symbols and a
     *    composite encoder that emits a whole transaction (reset + write + read). */
    bytes_cfg.bit0 = s_slot_write0;
    bytes_cfg.bit1 = s_slot_write1;
    bytes_cfg.flags.msb_first = 0; /* 1-Wire transmits the least significant bit first */
    ret = rmt_new_bytes_encoder(&bytes_cfg, &bus->bytes_encoder);
    if (ret != ESP_OK) {
        goto fail;
    }
    ret = rmt_new_copy_encoder(&copy_cfg, &bus->copy_encoder);
    if (ret != ESP_OK) {
        goto fail;
    }
    txn_encoder = heap_caps_calloc(1U, sizeof(*txn_encoder), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (txn_encoder == NULL) {
        ret = ESP_ERR_NO_MEM;
        goto fail;
    }
    txn_encoder->base.encode = ds18b20_encoder_encode;
    txn_encoder->base.reset = ds18b20_encoder_reset;
    txn_encoder->base.del = ds18b20_encoder_del;
    txn_encoder->copy_encoder = bus->copy_encoder;
    txn_encoder->bytes_encoder = bus->bytes_encoder;
    txn_encoder->read_slots = bus->read_slots;
    txn_encoder->state = DS18B20_ENC_STATE_RESET;
    bus->txn_encoder = &txn_encoder->base;

    /* 3. RMT channels, both bound to the same GPIO (the v6 replacement of io_loop_back).
     *    The RX channel enables the GPIO input path, the TX channel the output path. */
    rx_cfg.gpio_num = bus->gpio;
    rx_cfg.clk_src = RMT_CLK_SRC_DEFAULT;
    rx_cfg.resolution_hz = DS18B20_RMT_RESOLUTION_HZ;
    rx_cfg.mem_block_symbols = SOC_RMT_MEM_WORDS_PER_CHANNEL;
    rx_cfg.intr_priority = 0;
    rx_cfg.flags.invert_in = 0;
    rx_cfg.flags.with_dma = 0;
    rx_cfg.flags.allow_pd = 0;

    tx_cfg.gpio_num = bus->gpio;
    tx_cfg.clk_src = RMT_CLK_SRC_DEFAULT;
    tx_cfg.resolution_hz = DS18B20_RMT_RESOLUTION_HZ;
    tx_cfg.mem_block_symbols = SOC_RMT_MEM_WORDS_PER_CHANNEL;
    tx_cfg.trans_queue_depth = 4U;
    tx_cfg.intr_priority = 0;
    tx_cfg.flags.invert_out = 0;
    tx_cfg.flags.with_dma = 0;
    tx_cfg.flags.allow_pd = 0;
    tx_cfg.flags.init_level = 1; /* bus released from the moment the channel exists */

    ret = rmt_new_rx_channel(&rx_cfg, &bus->rx_channel);
    if (ret != ESP_OK) {
        goto fail;
    }
    ret = rmt_new_tx_channel(&tx_cfg, &bus->tx_channel);
    if (ret != ESP_OK) {
        goto fail;
    }
    /* ESP-IDF v6: open-drain has to be enabled explicitly (io_od_mode was removed). */
    ret = gpio_od_enable(bus->gpio);
    if (ret != ESP_OK) {
        goto fail;
    }
    ret = gpio_set_pull_mode(bus->gpio, GPIO_FLOATING);
    if (ret != ESP_OK) {
        goto fail;
    }

    /* 4. Synchronisation primitives, ISR callback and channel enable. */
    bus->lock = xSemaphoreCreateMutex();
    bus->rx_done = xSemaphoreCreateBinary();
    if ((bus->lock == NULL) || (bus->rx_done == NULL)) {
        ret = ESP_ERR_NO_MEM;
        goto fail;
    }
    rx_cbs.on_recv_done = ds18b20_rmt_rx_done_cb;
    ret = rmt_rx_register_event_callbacks(bus->rx_channel, &rx_cbs, bus);
    if (ret != ESP_OK) {
        goto fail;
    }
    ret = rmt_enable(bus->rx_channel);
    if (ret != ESP_OK) {
        goto fail;
    }
    ret = rmt_enable(bus->tx_channel);
    if (ret != ESP_OK) {
        goto fail;
    }

    *ret_bus = bus;
    return ESP_OK;

fail:
    (void)ds18b20_deinit(bus);
    return ret;
}

esp_err_t ds18b20_deinit(ds18b20_bus_handle_t bus)
{
    if (bus == NULL) {
        return ESP_OK;
    }
    if (bus->tx_channel != NULL) {
        (void)rmt_disable(bus->tx_channel);
        (void)rmt_del_channel(bus->tx_channel);
        bus->tx_channel = NULL;
    }
    if (bus->rx_channel != NULL) {
        (void)rmt_disable(bus->rx_channel);
        (void)rmt_del_channel(bus->rx_channel);
        bus->rx_channel = NULL;
    }
    if (bus->txn_encoder != NULL) {
        (void)rmt_del_encoder(bus->txn_encoder);
        bus->txn_encoder = NULL;
    }
    if (bus->bytes_encoder != NULL) {
        (void)rmt_del_encoder(bus->bytes_encoder);
        bus->bytes_encoder = NULL;
    }
    if (bus->copy_encoder != NULL) {
        (void)rmt_del_encoder(bus->copy_encoder);
        bus->copy_encoder = NULL;
    }
    if (bus->lock != NULL) {
        vSemaphoreDelete(bus->lock);
        bus->lock = NULL;
    }
    if (bus->rx_done != NULL) {
        vSemaphoreDelete(bus->rx_done);
        bus->rx_done = NULL;
    }
    (void)gpio_od_disable(bus->gpio);
    free(bus);
    return ESP_OK;
}

/* -------------------------------------------------------------------------------------------------
 * Device discovery
 * ---------------------------------------------------------------------------------------------- */

esp_err_t ds18b20_scan(ds18b20_bus_handle_t bus, ds18b20_device_handle_t *devices, size_t max_devices, size_t *found)
{
    scan_ctx_t ctx;
    esp_err_t ret;

    if ((bus == NULL) || (found == NULL) || ((devices == NULL) && (max_devices != 0U))) {
        return ESP_ERR_INVALID_ARG;
    }
    if (devices != NULL) {
        memset(devices, 0, max_devices * sizeof(*devices));
    }
    *found = 0U;

    ctx.bus = bus;
    ctx.devices = devices;
    ctx.max_devices = max_devices;

    ret = bus_lock(bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = run_with_retry(bus, op_scan, &ctx);
    bus_unlock(bus);

    if (ret == ESP_OK) {
        *found = bus->device_count;
    }
    return ret;
}

esp_err_t ds18b20_init_single(ds18b20_bus_handle_t bus, ds18b20_device_handle_t *ret_device)
{
    ds18b20_device_t *dev;
    esp_err_t ret;

    if ((bus == NULL) || (ret_device == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    *ret_device = NULL;
    ret = bus_lock(bus);
    if (ret != ESP_OK) {
        return ret;
    }

    bus->device_count = 0U;
    dev = &bus->devices[0];
    memset(dev, 0, sizeof(*dev));
    dev->bus = bus;
    dev->skip_rom = true;
    dev->resolution = DS18B20_RESOLUTION_12_BIT;

    /* presence check: reset + SKIP ROM, no function command */
    ret = exec_with_retry(dev, false, 0U, NULL, 0U, 0U, NULL);
    if (ret == ESP_OK) {
        ret = read_power_supply_locked(dev);
    }
    if (ret == ESP_OK) {
        bus->device_count = 1U;
        *ret_device = dev;
    }
    bus_unlock(bus);
    return ret;
}

ds18b20_bus_handle_t ds18b20_device_get_bus(ds18b20_device_handle_t device)
{
    return (device != NULL) ? device->bus : NULL;
}

esp_err_t ds18b20_get_rom(ds18b20_device_handle_t device, uint8_t rom[DS18B20_ROM_SIZE])
{
    if ((device == NULL) || (rom == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    if (device->skip_rom) {
        return ESP_ERR_INVALID_STATE;
    }
    memcpy(rom, device->rom, DS18B20_ROM_SIZE);
    return ESP_OK;
}

esp_err_t ds18b20_rom_to_string(ds18b20_device_handle_t device, char *str)
{
    size_t pos = 0U;

    if ((device == NULL) || (str == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    if (device->skip_rom) {
        return ESP_ERR_INVALID_STATE;
    }
    for (size_t i = 0U; i < DS18B20_ROM_SIZE; i++) {
        int written = snprintf(&str[pos], DS18B20_ROM_STRING_SIZE - pos, (i < (DS18B20_ROM_SIZE - 1U)) ? "%02x." : "%02x",
                               (unsigned)device->rom[i]);
        if ((written < 0) || ((size_t)written >= (DS18B20_ROM_STRING_SIZE - pos))) {
            return ESP_ERR_INVALID_RESPONSE;
        }
        pos += (size_t)written;
    }
    return ESP_OK;
}

/* -------------------------------------------------------------------------------------------------
 * Temperature conversion
 * ---------------------------------------------------------------------------------------------- */

/** True when any device on the bus runs a parasite-powered conversion at the moment. */
static bool bus_parasite_conversion_pending(const ds18b20_bus_t *bus)
{
    for (size_t i = 0U; i < bus->device_count; i++) {
        const ds18b20_device_t *dev = &bus->devices[i];
        if (dev->conversion_pending && dev->parasite_power) {
            return true;
        }
    }
    return false;
}

esp_err_t ds18b20_trigger_conversion(ds18b20_device_handle_t device)
{
    esp_err_t ret;

    if (device == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    if (device->parasite_power) {
        return ESP_ERR_NOT_SUPPORTED; /* no strong pull-up control is available */
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = exec_with_retry(device, true, DS18B20_CMD_CONVERT_T, NULL, 0U, 0U, NULL);
    if (ret == ESP_OK) {
        device->conversion_pending = true;
        device->conversion_start_us = esp_timer_get_time();
    }
    bus_unlock(device->bus);
    return ret;
}

esp_err_t ds18b20_trigger_conversion_all(ds18b20_bus_handle_t bus)
{
    ds18b20_device_t fake;
    int64_t now;
    esp_err_t ret;

    if (bus == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    ret = bus_lock(bus);
    if (ret != ESP_OK) {
        return ret;
    }
    if (bus->device_count == 0U) {
        bus_unlock(bus);
        return ESP_ERR_NOT_FOUND;
    }
    for (size_t i = 0U; i < bus->device_count; i++) {
        if (bus->devices[i].parasite_power) {
            bus_unlock(bus);
            return ESP_ERR_NOT_SUPPORTED; /* SKIP ROM would require strong pull-up for this sensor */
        }
    }
    /* SKIP ROM + Convert T is executed by every sensor on the bus */
    memset(&fake, 0, sizeof(fake));
    fake.bus = bus;
    fake.skip_rom = true;
    ret = exec_with_retry(&fake, true, DS18B20_CMD_CONVERT_T, NULL, 0U, 0U, NULL);
    if (ret == ESP_OK) {
        now = esp_timer_get_time();
        for (size_t i = 0U; i < bus->device_count; i++) {
            bus->devices[i].conversion_pending = true;
            bus->devices[i].conversion_start_us = now;
        }
    }
    bus_unlock(bus);
    return ret;
}

esp_err_t ds18b20_is_conversion_done(ds18b20_device_handle_t device, bool *done)
{
    uint8_t rx_bit = 1U;
    int64_t elapsed_us;
    uint32_t conv_ms;
    esp_err_t ret;

    if ((device == NULL) || (done == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    *done = false;
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    if (!device->conversion_pending) {
        *done = true;
        bus_unlock(device->bus);
        return ESP_OK;
    }

    conv_ms = ds18b20_conversion_time_ms(device->resolution);
    elapsed_us = esp_timer_get_time() - device->conversion_start_us;
    if (device->parasite_power || bus_parasite_conversion_pending(device->bus)) {
        /* Polling would pull the bus low and starve a parasite-powered sensor that is still
         * converting (this device or any other on the same bus): rely on the nominal time. */
        *done = (elapsed_us >= (int64_t)(conv_ms * 1000U));
    } else {
        ret = exec_with_retry(device, false, 0U, NULL, 0U, 1U, &rx_bit);
        if (ret == ESP_OK) {
            *done = ((rx_bit & 1U) != 0U); /* 0 = still converting, 1 = finished */
        }
    }
    if ((ret == ESP_OK) && *done) {
        device->conversion_pending = false;
    }
    bus_unlock(device->bus);
    return ret;
}

esp_err_t ds18b20_wait_for_conversion(ds18b20_device_handle_t device)
{
    uint32_t conv_ms;
    int64_t deadline_us;
    TickType_t delay_ticks;
    bool done = false;
    bool pending;
    esp_err_t ret;

    if (device == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    pending = device->conversion_pending;
    conv_ms = ds18b20_conversion_time_ms(device->resolution);
    deadline_us = device->conversion_start_us + (int64_t)(2U * conv_ms * 1000U);
    bus_unlock(device->bus);

    if (!pending) {
        return ESP_OK;
    }
    delay_ticks = pdMS_TO_TICKS(device->bus->poll_interval_ms);
    if (delay_ticks == 0U) {
        delay_ticks = 1U;
    }

    while (!done) {
        if (esp_timer_get_time() >= deadline_us) {
            return ESP_ERR_TIMEOUT;
        }
        ret = ds18b20_is_conversion_done(device, &done);
        if ((ret != ESP_OK) || done) {
            return ret;
        }
        /* the task sleeps; the CPU and the bus stay available to other tasks */
        vTaskDelay(delay_ticks);
    }
    return ESP_OK;
}

esp_err_t ds18b20_read_scratchpad(ds18b20_device_handle_t device, uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE])
{
    esp_err_t ret;

    if ((device == NULL) || (scratchpad == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = read_scratchpad_with_retry(device);
    if (ret == ESP_OK) {
        memcpy(scratchpad, device->scratchpad, DS18B20_SCRATCHPAD_SIZE);
    }
    bus_unlock(device->bus);
    return ret;
}

float ds18b20_scratchpad_to_celsius(const uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE])
{
    uint16_t raw;
    uint8_t undefined_bits;
    uint16_t mask;
    int16_t signed_raw;

    if (scratchpad == NULL) {
        return 0.0f;
    }
    raw = (uint16_t)((uint16_t)scratchpad[0] | (uint16_t)((uint16_t)scratchpad[1] << 8));
    /* bits below the configured resolution are undefined: mask them out */
    undefined_bits = (uint8_t)(3U - ((scratchpad[4] >> 5) & 0x03U));
    mask = (uint16_t)~((uint16_t)((1U << undefined_bits) - 1U));
    signed_raw = (int16_t)(raw & mask);
    return (float)signed_raw / 16.0f;
}

esp_err_t ds18b20_read_temperature(ds18b20_device_handle_t device, float *temperature_c)
{
    uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE];
    bool pending;
    esp_err_t ret;

    if ((device == NULL) || (temperature_c == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    pending = device->conversion_pending;
    bus_unlock(device->bus);

    if (!pending) {
        /* without a fresh conversion the sensor would report its power-on value (+85 degC) */
        ret = ds18b20_trigger_conversion(device);
        if (ret != ESP_OK) {
            return ret;
        }
    }
    ret = ds18b20_wait_for_conversion(device);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = ds18b20_read_scratchpad(device, scratchpad);
    if (ret == ESP_OK) {
        *temperature_c = ds18b20_scratchpad_to_celsius(scratchpad);
    }
    return ret;
}

/* -------------------------------------------------------------------------------------------------
 * Configuration (resolution, alarm thresholds, power mode)
 * ---------------------------------------------------------------------------------------------- */

uint32_t ds18b20_conversion_time_ms(ds18b20_resolution_t resolution)
{
    switch (resolution) {
    case DS18B20_RESOLUTION_9_BIT:
        return 94U;
    case DS18B20_RESOLUTION_10_BIT:
        return 188U;
    case DS18B20_RESOLUTION_11_BIT:
        return 375U;
    case DS18B20_RESOLUTION_12_BIT:
    default:
        return 750U;
    }
}

esp_err_t ds18b20_get_resolution(ds18b20_device_handle_t device, ds18b20_resolution_t *resolution)
{
    esp_err_t ret;

    if ((device == NULL) || (resolution == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    *resolution = device->resolution;
    bus_unlock(device->bus);
    return ESP_OK;
}

/**
 * @brief Write TH, TL and the configuration byte to the scratchpad, copy it to EEPROM and
 *        verify the result. Caller must not hold the bus lock.
 */
static esp_err_t write_scratchpad(ds18b20_device_t *dev, uint8_t th, uint8_t tl, uint8_t config)
{
    uint8_t data[3] = {th, tl, config};
    TickType_t delay_ticks;
    esp_err_t ret;

    if (dev->parasite_power) {
        return ESP_ERR_NOT_SUPPORTED; /* Copy Scratchpad requires strong pull-up for parasite power */
    }
    ret = bus_lock(dev->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = exec_with_retry(dev, true, DS18B20_CMD_WRITE_SCRATCHPAD, data, 3U, 0U, NULL);
    if (ret != ESP_OK) {
        bus_unlock(dev->bus);
        return ret;
    }
    ret = exec_with_retry(dev, true, DS18B20_CMD_COPY_SCRATCHPAD, NULL, 0U, 0U, NULL);
    if (ret != ESP_OK) {
        bus_unlock(dev->bus);
        return ret;
    }
    /* the EEPROM copy needs up to 10 ms; the bus stays released (safe for parasite power).
     * Release the mutex while waiting so other tasks can use the bus. */
    bus_unlock(dev->bus);
    delay_ticks = pdMS_TO_TICKS(DS18B20_COPY_SCRATCHPAD_MS);
    vTaskDelay((delay_ticks == 0U) ? 1U : delay_ticks);

    ret = bus_lock(dev->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = read_scratchpad_with_retry(dev);
    if ((ret == ESP_OK) && ((dev->scratchpad[2] != th) || (dev->scratchpad[3] != tl) || (dev->scratchpad[4] != config))) {
        ret = ESP_ERR_INVALID_RESPONSE; /* sensor did not store the new values */
    }
    bus_unlock(dev->bus);
    return ret;
}

esp_err_t ds18b20_set_resolution(ds18b20_device_handle_t device, ds18b20_resolution_t resolution)
{
    uint8_t config;
    esp_err_t ret;

    if (device == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    if (device->parasite_power) {
        return ESP_ERR_NOT_SUPPORTED;
    }
    switch (resolution) {
    case DS18B20_RESOLUTION_9_BIT:
    case DS18B20_RESOLUTION_10_BIT:
    case DS18B20_RESOLUTION_11_BIT:
    case DS18B20_RESOLUTION_12_BIT:
        break;
    default:
        return ESP_ERR_INVALID_ARG;
    }

    /* configuration register: TM=0, R1 R0 = resolution code, bits 4..0 = 1 */
    config = (uint8_t)(0x1FU | ((uint32_t)(resolution - DS18B20_RESOLUTION_9_BIT) << 5));

    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = read_scratchpad_with_retry(device); /* read current TH / TL so they are preserved */
    bus_unlock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    return write_scratchpad(device, device->scratchpad[2], device->scratchpad[3], config);
}

esp_err_t ds18b20_set_alarm_limits(ds18b20_device_handle_t device, int8_t th, int8_t tl)
{
    esp_err_t ret;

    if ((device == NULL) || (th < -55) || (th > 125) || (tl < -55) || (tl > 125)) {
        return ESP_ERR_INVALID_ARG;
    }
    if (device->parasite_power) {
        return ESP_ERR_NOT_SUPPORTED;
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = read_scratchpad_with_retry(device); /* read current configuration so it is preserved */
    bus_unlock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    return write_scratchpad(device, (uint8_t)th, (uint8_t)tl, device->scratchpad[4]);
}

esp_err_t ds18b20_read_power_supply(ds18b20_device_handle_t device, bool *parasite_power)
{
    esp_err_t ret;

    if ((device == NULL) || (parasite_power == NULL)) {
        return ESP_ERR_INVALID_ARG;
    }
    ret = bus_lock(device->bus);
    if (ret != ESP_OK) {
        return ret;
    }
    ret = read_power_supply_locked(device);
    if (ret == ESP_OK) {
        *parasite_power = device->parasite_power;
    }
    bus_unlock(device->bus);
    return ret;
}
