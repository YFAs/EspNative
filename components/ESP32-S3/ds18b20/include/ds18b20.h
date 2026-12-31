/**
 * @file ds18b20.h
 * @brief Hardware-timed (RMT) driver for the Maxim/Analog Devices DS18B20 1-Wire
 *        temperature sensor on ESP-IDF v6.x (ESP32-S3 and other RMT targets).
 *
 * Design summary
 * --------------
 * - All 1-Wire signalling (reset/presence, write slots, read slots) is generated
 *   and measured by the RMT peripheral at 1 MHz (1 tick = 1 us). The CPU never
 *   bit-bangs and never busy-waits: every transaction blocks only on a
 *   FreeRTOS semaphore that is given from the RMT ISR.
 * - One transaction = one RX channel armed (rmt_receive) + one TX burst
 *   (rmt_transmit). A full "reset + presence + ROM command + function command +
 *   read scratchpad" sequence is a single hardware burst, so no software
 *   latency can violate protocol timing.
 * - Single-pin open-drain bus: the TX and RX RMT channels are bound to the same
 *   GPIO. The pin is configured as GPIO_MODE_INPUT_OUTPUT_OD with the internal
 *   pull-up disabled; an external 4.7 kOhm (or 2.2 kOhm) pull-up to 3.3 V is
 *   mandatory. Externally powered (3-wire) sensors are supported. Parasite-
 *   powered sensors can be detected, but conversions and EEPROM writes are
 *   rejected because this driver does not control a strong pull-up.
 * - Dynamic memory is allocated only inside ds18b20_init(). Bus state, RX
 *   symbols and encoder state are forced into internal SRAM for ISR safety,
 *   even when the application uses external PSRAM. The runtime path performs
 *   zero heap allocations.
 * - Access from multiple tasks is serialised with a mutex.
 *
 * ESP-IDF version note
 * --------------------
 * ESP-IDF v6.0 removed the legacy driver/rmt.h and the io_loop_back /
 * io_od_mode flags of the RMT driver. Binding TX and RX channels to the same
 * GPIO and calling gpio_od_enable() is the v6 way to build a 1-Wire bus, which
 * is what this driver does. Compilation requires ESP-IDF >= 6.0.
 *
 * Error codes returned by this driver
 * -----------------------------------
 * | Code                      | Meaning                                               |
 * |---------------------------|-------------------------------------------------------|
 * | ESP_OK                    | Success                                               |
 * | ESP_ERR_INVALID_ARG       | NULL handle / invalid argument                        |
 * | ESP_ERR_NO_MEM            | Allocation failure in ds18b20_init()                  |
 * | ESP_ERR_NOT_FOUND         | No presence pulse (sensor not connected) / no devices |
 * | ESP_ERR_INVALID_STATE     | Bus stuck low while released, or RMT RX channel busy  |
 * | ESP_ERR_TIMEOUT           | RMT receive timeout or conversion did not finish      |
 * | ESP_ERR_INVALID_CRC       | Scratchpad or ROM CRC-8 mismatch                      |
 * | ESP_ERR_INVALID_RESPONSE  | Malformed RMT symbols, invalid scratchpad, bus error  |
 * | ESP_ERR_NOT_SUPPORTED     | Parasite-power operation needs strong pull-up control |
 *
 * @copyright Apache-2.0
 */

#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "esp_err.h"
#include "driver/gpio.h"

#ifdef __cplusplus
extern "C" {
#endif

/** @brief Family code stored in ROM byte 0 of every DS18B20. */
#define DS18B20_FAMILY_CODE 0x28U

/** @brief Size of the 1-Wire ROM code (family, 6 serial bytes, CRC). */
#define DS18B20_ROM_SIZE 8U

/** @brief Size of the scratchpad including the CRC byte. */
#define DS18B20_SCRATCHPAD_SIZE 9U

/** @brief Default number of automatic retries for transient errors. */
#define DS18B20_DEFAULT_RETRY_COUNT 3U

/** @brief Default interval between conversion-complete polls [ms]. */
#define DS18B20_DEFAULT_POLL_INTERVAL_MS 20U

/**
 * @name RMT timing (all values in microseconds == RMT ticks at 1 MHz)
 *
 * DS18B20 datasheet limits (1-Wire timing requirements):
 *  - t_RSTL   480 .. 960 us   reset low time
 *  - t_RSTH   >= 480 us       reset high time (presence window)
 *  - t_PDLOW  60 .. 240 us    presence pulse low
 *  - t_PDHIGH 15 .. 60 us     presence detect delay
 *  - t_LOW0   60 .. 120 us    write-0 low time
 *  - t_LOW1   1 .. 15 us      write-1 / read-slot low time
 *  - t_SLOT   60 .. 120 us    time slot length
 *  - t_REC    >= 1 us         recovery time
 *  - t_RDV    15 us           read data valid window (from slot start)
 *
 * The values below sit in the middle of each valid window, with at least one
 * tick of margin against the +/-1 tick RMT quantisation error.
 * @{
 */
#ifndef DS18B20_RMT_RESOLUTION_HZ
#define DS18B20_RMT_RESOLUTION_HZ 1000000U   /**< RMT tick resolution: 1 tick = 1 us */
#endif
#define DS18B20_T_RSTL_US 488U               /**< reset low (t_RSTL min 480, +8 ticks margin) */
#define DS18B20_T_RSTH_US 480U               /**< master released after reset (t_RSTH min 480) */
#define DS18B20_T_LOW0_US 62U                /**< write-0 low time (t_LOW0 min 60, +2 ticks margin) */
#define DS18B20_T_LOW1_US 6U                 /**< write-1 / read-slot low time (t_LOW1 1..15) */
#define DS18B20_T_REC_US 8U                  /**< recovery high after write-0 (t_REC >= 1) */
#define DS18B20_T_SLOT_US (DS18B20_T_LOW0_US + DS18B20_T_REC_US) /**< total slot length = 70 us (t_SLOT 60..120) */
#define DS18B20_T_SAMPLE_US 15U              /**< read data sample point (t_RDV) */
#define DS18B20_T_READ1_MAX_US 10U           /**< slot low time below this is a '1' (write-1 = 6, read-0 >= 15) */
#define DS18B20_T_PRESENCE_DELAY_MAX_US 100U /**< t_PDHIGH (15..60) plus rise-time tolerance */
#define DS18B20_T_PRESENCE_MIN_US 40U        /**< t_PDLOW (60..240) minus measurement tolerance */
#define DS18B20_T_RESET_MIN_US 400U          /**< a low >= this is the reset pulse, not a slot */
#define DS18B20_IDLE_RESET_US (DS18B20_T_RSTL_US + 64U) /**< RX idle threshold after a reset burst (must exceed t_RSTL) */
#define DS18B20_IDLE_DATA_US 120U            /**< RX idle threshold for slot-only bursts (> t_SLOT) */
#define DS18B20_GLITCH_FILTER_NS 1000U       /**< pulses shorter than 1 us are ignored by the RX channel */
/** @}*/

/** @brief Wait time for the EEPROM copy of Write Scratchpad (t_PROG max 10 ms). */
#define DS18B20_COPY_SCRATCHPAD_MS 12U

/** @brief Maximum number of RMT symbols captured in a single RX transaction
 *  (reset + presence + 8 ROM command slots + 64 MATCH ROM slots + 8 function
 *  command slots + 72 read slots, plus slack). */
#define DS18B20_RX_SYMBOLS_MAX 168U

/**
 * @brief Sensor resolution (number of temperature bits).
 *
 * Conversion time (max): 9-bit 93.75 ms, 10-bit 187.5 ms, 11-bit 375 ms,
 * 12-bit 750 ms.
 */
typedef enum {
    DS18B20_RESOLUTION_9_BIT = 9,   /**< 0.5 degC,   93.75 ms conversion */
    DS18B20_RESOLUTION_10_BIT = 10, /**< 0.25 degC,  187.5 ms conversion */
    DS18B20_RESOLUTION_11_BIT = 11, /**< 0.125 degC, 375 ms conversion   */
    DS18B20_RESOLUTION_12_BIT = 12, /**< 0.0625 degC,750 ms conversion   */
} ds18b20_resolution_t;

/** @brief Opaque handle of a 1-Wire bus (one GPIO, one RMT TX + one RMT RX channel). */
typedef struct ds18b20_bus_t *ds18b20_bus_handle_t;

/** @brief Opaque handle of a DS18B20 device discovered on a bus. */
typedef struct ds18b20_device_t *ds18b20_device_handle_t;

/**
 * @brief Bus configuration passed to ds18b20_init().
 */
typedef struct {
    gpio_num_t gpio_num;          /**< GPIO connected to the 1-Wire data line (external pull-up required) */
    size_t max_devices;           /**< Capacity of the device table (1..255, e.g. 8) */
    uint8_t retry_count;          /**< Automatic retries for transient errors (CRC, timing, presence); 0 disables */
    uint32_t poll_interval_ms;    /**< Sleep between conversion-complete polls; 0 selects DS18B20_DEFAULT_POLL_INTERVAL_MS */
} ds18b20_config_t;

/**
 * @brief Create a 1-Wire bus and its RMT resources.
 *
 * Allocates the bus context (device table, RX symbol buffer, semaphores), the
 * RMT TX/RX channels, the encoders and configures the GPIO as open-drain with
 * the internal pull-up disabled. This is the only function that allocates
 * memory from the heap.
 *
 * @param[in]  cfg  Bus configuration. Must not be NULL.
 * @param[out] ret_bus  Receives the bus handle. Must not be NULL.
 * @return
 *     - ESP_OK: success
 *     - ESP_ERR_INVALID_ARG: invalid argument or GPIO number
 *     - ESP_ERR_NO_MEM: heap allocation failed
 *     - ESP_ERR_NOT_FOUND: no free RMT channel
 *     - other error codes from the RMT / GPIO drivers
 */
esp_err_t ds18b20_init(const ds18b20_config_t *cfg, ds18b20_bus_handle_t *ret_bus);

/**
 * @brief Release all resources of a bus.
 *
 * Device handles obtained from the bus become invalid.
 *
 * @param[in] bus  Bus handle (may be NULL, in which case nothing happens).
 * @return ESP_OK on success, an error code otherwise.
 */
esp_err_t ds18b20_deinit(ds18b20_bus_handle_t bus);

/**
 * @brief Discover all DS18B20 sensors on the bus using the Search ROM (0xF0)
 *        algorithm with full discrepancy tracking.
 *
 * Every discovered sensor is probed once with Read Power Supply (0xB4) so that
 * the parasite-power state is known before the first conversion. Devices whose
 * family code is not DS18B20_FAMILY_CODE are ignored. The returned handles
 * point into the bus-owned device table and stay valid until the next scan
 * or ds18b20_deinit().
 *
 * @param[in]  bus       Bus handle.
 * @param[out] devices   Optional array receiving up to max_devices handles. May be NULL if only the count is needed.
 * @param[in]  max_devices  Number of slots in devices (0 if devices is NULL).
 * @param[out] found     Receives the number of sensors found (<= cfg.max_devices). Must not be NULL.
 * @return
 *     - ESP_OK: at least one sensor found
 *     - ESP_ERR_NOT_FOUND: no DS18B20 on the bus (no presence pulse or search ended without devices)
 *     - ESP_ERR_INVALID_STATE: bus stuck low
 *     - ESP_ERR_TIMEOUT / ESP_ERR_INVALID_CRC / ESP_ERR_INVALID_RESPONSE: bus error that persisted after all retries
 */
esp_err_t ds18b20_scan(ds18b20_bus_handle_t bus, ds18b20_device_handle_t *devices,
                       size_t max_devices, size_t *found);

/**
 * @brief Register the single sensor on a bus without a ROM search.
 *
 * All transactions to the returned device use SKIP ROM (0xCC). Only valid when
 * exactly one 1-Wire device is connected. The presence pulse and the power
 * supply mode are verified.
 *
 * @param[in]  bus  Bus handle.
 * @param[out] ret_device  Receives the device handle.
 * @return
 *     - ESP_OK: success
 *     - ESP_ERR_NOT_FOUND: no presence pulse
 *     - ESP_ERR_INVALID_ARG: invalid argument
 *     - ESP_ERR_INVALID_STATE: bus stuck low or device table full
 */
esp_err_t ds18b20_init_single(ds18b20_bus_handle_t bus, ds18b20_device_handle_t *ret_device);

/** @brief Get the bus a device belongs to. */
ds18b20_bus_handle_t ds18b20_device_get_bus(ds18b20_device_handle_t device);

/**
 * @brief Copy the 64-bit ROM code of a device.
 * @param[in]  device  Device handle.
 * @param[out] rom  Destination buffer of DS18B20_ROM_SIZE bytes (family code first).
 * @return ESP_OK or ESP_ERR_INVALID_ARG.
 */
esp_err_t ds18b20_get_rom(ds18b20_device_handle_t device, uint8_t rom[DS18B20_ROM_SIZE]);

/**
 * @brief Format a ROM code as a lower-case hexadecimal string "aa.bb.cc.dd.ee.ff.gg.hh".
 * @param[in]  device  Device handle.
 * @param[out] str  Destination buffer of at least DS18B20_ROM_STRING_SIZE bytes.
 * @return ESP_OK or ESP_ERR_INVALID_ARG.
 */
#define DS18B20_ROM_STRING_SIZE (DS18B20_ROM_SIZE * 3U)
esp_err_t ds18b20_rom_to_string(ds18b20_device_handle_t device, char *str);

/**
 * @brief Start a temperature conversion (0x44) and return immediately.
 *
 * The bus transaction itself takes about 2 ms (reset, MATCH/SKIP ROM, command,
 * presence check); the conversion (93.75 ms .. 750 ms) proceeds in the sensor
 * and the task is not blocked. Use ds18b20_is_conversion_done(),
 * ds18b20_wait_for_conversion() or ds18b20_read_temperature() afterwards.
 *
 * @param[in] device  Device handle.
 * @return
 *     - ESP_OK: command accepted (presence pulse seen)
 *     - ESP_ERR_NOT_FOUND: no presence pulse
 *     - ESP_ERR_INVALID_STATE: bus stuck low
 *     - ESP_ERR_TIMEOUT: RMT timeout that persisted after all retries
 *     - ESP_ERR_NOT_SUPPORTED: sensor uses parasite power (strong pull-up is not implemented)
 */
esp_err_t ds18b20_trigger_conversion(ds18b20_device_handle_t device);

/**
 * @brief Start a conversion on every sensor of the bus simultaneously
 *        (SKIP ROM + 0x44).
 *
 * Every device handle of the bus is marked as "conversion pending".
 *
 * @param[in] bus  Bus handle with at least one registered device.
 * @return Same codes as ds18b20_trigger_conversion(); ESP_ERR_NOT_FOUND if the
 *         bus has no devices; ESP_ERR_NOT_SUPPORTED if any sensor uses parasite power.
 */
esp_err_t ds18b20_trigger_conversion_all(ds18b20_bus_handle_t bus);

/**
 * @brief Non-blocking check whether the conversion of a device has finished.
 *
 * Externally powered sensors are polled with a Read Time Slot (0 = busy,
 * 1 = done). This driver detects parasite-powered sensors but refuses to start
 * their conversions because a strong pull-up circuit is not implemented.
 *
 * @param[in]  device  Device handle.
 * @param[out] done  Set to true when no conversion is pending or the conversion has finished.
 * @return ESP_OK, or an error code if the poll transaction failed.
 */
esp_err_t ds18b20_is_conversion_done(ds18b20_device_handle_t device, bool *done);

/**
 * @brief Block the calling task (not the CPU) until the conversion has finished.
 *
 * Sleeps with vTaskDelay() between polls; the bus mutex is released while
 * sleeping so other tasks can use the bus. If no conversion is pending the
 * function returns immediately.
 *
 * @param[in] device  Device handle.
 * @return
 *     - ESP_OK: conversion finished
 *     - ESP_ERR_TIMEOUT: still busy after twice the nominal conversion time
 */
esp_err_t ds18b20_wait_for_conversion(ds18b20_device_handle_t device);

/**
 * @brief Read the temperature in degrees Celsius.
 *
 * If no conversion is pending, a new conversion is started first (otherwise the
 * power-on value of +85 degC would be returned). The function then waits for
 * completion, reads and CRC-checks the scratchpad and converts it. Returns
 * ESP_ERR_NOT_SUPPORTED for parasite-powered sensors.
 *
 * @param[in]  device  Device handle.
 * @param[out] temperature_c  Receives the temperature [degC].
 * @return
 *     - ESP_OK: success
 *     - ESP_ERR_INVALID_CRC: scratchpad CRC mismatch after all retries
 *     - ESP_ERR_INVALID_RESPONSE: scratchpad content invalid
 *     - ESP_ERR_NOT_FOUND / ESP_ERR_INVALID_STATE / ESP_ERR_TIMEOUT: see ds18b20_trigger_conversion()
 *     - ESP_ERR_NOT_SUPPORTED: sensor uses parasite power
 */
esp_err_t ds18b20_read_temperature(ds18b20_device_handle_t device, float *temperature_c);

/**
 * @brief Read and CRC-check the 9-byte scratchpad without starting a conversion.
 * @param[in]  device  Device handle.
 * @param[out] scratchpad  Destination buffer of DS18B20_SCRATCHPAD_SIZE bytes.
 * @return ESP_OK, ESP_ERR_INVALID_CRC, ESP_ERR_NOT_FOUND, ESP_ERR_INVALID_STATE or ESP_ERR_TIMEOUT.
 */
esp_err_t ds18b20_read_scratchpad(ds18b20_device_handle_t device, uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE]);

/**
 * @brief Convert a raw scratchpad into degrees Celsius.
 *
 * Bits below the configured resolution are masked out before conversion.
 *
 * @param[in] scratchpad  Raw 9-byte scratchpad (contents are not CRC-checked here).
 * @return Temperature [degC]; resolution is taken from the configuration byte.
 */
float ds18b20_scratchpad_to_celsius(const uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE]);

/**
 * @brief Get the resolution from the most recently read valid scratchpad.
 * @param[in]  device  Device handle.
 * @param[out] resolution  Receives the resolution.
 * @return ESP_OK or ESP_ERR_INVALID_ARG.
 */
esp_err_t ds18b20_get_resolution(ds18b20_device_handle_t device, ds18b20_resolution_t *resolution);

/**
 * @brief Set the sensor resolution (9..12 bit), store it in the sensor EEPROM
 *        (Write Scratchpad 0x4E + Copy Scratchpad 0x48) and verify the result.
 *
 * The alarm thresholds TH/TL are preserved. The function blocks for about
 * DS18B20_COPY_SCRATCHPAD_MS while the EEPROM is written. This operation is
 * supported only for externally powered sensors.
 *
 * @param[in] device  Device handle.
 * @param[in] resolution  New resolution.
 * @return
 *     - ESP_OK: resolution stored and verified
 *     - ESP_ERR_INVALID_ARG: invalid resolution
 *     - ESP_ERR_INVALID_RESPONSE: sensor did not store the new value
 *     - ESP_ERR_NOT_SUPPORTED: sensor uses parasite power (strong pull-up is not implemented)
 *     - other codes from ds18b20_read_scratchpad()
 */
esp_err_t ds18b20_set_resolution(ds18b20_device_handle_t device, ds18b20_resolution_t resolution);

/**
 * @brief Program the alarm thresholds TH/TL (degC, -55..125) into the sensor
 *        EEPROM. The resolution is preserved.
 *
 * @param[in] device  Device handle.
 * @param[in] th  Upper threshold (alarm when temperature > TH).
 * @param[in] tl  Lower threshold (alarm when temperature < TL).
 * @return ESP_OK, ESP_ERR_INVALID_ARG, ESP_ERR_INVALID_RESPONSE, ESP_ERR_NOT_SUPPORTED or other codes from ds18b20_read_scratchpad().
 */
esp_err_t ds18b20_set_alarm_limits(ds18b20_device_handle_t device, int8_t th, int8_t tl);

/**
 * @brief Query the power mode with Read Power Supply (0xB4) and cache the result.
 *
 * @param[in]  device  Device handle.
 * @param[out] parasite_power  Set to true when the sensor runs in parasite-power mode.
 * @return ESP_OK, ESP_ERR_NOT_FOUND, ESP_ERR_INVALID_STATE or ESP_ERR_TIMEOUT.
 */
esp_err_t ds18b20_read_power_supply(ds18b20_device_handle_t device, bool *parasite_power);

/**
 * @brief Maximum conversion time for a resolution.
 * @param[in] resolution  Resolution.
 * @return Conversion time in milliseconds (94, 188, 375 or 750, rounded up).
 */
uint32_t ds18b20_conversion_time_ms(ds18b20_resolution_t resolution);

/**
 * @brief Dallas/Maxim CRC-8 (polynomial x^8 + x^5 + x^4 + 1, reflected 0x8C,
 *        LSB-first, initial value 0) using a 256-entry lookup table.
 * @param[in] data  Bytes to check.
 * @param[in] len   Number of bytes.
 * @param[in] crc   Initial CRC value (0 to start a new computation).
 * @return Updated CRC value.
 */
uint8_t ds18b20_crc8(const uint8_t *data, size_t len, uint8_t crc);

#ifdef __cplusplus
}
#endif
