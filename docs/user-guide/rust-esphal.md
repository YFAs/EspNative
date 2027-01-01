# Rust ESP-HAL workflow

This guide describes the Rust backend used by ESP Native for ESP32-S3 and ESP32-C3 projects. ESP-HAL projects use Cargo and espflash; they do not use the ESP-IDF Python environment.

## Framework and target model

| Chip | Rust target triple | Rust toolchain |
|---|---|---|
| ESP32-S3 | xtensa-esp32s3-none-elf | Espressif esp toolchain |
| ESP32-C3 | riscv32imc-unknown-none-elf | stable Rust toolchain |

ESP-HAL runtime choices are:
- **Bare-metal:** no Embassy runtime option is selected.
- **Embassy async:** the generator enables Embassy support. Current ESP-HAL ecosystem projects use esp-rtos with its embassy feature; esp-hal-embassy is deprecated.

ESP-IDF projects are separate and use FreeRTOS. Do not use Cargo for an ESP-IDF project or idf.py for an ESP-HAL project.

## Prerequisites

1. Install Rust using the official rustup installer: https://rustup.rs
2. Complete the installation and ensure Cargo and rustup are available.
3. Restart VS Code so the extension host inherits the updated environment.
4. Open an ESP-HAL project or create one with **ESP Native: Create Project**.

ESP Native does not install rustup itself. It requires rustup and Cargo to be installed first.

## Check and install Rust tools

Run **ESP Native: Check / Install Rust Tools**.

The extension checks the following items:
- rustup and Cargo executables.
- espup.
- ESP32-S3 Xtensa compiler/toolchain and the Espressif Rust toolchain.
- ESP32-C3 RISC-V Rust target.
- esp-generate.
- espflash.

If all required tools are detected, the command reports that the environment is ready and does not run installation commands. If tools are missing, it lists the missing items and asks for confirmation before installing only the missing components. The installation can be cancelled through the progress notification.

The first installation may require network access and can take longer because toolchains and Cargo packages must be downloaded. After the tool installation, reload VS Code when prompted.

The project creation wizard can also offer to install esp-generate when it is missing. This is a first-use fallback for project generation; it is not a reason to reinstall the rest of the Rust toolchain.

## Typical Windows tool locations

The default rustup layout is normally:

~~~text
%USERPROFILE%/.cargo/bin/
%USERPROFILE%/.rustup/toolchains/
~~~

For ESP32-S3, the Espressif toolchain includes the Xtensa compiler under the esp toolchain directory. The extension adds the expected Cargo and Xtensa tool paths to the child process environment. If a command works in a PowerShell session but not in VS Code, restart VS Code and inspect PATH and RUSTUP_TOOLCHAIN.

Do not copy the toolchain binaries into the project folder.

## Build

Run **ESP Native: Build Firmware**.

The current backend performs a Cargo release build, using the selected build-parallelism policy:

~~~powershell
cargo build --release --jobs <jobs>
~~~

The extension resolves the ELF output through Cargo metadata and verifies that the expected artifact exists. The first backend implementation supports exactly one binary Cargo target per project. A project with no binary target or multiple binary targets is rejected.

ESP-HAL build output normally appears under Cargo's target directory. Rust build output is separate from the ESP-IDF default build directory .esp-native/build.

## Rust Analyzer and IntelliSense

When the ESP-HAL project metadata is recognized, the extension configures the project's .vscode/settings.json with:
- rust-analyzer.cargo.target set to the selected Rust target triple.
- rust-analyzer.cargo.targetDir set to target/rust-analyzer when not already configured.
- rust-analyzer.cargo.extraEnv.RUSTUP_TOOLCHAIN set to esp for ESP32-S3 or stable for ESP32-C3.

Existing JSON settings are preserved. If the file contains invalid JSON, the extension does not rewrite it. Reload the VS Code window after changing the project target or installing toolchains if the Rust Analyzer diagnostics are stale.

Red squiggles can also appear when rust-analyzer cannot locate the selected compiler/toolchain, even when a shell build works. Run Rust Doctor, check the selected target, and reload the language server before changing correct source imports.

## Flash

1. Connect the board with a data-capable USB cable.
2. Run **ESP Native: Select Serial Port**.
3. Confirm the selected port belongs to the board.
4. Run **ESP Native: Flash Firmware**.

ESP Native resolves the single binary ELF from Cargo metadata and invokes espflash with the selected port and configured baud rate. The default baud rate is 115200. The command does not configure board-specific flash capacity or partition details for you.

If the ESP-HAL monitor is active on the selected port, the extension asks whether it should be stopped before flashing. Flashing is cancelled when the user declines.

## Monitor

Run **ESP Native: Open Serial Monitor**. ESP-HAL monitoring starts espflash monitor in an external VS Code terminal. It is not the same managed monitor process used by the ESP-IDF backend.

Close the terminal/session to stop monitoring. Do not start another monitor or flashing utility against the same serial port at the same time.

## Clean

Run **ESP Native: Clean Build**, confirm the cleanup, and the Rust backend runs:

~~~powershell
cargo clean
~~~

This removes Cargo-generated build output. It does not delete your Rust sources, Cargo.toml, Cargo.lock, or ESP Native project metadata.

## Rust Doctor

Run **ESP Native: Run Diagnostics**. For an ESP-HAL project, the report checks the selected Rust compiler toolchain, Cargo, esp-generate, and espflash. Resolve the first failed item and run diagnostics again.

Doctor checks executable availability; it does not prove that the selected board is connected, that application code compiles, or that the firmware works on hardware.

## Common manual checks

~~~powershell
rustup show
cargo --version
rustc +stable --version
rustc +esp --version
esp-generate --version
espflash --version
rustup target list --installed --toolchain stable
~~~

The ESP32-C3 target should be listed as riscv32imc-unknown-none-elf. Add it manually if required:

~~~powershell
rustup target add --toolchain stable riscv32imc-unknown-none-elf
~~~

## Current backend limitations

- Only ESP32-S3 and ESP32-C3 are exposed by the target selector.
- One binary Cargo target per ESP-HAL project is supported.
- Rust serial monitoring runs in an external VS Code terminal.
- The current Rust Doctor checks the selected compiler, Cargo, esp-generate, and espflash; it is not a complete validation of every crate dependency.
- The Rust backend does not require or configure the ESP-IDF Python environment.
- Cargo crates are not managed by the ESP-IDF Component Marketplace.
