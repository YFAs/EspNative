# Framework environment setup

ESP Native has separate environment setup paths. Prepare only the toolchain required by the active project.

## ESP-IDF environment

For ESP-IDF projects, configure:
- espNative.idfPath: root of the ESP-IDF 6.1.1 checkout;
- espNative.toolsPath: ESP-IDF-managed tools root;
- espNative.pythonEnvPath: directory for the dedicated IDF Python environment;
- espNative.pythonPath: optional base Python executable.

The current environment manager validates the expected IDF files and reads the version from tools/cmake/version.cmake. It requires version 6.1.1.

It also expects a non-empty constraints file at <toolsPath>/espidf.constraints.v6.1.txt. Python provisioning is performed through ESP-IDF's own installer script. If espNative.installTools is enabled, the setup can request the ESP32-S3 and ESP32-C3 compiler packages, CMake, Ninja, ESP-IDF ROM files, and helper tools.

### Run ESP-IDF setup

1. Open an ESP-IDF project root.
2. Configure the paths in **ESP Native: Open Settings**.
3. Check the installTools setting.
4. Run **ESP Native: Setup ESP-IDF Environment**.
5. Read progress and the first error in the ESP Native Output channel.
6. Run **ESP Native: Run Diagnostics**.

Do not run setup before every build. Re-run it when the SDK/tool paths change or the managed environment needs repair.

## Rust ESP-HAL environment

ESP-HAL projects use rustup and Cargo, plus the Espressif Xtensa toolchain for ESP32-S3, the stable RISC-V target for ESP32-C3, esp-generate, and espflash.

Install rustup from https://rustup.rs first, then restart VS Code and run **ESP Native: Check / Install Rust Tools**. The command checks which items are missing and asks before installing missing components. If all required tools are detected, it reports readiness without running installation commands.

The tool setup command does not install rustup itself. See [Rust ESP-HAL workflow](rust-esphal.md).

## What setup does not do

Neither setup path:
- selects the correct physical board automatically;
- verifies GPIO wiring or external sensor power;
- chooses flash capacity, PSRAM mode, or partition design for a custom board;
- validates application runtime behavior;
- replaces the firmware project's source and configuration.

## Logs

Both setup paths write useful progress and executable output to the ESP Native Output channel. Retain the first failure and the lines immediately before it. Later failures may be consequences of the first missing executable, network, or configuration dependency.
