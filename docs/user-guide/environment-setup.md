# Framework environment setup

ESP Native has separate environment setup paths. Prepare only the toolchain required by the active project.

## ESP-IDF environment

For ESP-IDF projects, configure:
- espNative.idfPath: root of the ESP-IDF 6.1.1 checkout;
- espNative.toolsPath: ESP-IDF-managed tools root;
- espNative.pythonEnvPath: directory for the dedicated IDF Python environment;
- espNative.pythonPath: optional base Python executable.

The environment manager validates the SDK layout and reads the selected version from tools/cmake/version.cmake. Supported SDK releases are not hardcoded to a single patch version; the matching constraints file is selected from the SDK major/minor version.

It also expects a non-empty version-matched constraints file at <toolsPath>/espidf.constraints.v<major>.<minor>.txt. Python provisioning is performed through ESP-IDF's own installer script. If espNative.installTools is enabled, the setup can request the ESP32-S3 and ESP32-C3 compiler packages, CMake, Ninja, ESP-IDF ROM files, and helper tools.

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


## Environment Tools Marketplace

Open **ESP Native: Environment Tools Marketplace** from the Environment section in the Activity Bar. It is separate from the Component Marketplace and manages host-side toolchains:

- **ESP-IDF SDK:** browse official stable Espressif releases. Each SDK is installed side by side; the selected workspace path changes only after the downloaded Git checkout matches the release commit reported by GitHub.
- **Python runtime:** on Windows, list versions from the official Python Install Manager and install the chosen runtime into the ESP Native runtimes directory. A separate IDF virtual environment is created for the selected SDK/Python major-minor pair.
- **ESP-IDF tools:** browse the selected SDK's own tools.json catalog for Ninja, CMake, Xtensa/RISC-V compilers, OpenOCD and other available tools. The ESP-IDF installer downloads the selected name@version and validates its platform-specific SHA-256 checksum.

Selections are stored in workspace settings. Previously installed SDKs and tool versions are retained so projects can switch versions without deleting the other versions. The selected tool directories are placed before the default tool paths for the active build environment. SDK compatibility and Python package constraints are still validated by ESP-IDF during environment setup.

The Environment Tools Marketplace never downloads arbitrary URLs supplied by a catalog entry. ESP-IDF tool downloads are delegated to the selected SDK's idf_tools.py and its checked-in tools.json metadata.