/**
 * @file ds18b20.c
 * @brief Endüstriyel DS18B20 1-Wire sürücüsü — RMT donanımsal implementasyonu
 *
 * ESP-IDF v6.1.1, yeni nesil RMT API (rmt_tx.h / rmt_rx.h / rmt_encoder.h)
 * Kısıtlar: %100 RMT, bit-banging yok, ets_delay_us yok, portENTER_CRITICAL yok
 */

#include "ds18b20.h"
#include <string.h>
#include <stdlib.h>
#include "esp_log.h"
#include "esp_check.h"
#include "driver/rmt_encoder.h"
#include "freertos/task.h"

static const char *TAG = "ds18b20";

/* ── RMT Zamanlama Sabitleri (1 MHz, 1 tick = 1 µs) ──────────────────── */
#define RMT_RES_HZ              1000000
#define RST_LOW_US              500     /* t_RSTL: 480-960 µs */
#define RST_HIGH_US             30      /* master release süresi */
#define PRESENCE_LOW_US         120     /* t_PDLOW tipik */
#define WRITE1_LOW_US           6       /* t_LOW1: 1-15 µs */
#define WRITE1_HIGH_US          64      /* slot tamamlama */
#define WRITE0_LOW_US           65      /* t_LOW0: 60-120 µs */
#define WRITE0_HIGH_US          5       /* recovery */
#define READ_LOW_US             3       /* master read slot tetikleme */
#define READ_SAMPLE_US          12      /* örnekleme noktası (<15 µs) */
#define SLOT_TOTAL_US           70      /* t_SLOT: 60-120 µs */

/* ── RMT Bellek Bloğu ─────────────────────────────────────────────────── */
#define RMT_MEM_BLOCK_SYMBOLS   96      /* 2×48 sembol; 72 bit scratchpad için yeterli */

/* ── 1-Wire Komutları ─────────────────────────────────────────────────── */
#define CMD_SEARCH_ROM          0xF0
#define CMD_READ_ROM            0x33
#define CMD_MATCH_ROM           0x55
#define CMD_SKIP_ROM            0xCC
#define CMD_ALARM_SEARCH        0xEC
#define CMD_CONVERT_T           0x44
#define CMD_READ_SCRATCHPAD     0xBE
#define CMD_WRITE_SCRATCHPAD    0x4E
#define CMD_COPY_SCRATCHPAD     0x48
#define CMD_RECALL_E2           0xB8
#define CMD_READ_POWER_SUPPLY   0xB4

/* ── İç Yapı ──────────────────────────────────────────────────────────── */
struct ds18b20_dev {
    gpio_num_t              pin;
    rmt_channel_handle_t    tx_chan;
    rmt_channel_handle_t    rx_chan;
    rmt_encoder_handle_t    copy_encoder;
    rmt_encoder_handle_t    bytes_encoder;
    SemaphoreHandle_t       mutex;
    uint8_t                 max_retries;
    bool                    use_skip_rom;
    uint32_t                resolution_hz;
    rmt_symbol_word_t       rx_symbols[RMT_MEM_BLOCK_SYMBOLS];
    rmt_symbol_word_t       tx_symbols[RMT_MEM_BLOCK_SYMBOLS];
    size_t                  rx_count;
    bool                    rx_done;
};

/* ── CRC-8 LUT (Dallas/Maxim, polinom 0x31) ───────────────────────────── */
static const uint8_t crc8_table[256] = {
    0x00,0x5E,0xBC,0xE2,0x61,0x3F,0xDD,0x83,0xC2,0x9C,0x7E,0x20,0xA3,0xFD,0x1F,0x41,
    0x9D,0xC3,0x21,0x7F,0xFC,0xA2,0x40,0x1E,0x5F,0x01,0xE3,0xBD,0x3E,0x60,0x82,0xDC,
    0x23,0x7D,0x9F,0xC1,0x42,0x1C,0xFE,0xA0,0xE1,0xBF,0x5D,0x03,0x80,0xDE,0x3C,0x62,
    0xBE,0xE0,0x02,0x5C,0xDF,0x81,0x63,0x3D,0x7C,0x22,0xC0,0x9E,0x1D,0x43,0xA1,0xFF,
    0x46,0x18,0xFA,0xA4,0x27,0x79,0x9B,0xC5,0x84,0xDA,0x38,0x66,0xE5,0xBB,0x59,0x07,
    0xDB,0x85,0x67,0x39,0xBA,0xE4,0x06,0x58,0x19,0x47,0xA5,0xFB,0x78,0x26,0xC4,0x9A,
    0x65,0x3B,0xD9,0x87,0x04,0x5A,0xB8,0xE6,0xA7,0xF9,0x1B,0x45,0xC6,0x98,0x7A,0x24,
    0xF8,0xA6,0x44,0x1A,0x99,0xC7,0x25,0x7B,0x3A,0x64,0x86,0xD8,0x5B,0x05,0xE7,0xB9,
    0x8C,0xD2,0x30,0x6E,0xED,0xB3,0x51,0x0F,0x4E,0x10,0xF2,0xAC,0x2F,0x71,0x93,0xCD,
    0x11,0x4F,0xAD,0xF3,0x70,0x2E,0xCC,0x92,0xD3,0x8D,0x6F,0x31,0xB2,0xEC,0x0E,0x50,
    0xAF,0xF1,0x13,0x4D,0xCE,0x90,0x72,0x2C,0x6D,0x33,0xD1,0x8F,0x0C,0x52,0xB0,0xEE,
    0x32,0x6C,0x8E,0xD0,0x53,0x0D,0xEF,0xB1,0xF0,0xAE,0x4C,0x12,0x91,0xCF,0x2D,0x73,
    0xCA,0x94,0x76,0x28,0xAB,0xF5,0x17,0x49,0x08,0x56,0xB4,0xEA,0x69,0x37,0xD5,0x8B,
    0x57,0x09,0xEB,0xB5,0x36,0x68,0x8A,0xD4,0x95,0xCB,0x29,0x77,0xF4,0xAA,0x48,0x16,
    0xE9,0xB7,0x55,0x0B,0x88,0xD6,0x34,0x6A,0x2B,0x75,0x97,0xC9,0x4A,0x14,0xF6,0xA8,
    0x74,0x2A,0xC8,0x96,0x15,0x4B,0xA9,0xF7,0xB6,0xE8,0x0A,0x54,0xD7,0x89,0x6B,0x35,
};

uint8_t ds18b20_crc8(const uint8_t *data, size_t len)
{
    uint8_t crc = 0;
    for (size_t i = 0; i < len; i++) {
        crc = crc8_table[crc ^ data[i]];
    }
    return crc;
}

/* ── RX Tamamlanma Callback'i ─────────────────────────────────────────── */
static bool IRAM_ATTR rmt_rx_done_cb(rmt_channel_handle_t channel,
                                     const rmt_rx_done_event_data_t *edata,
                                     void *user_data)
{
    struct ds18b20_dev *dev = (struct ds18b20_dev *)user_data;
    dev->rx_count = edata->num_symbols;
    dev->rx_done  = true;
    return false; /* non-blocking */
}

/* ── Yardımcı: TX sembollerini doldur ─────────────────────────────────── */
static inline rmt_symbol_word_t make_symbol(uint16_t low_us, uint16_t high_us)
{
    rmt_symbol_word_t sym;
    sym.level0    = 0;      /* Low */
    sym.duration0 = low_us;
    sym.level1    = 1;      /* High */
    sym.duration1 = high_us;
    return sym;
}

/* ── Reset + Presence ─────────────────────────────────────────────────── */
esp_err_t ds18b20_reset(ds18b20_handle_t handle)
{
    struct ds18b20_dev *dev = handle;
    esp_err_t ret = ESP_OK;

    /* Reset darbesi: 500 µs Low + 30 µs High */
    rmt_symbol_word_t rst_sym = make_symbol(RST_LOW_US, RST_HIGH_US);
    rmt_transmit_config_t tx_cfg = { .loop_count = 0 };
    ESP_GOTO_ON_ERROR(
        rmt_transmit(dev->tx_chan, dev->copy_encoder, &rst_sym, sizeof(rst_sym), &tx_cfg),
        err, TAG, "reset tx"
    );
    ESP_GOTO_ON_ERROR(rmt_tx_wait_all_done(dev->tx_chan, 100), err, TAG, "reset wait");

    /* Presence dinleme: RX kanalını 500 µs boyunca aç */
    dev->rx_done = false;
    dev->rx_count = 0;
    rmt_receive_config_t rx_cfg = {
        .signal_range_min_ns = 200,     /* 200 ns altı glitch */
        .signal_range_max_ns = 600000,  /* 600 µs üstü stop */
    };
    ESP_GOTO_ON_ERROR(
        rmt_receive(dev->rx_chan, dev->rx_symbols, sizeof(dev->rx_symbols), &rx_cfg),
        err, TAG, "reset rx start"
    );

    /* RX tamamlanmasını bekle (non-blocking semaphore yerine polling + timeout) */
    int64_t start = esp_timer_get_time();
    while (!dev->rx_done && (esp_timer_get_time() - start) < 1000) {
        vTaskDelay(1);
    }
    if (!dev->rx_done) {
        ESP_LOGE(TAG, "reset rx timeout");
        ret = DS18B20_ERR_TIMEOUT;
        goto err;
    }

    /* Presence kontrolü: ilk sembol Low genişliği 60-240 µs arasında mı? */
    if (dev->rx_count == 0) {
        /* Hiçbir darbe görülmedi → hat sürekli High veya sensör yok */
        ESP_LOGW(TAG, "no presence pulse");
        ret = DS18B20_ERR_NO_PRESENCE;
        goto err;
    }

    rmt_symbol_word_t *p = &dev->rx_symbols[0];
    if (p->level0 == 0 && p->duration0 >= 60 && p->duration0 <= 240) {
        /* Presence darbesi doğrulandı */
        ret = ESP_OK;
    } else if (p->level0 == 0 && p->duration0 > 480) {
        /* Hat sürekli Low → kısa devre */
        ESP_LOGE(TAG, "bus stuck low (duration=%d us)", p->duration0);
        ret = DS18B20_ERR_BUS_STUCK_LOW;
    } else {
        ESP_LOGW(TAG, "invalid presence (level0=%d, dur0=%d)", p->level0, p->duration0);
        ret = DS18B20_ERR_NO_PRESENCE;
    }

err:
    if (ret != ESP_OK && dev->max_retries > 0) {
        /* Opsiyonel: reset için retry */
    }
    return ret;
}

/* ── Byte Yazma (TX) ──────────────────────────────────────────────────── */
esp_err_t ds18b20_write_byte(ds18b20_handle_t handle, uint8_t byte)
{
    struct ds18b20_dev *dev = handle;
    rmt_symbol_word_t symbols[8];

    for (int i = 0; i < 8; i++) {
        if (byte & (1U << i)) {
            symbols[i] = make_symbol(WRITE1_LOW_US, WRITE1_HIGH_US);
        } else {
            symbols[i] = make_symbol(WRITE0_LOW_US, WRITE0_HIGH_US);
        }
    }

    rmt_transmit_config_t tx_cfg = { .loop_count = 0 };
    esp_err_t ret = rmt_transmit(dev->tx_chan, dev->copy_encoder,
                                 symbols, sizeof(symbols), &tx_cfg);
    if (ret != ESP_OK) return ret;
    return rmt_tx_wait_all_done(dev->tx_chan, 100);
}

esp_err_t ds18b20_write_bytes(ds18b20_handle_t handle, const uint8_t *data, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        esp_err_t ret = ds18b20_write_byte(handle, data[i]);
        if (ret != ESP_OK) return ret;
    }
    return ESP_OK;
}

/* ── Byte Okuma (RX) ──────────────────────────────────────────────────── */
esp_err_t ds18b20_read_byte(ds18b20_handle_t handle, uint8_t *byte)
{
    struct ds18b20_dev *dev = handle;
    uint8_t value = 0;

    for (int bit = 0; bit < 8; bit++) {
        /* Master read slot: 3 µs Low + serbest bırakma */
        rmt_symbol_word_t read_sym = make_symbol(READ_LOW_US, READ_SAMPLE_US);
        rmt_transmit_config_t tx_cfg = { .loop_count = 0 };
        esp_err_t ret = rmt_transmit(dev->tx_chan, dev->copy_encoder,
                                     &read_sym, sizeof(read_sym), &tx_cfg);
        if (ret != ESP_OK) return ret;
        ret = rmt_tx_wait_all_done(dev->tx_chan, 50);
        if (ret != ESP_OK) return ret;

        /* RX kanalını aç ve örnekleme noktasına kadar bekle */
        dev->rx_done = false;
        dev->rx_count = 0;
        rmt_receive_config_t rx_cfg = {
            .signal_range_min_ns = 200,
            .signal_range_max_ns = 30000,
        };
        ret = rmt_receive(dev->rx_chan, dev->rx_symbols,
                          sizeof(dev->rx_symbols), &rx_cfg);
        if (ret != ESP_OK) return ret;

        int64_t start = esp_timer_get_time();
        while (!dev->rx_done && (esp_timer_get_time() - start) < 100) {
            vTaskDelay(1);
        }
        if (!dev->rx_done || dev->rx_count == 0) {
            return DS18B20_ERR_TIMEOUT;
        }

        /* İlk sembolün level0'ı düşen kenar; level1'i örnekleme noktasındaki seviye */
        rmt_symbol_word_t *p = &dev->rx_symbols[0];
        /* DS18B20 0 gönderiyorsa hat Low'da kalır (duration0 uzun);
           1 gönderiyorsa hat yükselir (duration1 kısa Low + High) */
        if (p->level0 == 0 && p->duration0 < 15 && p->level1 == 1) {
            /* Hat 15 µs içinde yükseldi → bit 1 */
            value |= (1U << bit);
        } else if (p->level0 == 0 && p->duration0 >= 15) {
            /* Hat Low'da kaldı → bit 0 */
        } else {
            /* Beklenmeyen durum */
        }
    }

    *byte = value;
    return ESP_OK;
}

esp_err_t ds18b20_read_bytes(ds18b20_handle_t handle, uint8_t *data, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        esp_err_t ret = ds18b20_read_byte(handle, &data[i]);
        if (ret != ESP_OK) return ret;
    }
    return ESP_OK;
}

/* ── SKIP ROM / MATCH ROM ─────────────────────────────────────────────── */
esp_err_t ds18b20_skip_rom(ds18b20_handle_t handle)
{
    return ds18b20_write_byte(handle, CMD_SKIP_ROM);
}

esp_err_t ds18b20_match_rom(ds18b20_handle_t handle, const ds18b20_rom_t *rom)
{
    esp_err_t ret = ds18b20_write_byte(handle, CMD_MATCH_ROM);
    if (ret != ESP_OK) return ret;
    return ds18b20_write_bytes(handle, rom->rom, 8);
}

/* ── Search ROM (0xF0) — Durum Makinesi ───────────────────────────────── */
typedef struct {
    uint8_t  rom[8];
    int      last_discrepancy;
    bool     done;
    uint8_t  crc;
} search_state_t;

esp_err_t ds18b20_search_start(ds18b20_handle_t handle, void *search_state)
{
    search_state_t *st = (search_state_t *)search_state;
    memset(st, 0, sizeof(*st));
    st->last_discrepancy = 0;
    return ESP_OK;
}

esp_err_t ds18b20_search_next(ds18b20_handle_t handle, void *search_state, ds18b20_rom_t *rom)
{
    struct ds18b20_dev *dev = handle;
    search_state_t *st = (search_state_t *)search_state;

    if (st->done) return DS18B20_ERR_NO_DEVICE;

    esp_err_t ret = ds18b20_reset(dev);
    if (ret != ESP_OK) return ret;

    ret = ds18b20_write_byte(dev, CMD_SEARCH_ROM);
    if (ret != ESP_OK) return ret;

    int last_zero = 0;

    for (int bit_index = 0; bit_index < 64; bit_index++) {
        uint8_t id_bit, cmp_id_bit;
        esp_err_t r1 = ds18b20_read_byte_bit(dev, &id_bit);
        esp_err_t r2 = ds18b20_read_byte_bit(dev, &cmp_id_bit);
        if (r1 != ESP_OK || r2 != ESP_OK) return DS18B20_ERR_TIMEOUT;

        if (id_bit == 1 && cmp_id_bit == 1) {
            /* Hiçbir cihaz yanıt vermiyor */
            st->done = true;
            return DS18B20_ERR_NO_DEVICE;
        }

        uint8_t search_direction;
        if (id_bit != cmp_id_bit) {
            /* Tüm cihazlar aynı bit değerinde */
            search_direction = id_bit;
        } else {
            /* Çakışma (discrepancy): hem 0 hem 1 var */
            if (bit_index < st->last_discrepancy) {
                search_direction = (st->rom[bit_index / 8] >> (bit_index % 8)) & 1;
            } else {
                search_direction = (bit_index == st->last_discrepancy) ? 1 : 0;
            }
            if (search_direction == 0) {
                last_zero = bit_index;
            }
        }

        /* Seçilen yönü ROM'a yaz */
        if (search_direction) {
            st->rom[bit_index / 8] |= (1U << (bit_index % 8));
        } else {
            st->rom[bit_index / 8] &= ~(1U << (bit_index % 8));
        }

        /* Master seçilen biti yazar (Write 1 veya Write 0) */
        ret = ds18b20_write_byte_bit(dev, search_direction);
        if (ret != ESP_OK) return ret;
    }

    /* CRC doğrulama */
    uint8_t crc = ds18b20_crc8(st->rom, 7);
    if (crc != st->rom[7]) {
        /* CRC hatası → bu dal geçersiz */
        st->done = true;
        return DS18B20_ERR_CRC;
    }

    if (rom) memcpy(rom->rom, st->rom, 8);

    st->last_discrepancy = last_zero;
    if (st->last_discrepancy == 0) {
        /* Tüm dallar tükendi */
        st->done = true;
    }

    return ESP_OK;
}

/* ── Bit Okuma / Yazma (Search ROM için iç yardımcılar) ───────────────── */
static esp_err_t ds18b20_read_byte_bit(ds18b20_handle_t handle, uint8_t *bit)
{
    /* Tek bit okuma: read_byte'ın 1-bit versiyonu */
    struct ds18b20_dev *dev = handle;

    rmt_symbol_word_t read_sym = make_symbol(READ_LOW_US, READ_SAMPLE_US);
    rmt_transmit_config_t tx_cfg = { .loop_count = 0 };
    esp_err_t ret = rmt_transmit(dev->tx_chan, dev->copy_encoder,
                                 &read_sym, sizeof(read_sym), &tx_cfg);
    if (ret != ESP_OK) return ret;
    ret = rmt_tx_wait_all_done(dev->tx_chan, 50);
    if (ret != ESP_OK) return ret;

    dev->rx_done = false;
    dev->rx_count = 0;
    rmt_receive_config_t rx_cfg = {
        .signal_range_min_ns = 200,
        .signal_range_max_ns = 30000,
    };
    ret = rmt_receive(dev->rx_chan, dev->rx_symbols,
                      sizeof(dev->rx_symbols), &rx_cfg);
    if (ret != ESP_OK) return ret;

    int64_t start = esp_timer_get_time();
    while (!dev->rx_done && (esp_timer_get_time() - start) < 100) {
        vTaskDelay(1);
    }
    if (!dev->rx_done || dev->rx_count == 0) return DS18B20_ERR_TIMEOUT;

    rmt_symbol_word_t *p = &dev->rx_symbols[0];
    *bit = (p->level0 == 0 && p->duration0 < 15 && p->level1 == 1) ? 1 : 0;
    return ESP_OK;
}

static esp_err_t ds18b20_write_byte_bit(ds18b20_handle_t handle, uint8_t bit)
{
    rmt_symbol_word_t sym = bit ? make_symbol(WRITE1_LOW_US, WRITE1_HIGH_US)
                                : make_symbol(WRITE0_LOW_US, WRITE0_HIGH_US);
    rmt_transmit_config_t tx_cfg = { .loop_count = 0 };
    esp_err_t ret = rmt_transmit(handle->tx_chan, handle->copy_encoder,
                                 &sym, sizeof(sym), &tx_cfg);
    if (ret != ESP_OK) return ret;
    return rmt_tx_wait_all_done(handle->tx_chan, 50);
}

/* ── Sıcaklık Dönüşümü ────────────────────────────────────────────────── */
esp_err_t ds18b20_trigger_conversion(ds18b20_handle_t handle, const ds18b20_rom_t *rom)
{
    struct ds18b20_dev *dev = handle;
    esp_err_t ret = ds18b20_reset(dev);
    if (ret != ESP_OK) return ret;

    if (rom) {
        ret = ds18b20_match_rom(dev, rom);
    } else if (dev->use_skip_rom) {
        ret = ds18b20_skip_rom(dev);
    } else {
        return ESP_ERR_INVALID_ARG;
    }
    if (ret != ESP_OK) return ret;

    return ds18b20_write_byte(dev, CMD_CONVERT_T);
}

esp_err_t ds18b20_read_temperature(ds18b20_handle_t handle, const ds18b20_rom_t *rom, float *temp_c)
{
    struct ds18b20_dev *dev = handle;
    uint8_t sp[9];
    esp_err_t ret;

    for (int attempt = 0; attempt <= dev->max_retries; attempt++) {
        ret = ds18b20_reset(dev);
        if (ret != ESP_OK) continue;

        if (rom) {
            ret = ds18b20_match_rom(dev, rom);
        } else if (dev->use_skip_rom) {
            ret = ds18b20_skip_rom(dev);
        } else {
            return ESP_ERR_INVALID_ARG;
        }
        if (ret != ESP_OK) continue;

        ret = ds18b20_write_byte(dev, CMD_READ_SCRATCHPAD);
        if (ret != ESP_OK) continue;

        ret = ds18b20_read_bytes(dev, sp, 9);
        if (ret != ESP_OK) continue;

        if (ds18b20_crc8(sp, 8) != sp[8]) {
            ESP_LOGW(TAG, "CRC mismatch (attempt %d)", attempt);
            ret = DS18B20_ERR_CRC;
            continue;
        }

        /* Sıcaklık dönüşümü */
        int16_t raw = (int16_t)((sp[1] << 8) | sp[0]);
        *temp_c = (float)raw / 16.0f;
        return ESP_OK;
    }

    return ret;
}

esp_err_t ds18b20_poll_conversion_done(ds18b20_handle_t handle, const ds18b20_rom_t *rom)
{
    /* Read Time Slot ile dönüşüm bitişini yokla: 0x44 sonrası ilk read slot
       DS18B20 dönüşüm sırasında 0, bitince 1 döndürür */
    uint8_t bit = 0;
    esp_err_t ret = ds18b20_read_byte_bit(handle, &bit);
    if (ret != ESP_OK) return ret;
    return (bit == 1) ? ESP_OK : DS18B20_ERR_TIMEOUT;
}

/* ── Konfigürasyon ────────────────────────────────────────────────────── */
esp_err_t ds18b20_set_config(ds18b20_handle_t handle, const ds18b20_rom_t *rom,
                             int8_t th, int8_t tl, ds18b20_resolution_t res)
{
    struct ds18b20_dev *dev = handle;
    esp_err_t ret = ds18b20_reset(dev);
    if (ret != ESP_OK) return ret;

    ret = rom ? ds18b20_match_rom(dev, rom) : ds18b20_skip_rom(dev);
    if (ret != ESP_OK) return ret;

    ret = ds18b20_write_byte(dev, CMD_WRITE_SCRATCHPAD);
    if (ret != ESP_OK) return ret;

    uint8_t cfg = (uint8_t)res;
    ret = ds18b20_write_byte(dev, (uint8_t)th);
    if (ret != ESP_OK) return ret;
    ret = ds18b20_write_byte(dev, (uint8_t)tl);
    if (ret != ESP_OK) return ret;
    ret = ds18b20_write_byte(dev, cfg);
    return ret;
}

esp_err_t ds18b20_copy_scratchpad(ds18b20_handle_t handle, const ds18b20_rom_t *rom)
{
    struct ds18b20_dev *dev = handle;
    esp_err_t ret = ds18b20_reset(dev);
    if (ret != ESP_OK) return ret;

    ret = rom ? ds18b20_match_rom(dev, rom) : ds18b20_skip_rom(dev);
    if (ret != ESP_OK) return ret;

    ret = ds18b20_write_byte(dev, CMD_COPY_SCRATCHPAD);
    if (ret != ESP_OK) return ret;

    /* Copy Scratchpad 10 ms içinde tamamlanır; asenkron bırakılır */
    return ESP_OK;
}

/* ── Parazit Güç Tespiti ──────────────────────────────────────────────── */
esp_err_t ds18b20_read_power_supply(ds18b20_handle_t handle, const ds18b20_rom_t *rom, bool *parasite)
{
    struct ds18b20_dev *dev = handle;
    esp_err_t ret = ds18b20_reset(dev);
    if (ret != ESP_OK) return ret;

    ret = rom ? ds18b20_match_rom(dev, rom) : ds18b20_skip_rom(dev);
    if (ret != ESP_OK) return ret;

    ret = ds18b20_write_byte(dev, CMD_READ_POWER_SUPPLY);
    if (ret != ESP_OK) return ret;

    uint8_t bit = 0;
    ret = ds18b20_read_byte_bit(dev, &bit);
    if (ret != ESP_OK) return ret;

    *parasite = (bit == 0); /* 0 = parazit güç, 1 = harici güç */
    return ESP_OK;
}

/* ── Init / Deinit ────────────────────────────────────────────────────── */
esp_err_t ds18b20_init(const ds18b20_config_t *config, ds18b20_handle_t *ret_handle)
{
    esp_err_t ret = ESP_OK;
    struct ds18b20_dev *dev = calloc(1, sizeof(struct ds18b20_dev));
    if (!dev) return ESP_ERR_NO_MEM;

    dev->pin           = config->pin;
    dev->max_retries   = config->max_retries;
    dev->use_skip_rom  = config->use_skip_rom;
    dev->resolution_hz = config->rmt_resolution_hz ? config->rmt_resolution_hz : RMT_RES_HZ;

    /* GPIO: open-drain, çift yönlü */
    gpio_config_t io_cfg = {
        .pin_bit_mask = (1ULL << config->pin),
        .mode         = GPIO_MODE_INPUT_OUTPUT_OD,
        .pull_up_en   = GPIO_PULLUP_DISABLE, /* harici pull-up varsayımı */
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type    = GPIO_INTR_DISABLE,
    };
    ESP_GOTO_ON_ERROR(gpio_config(&io_cfg), err, TAG, "gpio config");

    /* TX kanalı */
    rmt_tx_channel_config_t tx_cfg = {
        .gpio_num           = config->pin,
        .clk_src            = RMT_CLK_SRC_DEFAULT,
        .resolution_hz      = dev->resolution_hz,
        .mem_block_symbols  = RMT_MEM_BLOCK_SYMBOLS,
        .trans_queue_depth  = 4,
        .flags.with_dma     = false,
    };
    ESP_GOTO_ON_ERROR(rmt_new_tx_channel(&tx_cfg, &dev->tx_chan), err, TAG, "tx channel");

    /* RX kanalı — aynı GPIO */
    rmt_rx_channel_config_t rx_cfg = {
        .gpio_num           = config->pin,
        .clk_src            = RMT_CLK_SRC_DEFAULT,
        .resolution_hz      = dev->resolution_hz,
        .mem_block_symbols  = RMT_MEM_BLOCK_SYMBOLS,
        .flags.with_dma     = false,
    };
    ESP_GOTO_ON_ERROR(rmt_new_rx_channel(&rx_cfg, &dev->rx_chan), err, TAG, "rx channel");

    /* Copy encoder (sembolleri doğrudan kopyalar) */
    rmt_copy_encoder_config_t copy_cfg = {};
    ESP_GOTO_ON_ERROR(rmt_new_copy_encoder(&copy_cfg, &dev->copy_encoder), err, TAG, "copy encoder");

    /* Bytes encoder (byte akışını sembollere çevirir — yedek) */
    rmt_bytes_encoder_config_t bytes_cfg = {
        .bit0 = make_symbol(WRITE0_LOW_US, WRITE0_HIGH_US),
        .bit1 = make_symbol(WRITE1_LOW_US, WRITE1_HIGH_US),
        .flags.msb_first = false,
    };
    ESP_GOTO_ON_ERROR(rmt_new_bytes_encoder(&bytes_cfg, &dev->bytes_encoder), err, TAG, "bytes encoder");

    /* RX callback */
    rmt_rx_event_callbacks_t rx_cbs = {
        .on_recv_done = rmt_rx_done_cb,
    };
    ESP_GOTO_ON_ERROR(
        rmt_rx_register_event_callbacks(dev->rx_chan, &rx_cbs, dev),
        err, TAG, "rx callbacks"
    );

    /* Kanalları etkinleştir */
    ESP_GOTO_ON_ERROR(rmt_enable(dev->tx_chan), err, TAG, "enable tx");
    ESP_GOTO_ON_ERROR(rmt_enable(dev->rx_chan), err, TAG, "enable rx");

    /* Mutex */
    dev->mutex = xSemaphoreCreateMutex();
    if (!dev->mutex) {
        ret = ESP_ERR_NO_MEM;
        goto err;
    }

    *ret_handle = dev;
    ESP_LOGI(TAG, "DS18B20 initialized (pin=%d, resolution=%lu Hz)",
             config->pin, dev->resolution_hz);
    return ESP_OK;

err:
    if (dev->tx_chan) rmt_del_channel(dev->tx_chan);
    if (dev->rx_chan) rmt_del_channel(dev->rx_chan);
    if (dev->copy_encoder) rmt_del_encoder(dev->copy_encoder);
    if (dev->bytes_encoder) rmt_del_encoder(dev->bytes_encoder);
    if (dev->mutex) vSemaphoreDelete(dev->mutex);
    free(dev);
    return ret;
}

void ds18b20_deinit(ds18b20_handle_t handle)
{
    if (!handle) return;
    rmt_disable(handle->tx_chan);
    rmt_disable(handle->rx_chan);
    rmt_del_channel(handle->tx_chan);
    rmt_del_channel(handle->rx_chan);
    rmt_del_encoder(handle->copy_encoder);
    rmt_del_encoder(handle->bytes_encoder);
    vSemaphoreDelete(handle->mutex);
    free(handle);
}