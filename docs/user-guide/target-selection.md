# Target selection

The selected target tells ESP-IDF which chip family to configure and build for. It must match the actual silicon on the development board.

## Current target list

| Display name | ESP-IDF target | Compiler family |
|---|---|---|
| ESP32-S3 | `esp32s3` | Xtensa |
| ESP32-C3 | `esp32c3` | RISC-V |

These are the two targets exposed by the current selection command. Other ESP32 family members are not included in the documented target list.

## Select a target

1. Open the Command Palette with `Ctrl+Shift+P`.
2. Run **ESP Native: Select Target**.
3. Select ESP32-S3 or ESP32-C3.
4. The value is written to the workspace configuration and reflected in the extension status state.

The default value recorded in the extension settings is `esp32s3`.

## How the target is applied

The command manager validates the configured target against an allowlist. Build and other `idf.py` operations include the target as `IDF_TARGET=<target>`.

The target is a compile-time selection. It does not detect the chip through the serial port and should not be treated as an automatic board-identification feature.

## Changing target on an existing workspace

Switching target changes the CMake configuration expected in the build folder. For a different chip, it is safest to use a separate build folder or run Clean Build after confirming that you no longer need the previous generated output. Do not mix ESP32-S3 and ESP32-C3 build artifacts.

The target choice does not determine:

- GPIO wiring or board pin aliases.
- Flash capacity or flash mode.
- PSRAM presence, mode, or speed.
- External sensors or other peripherals.
- Partition-table suitability.

Configure those details in the firmware project's board configuration and `sdkconfig` as appropriate.
