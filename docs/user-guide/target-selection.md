# Target selection

ESP Native currently exposes ESP32-S3 and ESP32-C3. The selected chip must match the silicon fitted to the development board.

## Supported chip identifiers

| Chip | ESP-IDF target | ESP-HAL Rust target |
|---|---|---|
| ESP32-S3 | esp32s3 | xtensa-esp32s3-none-elf |
| ESP32-C3 | esp32c3 | riscv32imc-unknown-none-elf |

The ESP32-S3 uses the Xtensa compiler family; ESP32-C3 uses the RISC-V compiler family.

## Select a target

Run **ESP Native: Select Target** and choose the chip. The command writes espNative.target at workspace scope and updates the target status display.

For ESP-IDF, the selected value is validated and applied as IDF_TARGET to ESP-IDF operations.

## ESP-HAL target selection

For ESP-HAL projects, the selected Rust target triple and toolchain are chosen by the project-creation wizard and stored in .esp-native/project.json.

The current Select Target command updates the VS Code workspace setting; it does not rewrite the ESP-HAL metadata or retarget Cargo. Therefore, do not use Select Target to switch an existing Rust project between chip families. Create a new project for the other target, or perform an advanced retargeting change only when you can update and verify all matching project metadata and Cargo configuration.

## Changing an ESP-IDF target

Changing targets changes the generated CMake configuration. Use a separate build directory or run Clean Build after preserving any generated files you need. Never mix ESP32-S3 and ESP32-C3 outputs in a single build tree.

## Board-specific settings are separate

A chip target does not determine GPIO numbering, board pin aliases, flash size, flash mode, PSRAM presence/type/speed, UART/USB console routing, external sensor wiring, or partition-table suitability. Verify those details against the exact board/module documentation.
