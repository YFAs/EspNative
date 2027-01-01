# System requirements

ESP Native supports two project backends. Check the requirements for the framework you intend to use; installing both toolchains is not required for every project.

## Host and editor

The primary documented host is Windows 10 or Windows 11, 64-bit, with a local VS Code workspace.

Required:
- Visual Studio Code with the extension engine requirement ^1.95.0 or newer compatible version.
- A writable local project directory.
- Enough SSD/free disk space for the selected SDK, compiler toolchain, dependencies, and generated build files.
- A data-capable USB cable and the correct board USB/UART driver for flashing and serial monitoring.

Windows is the best-documented platform. Other operating systems should be treated as unverified unless tested with the required toolchain and serial drivers.

## Common supported chips

| Chip | ESP-IDF target | ESP-HAL target |
|---|---|---|
| ESP32-S3 | esp32s3 | xtensa-esp32s3-none-elf |
| ESP32-C3 | esp32c3 | riscv32imc-unknown-none-elf |

The target list is intentionally limited. Board-level flash, PSRAM, GPIO, USB, and peripheral capabilities must be verified against the exact board/module documentation.

## ESP-IDF requirements

- ESP-IDF checkout: use a stable release offered by the Environment Tools Marketplace. ESP-IDF 6.1.1 is the current validated baseline.
- Base Python executable: selected through espNative.pythonPath or automatic discovery.
- ESP-IDF Python virtual environment: directory configured through espNative.pythonEnvPath.
- ESP-IDF tools root: configured through espNative.toolsPath.
- Version-specific constraints file: <toolsPath>/espidf.constraints.v6.1.txt.
- Toolchain packages for ESP32-S3 and/or ESP32-C3, CMake, and Ninja.

The current development environment uses Python 3.15.x. Use a Python version compatible with the selected ESP-IDF release's constraints file; a Python executable running successfully by itself does not prove that the IDF Python dependencies are installed.

The setup workflow can request Xtensa and RISC-V compiler packages, CMake, Ninja, ESP-IDF ROM files, and helper tools. When automatic installation is disabled, the required tools must already be available under the configured tools root.

## Rust ESP-HAL requirements

- Rust installed using rustup.
- Cargo available in the Rust installation.
- ESP32-S3: Espressif Rust toolchain installed through espup, including the Xtensa compiler.
- ESP32-C3: stable Rust toolchain with the riscv32imc-unknown-none-elf target.
- esp-generate for starter-project generation.
- espflash for programming and serial monitoring.

Install rustup before running **ESP Native: Check / Install Rust Tools**. ESP Native checks for missing components and offers to install only those components. It does not install rustup itself.

The Rust workflow does not require the ESP-IDF Python environment.

## Serial connection

Windows normally exposes the board's USB/UART interface as a COM port such as COM3 or COM4. The selected port must belong to the intended device and must not be held by another monitor or flashing utility.

The default monitor baud rate is 115200. The value can be changed through espNative.baudRate.

## Project root

Open the project root in VS Code. An ESP-IDF project normally contains a root CMakeLists.txt. An ESP-HAL project contains Cargo.toml and ESP Native metadata under .esp-native/project.json.

The command manager uses the first VS Code workspace folder as the active project root. For predictable behavior, open one firmware project as the primary workspace folder.

## Network access

Initial SDK setup, Rust tool installation, generator installation, Cargo dependency resolution, or Marketplace operations may require network access. Build and monitor operations can usually run offline after all required tools and dependencies are present.

## Not required by the core workflow

- Arduino framework.
- RAM disk, virtual drive, or custom in-memory build filesystem.
- OpenOCD for the documented build/flash/monitor workflow.
- ESP-IDF Unity test framework for the documented starter workflow.

These are statements about ESP Native's current core workflow, not limitations of the wider ESP-IDF ecosystem.
