# Create your first ESP-IDF project

ESP Native operates on an existing ESP-IDF project folder. This page explains the minimum project shape expected by the build workflow.

## Minimal directory layout

A simple C application can start with:

```text
my-esp-project/
├── CMakeLists.txt
├── sdkconfig.defaults       # optional
└── main/
    ├── CMakeLists.txt
    └── main.c
```

### Root `CMakeLists.txt`

```cmake
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(my_esp_project)
```

### `main/CMakeLists.txt`

```cmake
idf_component_register(
    SRCS "main.c"
    INCLUDE_DIRS "."
)
```

### `main/main.c`

```c
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"

static const char *TAG = "my_app";

void app_main(void)
{
    ESP_LOGI(TAG, "ESP Native ile ilk ESP-IDF uygulamasi basladi");

    while (1) {
        ESP_LOGI(TAG, "Sistem calisiyor");
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}
```

This sample uses only basic ESP-IDF and FreeRTOS facilities. It does not assume any external sensor, LED, or board-specific GPIO connection.

## Open the project

Open `my-esp-project` as the VS Code workspace folder. The root `CMakeLists.txt` should be visible at the top level.

## Configure the target

Run **ESP Native: Select Target** and select the chip that is actually on the board. Do not select a target based only on the board's marketing name; check the module or board documentation.

## Build

Run **ESP Native: Build**. The extension passes the selected target and configured build directory to the ESP-IDF build flow.

If the build fails, first confirm that the project root is open and that both CMake files are correct. Then inspect the ESP Native Output channel.

## Flash and monitor

Connect the board, select its COM port, flash the firmware, and open Monitor. At the default `115200` baud rate, the log should contain the application's startup message.

## Add features incrementally

Add one component or peripheral at a time. For every new hardware feature, record:

- Exact board/module revision.
- Peripheral interface and GPIO assignments.
- Required ESP-IDF component dependencies.
- Power and voltage constraints.
- Expected runtime behavior and failure handling.

Do not copy pin assignments from a different ESP32 board without checking its schematic.
