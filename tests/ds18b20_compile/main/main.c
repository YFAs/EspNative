#include <assert.h>
#include <stdint.h>

#include "ds18b20.h"
#include "esp_err.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define DS18B20_TEST_GPIO GPIO_NUM_4
#define DS18B20_TEST_MAX_DEVICES 4U
#define DS18B20_SCAN_INTERVAL_MS 2000U

static const char *TAG = "ds18b20_test";

void app_main(void)
{
    /* Dallas/Maxim datasheet scratchpad example: +85.0 C, CRC = 0x1C. */
    const uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE] = {
        0x50U, 0x05U, 0x4BU, 0x46U, 0x7FU, 0xFFU, 0x0CU, 0x10U, 0x1CU
    };
    const uint8_t negative_scratchpad[DS18B20_SCRATCHPAD_SIZE] = {
        0x5EU, 0xFFU, 0x4BU, 0x46U, 0x7FU, 0xFFU, 0x0CU, 0x10U, 0x00U
    };

    /* Pure helper checks run before touching hardware. */
    assert(ds18b20_crc8(scratchpad, DS18B20_SCRATCHPAD_SIZE - 1U, 0U) == scratchpad[8]);
    assert(ds18b20_scratchpad_to_celsius(scratchpad) == 85.0f);
    assert(ds18b20_scratchpad_to_celsius(negative_scratchpad) == -10.125f);

    const ds18b20_config_t config = {
        .gpio_num = DS18B20_TEST_GPIO,
        .max_devices = DS18B20_TEST_MAX_DEVICES,
        .retry_count = 2U,
        .poll_interval_ms = 20U,
    };
    ds18b20_bus_handle_t bus = NULL;
    ds18b20_device_handle_t devices[DS18B20_TEST_MAX_DEVICES] = {0};
    esp_err_t err = ds18b20_init(&config, &bus);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "ds18b20_init failed: %s", esp_err_to_name(err));
        return;
    }

    ESP_LOGI(TAG, "Continuous DS18B20 monitor started on GPIO %d (scan every %u ms)",
             (int)DS18B20_TEST_GPIO, (unsigned)DS18B20_SCAN_INTERVAL_MS);

    bool sensor_was_present = false;
    while (true) {
        size_t found = 0U;
        err = ds18b20_scan(bus, devices, DS18B20_TEST_MAX_DEVICES, &found);

        if (err == ESP_ERR_NOT_FOUND) {
            if (sensor_was_present) {
                ESP_LOGW(TAG, "DS18B20 disconnected");
                sensor_was_present = false;
            } else {
                ESP_LOGI(TAG, "No DS18B20 detected; checking again...");
            }
        } else if (err != ESP_OK) {
            ESP_LOGE(TAG, "DS18B20 scan failed: %s; checking again",
                     esp_err_to_name(err));
            sensor_was_present = false;
        } else {
            if (!sensor_was_present) {
                ESP_LOGI(TAG, "DS18B20 connected: %u sensor(s)", (unsigned)found);
            } else {
                ESP_LOGI(TAG, "DS18B20 present: %u sensor(s)", (unsigned)found);
            }
            sensor_was_present = true;

            /* Device handles remain valid until the next ds18b20_scan(). */
            for (size_t i = 0U; i < found; i++) {
                char rom[DS18B20_ROM_STRING_SIZE] = {0};
                float temperature_c = 0.0f;

                if (ds18b20_rom_to_string(devices[i], rom) == ESP_OK) {
                    ESP_LOGI(TAG, "Sensor %u ROM: %s", (unsigned)i, rom);
                }

                err = ds18b20_read_temperature(devices[i], &temperature_c);
                if (err == ESP_OK) {
                    ESP_LOGI(TAG, "Sensor %u temperature: %.2f C",
                             (unsigned)i, (double)temperature_c);
                } else {
                    ESP_LOGW(TAG, "Sensor %u temperature read failed: %s",
                             (unsigned)i, esp_err_to_name(err));
                }
            }
        }

        vTaskDelay(pdMS_TO_TICKS(DS18B20_SCAN_INTERVAL_MS));
    }

    /* The monitor is intentionally persistent; this is unreachable. */
    (void)ds18b20_deinit(bus);
}
