# Environment management architecture

ESP Native maintains separate environment responsibilities for ESP-IDF and ESP-HAL. The two toolchains must not be conflated.

## ESP-IDF environment

EnvironmentManager coordinates:
- EspIdfManager for checkout validation, version checks, tool discovery, and environment export;
- PythonManager for base-interpreter selection and Python virtual-environment provisioning;
- DoctorManager for IDF environment checks.

The current IDF manager validates version 6.1.1, resolves the configured checkout and tools paths, validates the version-specific constraints file, provisions the dedicated Python environment through ESP-IDF's installer script, optionally installs IDF tool packages, and assembles environment variables for subsequent IDF commands.

## ESP-IDF Python handling

pythonPath refers to the base Python executable. pythonEnvPath refers to the dedicated virtual-environment directory. Routine IDF commands use the interpreter inside that virtual environment.

Do not use the base interpreter as a substitute for the provisioned IDF environment when launching IDF operations.

## ESP-HAL Rust environment

Rust tools are managed separately from EnvironmentManager. CommandManager's Rust setup command checks the user-level rustup/Cargo installation and the required ESP-specific tools.

The current checks include:
- rustup and Cargo;
- espup;
- ESP32-S3 Espressif Rust toolchain and Xtensa compiler;
- ESP32-C3 RISC-V target on stable;
- esp-generate;
- espflash.

The tool setup requires rustup/Cargo to be installed first. When every required item is already present, no installation is run. When items are missing, the user is prompted before installation and only missing components are scheduled.

ESP-HAL builds do not require IDF_PATH, the IDF Python environment, or the ESP-IDF tools root.

## Rust project environment

RustProjectManager reads .esp-native/project.json and derives the Rust target triple and toolchain from the stored target. It also configures rust-analyzer target, targetDir, and RUSTUP_TOOLCHAIN settings in the project .vscode/settings.json, preserving valid existing settings.

## Doctor routing

Doctor checks the active backend:
- ESP-IDF: Python interpreter/dependencies and IDF toolchain/build executables.
- ESP-HAL: selected Rust compiler, Cargo, esp-generate, and espflash.

The exact check details are implementation-dependent and should be kept in sync with source changes.

## Change management

When changing ESP-IDF support, review IDF version parsing, installer arguments, constraints, Python requirements, compiler paths, environment variables, and Doctor checks.

When changing ESP-HAL support, review rustup/espup installation checks, target triples, toolchain selection, generator and flash tool versions, Rust Analyzer settings, and Cargo output resolution.

Update the corresponding user guides and troubleshooting pages whenever either backend changes.


## Environment version marketplace

The Environment Tools Marketplace is a separate host-tool workflow from the ESP-IDF component catalog. It obtains stable ESP-IDF release metadata from the Espressif GitHub API, verifies a shallow recursive Git checkout against the official release commit, and installs SDK versions side by side. Python runtimes are installed into a versioned private directory through the official Windows Python Install Manager. ESP-IDF-managed utilities are sourced from the active SDK's tools.json; exact name@version requests are sent to idf_tools.py, which owns platform selection, download and SHA-256 verification.

Workspace selections are stored in espNative.toolVersions. The active SDK, base Python executable, and Python virtual-environment path are workspace settings. Do not remove previous SDK/tool versions automatically: several projects may intentionally pin different toolchain versions.

When adding tools, keep the following invariants:
- metadata comes from the selected SDK's tools.json, not user-supplied URLs;
- selected tool names and versions must exist in that manifest and support the host platform;
- selected export paths must stay inside the corresponding versioned tools directory;
- selected version paths precede fallback ESP-IDF tool paths in the build environment;
- the Doctor report must run against the same environment that the build commands use.