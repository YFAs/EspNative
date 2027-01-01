# ESP Native diagnostics (Doctor)

Doctor selects a diagnostic set according to the active project framework and writes the results to the ESP Native Output channel.

## Run diagnostics

1. Open the Command Palette.
2. Run **ESP Native: Run Diagnostics**.
3. Open **View → Output**.
4. Select **ESP Native**.
5. Read the report from the first failed check.

## ESP-IDF project checks

For ESP-IDF projects, Doctor validates the prepared Python virtual environment and ESP-IDF Python dependencies, and checks the compiler and build tools discovered through the configured environment. The exact checks may evolve with the implementation.

## ESP-HAL project checks

For ESP-HAL projects, Doctor checks:
- the compiler for the selected target/toolchain;
- Cargo;
- esp-generate;
- espflash.

The ESP32-S3 path uses the Espressif Rust toolchain; the ESP32-C3 path uses stable Rust.

## Report interpretation

Passing checks are marked [PASS]; failures are marked [FAIL]. A healthy report means the checks implemented by the current version passed at that moment.

Doctor does not prove:
- the board is connected to the selected COM port;
- the selected chip matches the physical board;
- firmware source code compiles or behaves correctly;
- flash and PSRAM settings match the module;
- external peripherals are wired or powered correctly;
- every dependency or crate version is compatible with an application.

## Resolve failures

Fix the earliest failing item, then run diagnostics again. A missing compiler executable can cause several downstream build errors; correcting the underlying tool path is more effective than cleaning the build directory.

Use [ESP-IDF environment setup](environment-setup.md), [Rust ESP-HAL](rust-esphal.md), and the [troubleshooting index](../troubleshooting/common-errors.md).
