# ESP Native

**A native Visual Studio Code workflow for ESP-IDF and Rust ESP-HAL development.**

ESP Native is a VS Code extension for creating, building, flashing, and monitoring firmware for ESP32-S3 and ESP32-C3 boards. It brings the common embedded-development tasks into native VS Code Activity Bar views and commands while delegating compilation and device operations to the official toolchains.

The extension supports two separate project backends:

| Backend | Language | Build | Flash | Monitor | Runtime choices |
|---|---|---|---|---|---|
| ESP-IDF | C / C++ | CMake + Ninja through ESP-IDF | idf.py | ESP-IDF monitor | FreeRTOS |
| ESP-HAL | Rust, no_std | Cargo | espflash | espflash monitor | Bare-metal or Embassy async |

The current validated ESP-IDF baseline is **ESP-IDF 6.1.1**. The Environment Tools Marketplace can install and select other stable releases; each alternative release still needs project-level validation. The primary and best-documented host is **Windows 10/11** with a local VS Code workspace.

## Capabilities

- **Project creation:** interactive wizard for ESP-IDF or ESP-HAL projects, target selection, runtime selection, project-name validation, and safe destination checks.
- **ESP-IDF workflow:** environment setup, target selection, adaptive build, flash, serial monitor, clean, and diagnostics.
- **Rust ESP-HAL workflow:** Rust toolchain checks, ESP-HAL project generation, Cargo release builds, espflash programming, serial monitoring, and Rust diagnostics.
- **Native VS Code interface:** ESP Native Activity Bar, project/status view, workspace file explorer, and one unified Marketplace view.
- **Unified Marketplace:** one native catalog for ESP-IDF components, ESP-IDF SDK releases, Python runtimes, Ninja, CMake, compiler toolchains, and other managed tools. It shows installed versions and their active state.
- **Integrity verification:** component files are checked with Git blob SHA-1 and source-manifest SHA-256; ESP-IDF tool archives are verified by the official Espressif installer against SHA-256 values retrieved from the original ESP-IDF release metadata.
- **Adaptive build scheduling:** Automatic, Manual, and Turbo job-count policies.
- **Localization:** English and Turkish interface strings, with a system-language option for extension-owned UI text.
- **Diagnostics:** framework-aware Doctor reports and a dedicated Output channel.

ESP Native orchestrates the official tools; it does not replace the compilers, linkers, frameworks, bootloaders, CMake, Ninja, Cargo, or device flashing utilities.

## Supported targets

| Chip | ESP-IDF target | ESP-HAL target triple |
|---|---|---|
| ESP32-S3 | esp32s3 | xtensa-esp32s3-none-elf |
| ESP32-C3 | esp32c3 | riscv32imc-unknown-none-elf |

Do not infer support for other ESP32 variants. Chip support does not determine board-level GPIO assignments, flash capacity, PSRAM configuration, partition layout, or peripheral wiring.

## Getting started

### 1. Install the extension from source

This repository is currently structured as a TypeScript extension source project. From a local clone:

~~~powershell
npm.cmd install
npm.cmd run compile
~~~

Open the repository in VS Code and press **F5** to launch an Extension Development Host. The repository does not currently document a published Marketplace release or a prebuilt VSIX download; use the packaging workflow only when one is added to the project.

### 2. Create a project

Run **ESP Native: Create Project** from the Command Palette or the ESP Native sidebar.

Choose:
1. Framework: ESP-IDF (C/C++) or ESP-HAL (Rust).
2. Chip: ESP32-S3 or ESP32-C3.
3. Runtime: ESP-IDF uses FreeRTOS; ESP-HAL offers Bare-metal or Embassy async.
4. Project name and parent directory.

The wizard refuses to overwrite an existing destination. See [Project creation](docs/user-guide/project-creation.md).

### 3. Prepare the selected framework

**ESP-IDF:** configure the IDF checkout, tools directory, and Python environment, then run **ESP Native: Setup ESP-IDF Environment**. The environment manager validates the selected SDK version and its matching Python constraints.

**ESP-HAL:** install Rust with rustup first, restart VS Code, then run **ESP Native: Check / Install Rust Tools**. The command checks installed components and asks before installing only missing items. See [Rust ESP-HAL workflow](docs/user-guide/rust-esphal.md).

### 4. Build, flash, and monitor

1. Run **ESP Native: Run Diagnostics**.
2. Select the target if it is not already correct.
3. Run **ESP Native: Build Firmware**.
4. Connect the board and select its current serial port.
5. Run **ESP Native: Flash Firmware**.
6. Run **ESP Native: Open Serial Monitor**.

For the sequential workflow, use **ESP Native: Build, Flash and Monitor** after verifying the target and port.

## Framework-specific behavior

### ESP-IDF

ESP Native prepares the IDF environment and then invokes ESP-IDF's Python tools. The build normally uses the workspace-relative directory:

~~~text
<workspace>/.esp-native/build
~~~

When the generated CMake/Ninja tree is compatible, the extension can invoke Ninja directly with the calculated job count. Otherwise it falls back to the IDF build command. Flashing and monitoring continue to use ESP-IDF tooling.

### ESP-HAL

ESP-HAL projects are generated with the official esp-generate tool. The extension uses Cargo for release builds and espflash for programming and monitoring. The current Rust backend supports one binary Cargo target per project. Rust projects do not require the ESP-IDF Python environment.

The ESP32-S3 Rust environment uses the Espressif Xtensa toolchain; ESP32-C3 uses the stable RISC-V target. See [Rust ESP-HAL workflow](docs/user-guide/rust-esphal.md) and [Rust troubleshooting](docs/troubleshooting/rust-errors.md).

## Build performance

Three policies are available:

- **Automatic:** estimates parallelism from available memory and logical CPU count. Its current heuristic uses 1.5 GiB per job and reserves the greater of 12% of physical RAM or 3 GiB.
- **Manual:** uses the configured job count from 1 through 64.
- **Turbo:** uses a more aggressive estimate, currently 1 GiB per job and a reserve of the greater of 5% of physical RAM or 1 GiB.

The scheduler passes its job count to Ninja for ESP-IDF direct builds and to Cargo for ESP-HAL release builds. These estimates are snapshots, not operating-system memory reservations or performance guarantees.

Build artifacts stay on the normal configured filesystem. ESP Native does not create a RAM disk, virtual drive, or custom in-memory filesystem. Windows manages its own file cache.

## Unified Marketplace

The Marketplace view contains both ESP-IDF project components and host development tools. Component browsing retains search by name, description, category, developer and language, verified README previews, dependency planning, installation, update, rollback, application CMake integration and guarded uninstall. The environment side lists installed ESP-IDF SDKs, Python runtimes and ESP-IDF-managed tools, including each version's path and selected state. Use **Manage Versions** to open the relevant version picker.

The central policy file is `marketplace/catalog.json` in `YFAs/EspNative`. It controls the component registry location and allow/deny rules for SDK, Python and tool versions. Actual installers and tool archives are fetched from their official upstream providers; the central catalog does not replace upstream checksum metadata.

For ESP-IDF-managed tools, the extension fetches Espressif's original `tools/tools.json` from the official ESP-IDF tag at a pinned Git commit, checks its SHA-256 against the local SDK copy, then invokes the official `idf_tools.py` installer. That installer checks the downloaded archive against the original platform-specific SHA-256 and file size. Component files additionally have Git blob SHA-1 and manifest SHA-256 checks.

Marketplace installation does not automatically add a component to the application's dependency list. Use **Add to Application** and review the proposed REQUIRES or PRIV_REQUIRES change.

## Interface and language

The Activity Bar contains the ESP Native workflow view, a Workspace file explorer, and a unified Marketplace view. File selection opens the file in VS Code; the Workspace view is not a replacement for the full Explorer.

The setting **espNative.language** accepts:
- **en** — English (default).
- **tr** — Turkish.
- **system** — use the VS Code localization fallback for extension-owned interface text.

Command titles are also supplied through VS Code's package localization files. See [Settings](docs/configuration/settings.md).

## Documentation

| Guide | Description |
|---|---|
| [Documentation index](docs/index.md) | Recommended reading paths and complete guide map |
| [Requirements](docs/getting-started/requirements.md) | Host, framework, target, and tool requirements |
| [Installation](docs/getting-started/installation.md) | ESP-IDF and Rust environment setup |
| [Quick start](docs/getting-started/quick-start.md) | First build, flash, and monitor |
| [Project creation](docs/user-guide/project-creation.md) | Wizard and CLI project generation |
| [ESP-HAL / Rust](docs/user-guide/rust-esphal.md) | Rust toolchain, build, flash, monitor, and limitations |
| [Workspace view](docs/user-guide/workspace-view.md) | Workspace tree behavior |
| [Build configuration](docs/configuration/build-configuration.md) | Automatic, Manual, and Turbo policies |
| [Settings reference](docs/configuration/settings.md) | All contributed extension settings |
| [Unified Marketplace](docs/user-guide/environment-tools-marketplace.md) | Components, SDKs, Python runtimes, toolchains, and upstream integrity checks |
| [Component package details](docs/user-guide/component-marketplace.md) | Component dependencies, updates, rollback, and project integration |
| [Architecture](docs/architecture/overview.md) | Extension modules and backend routing |
| [Security model](docs/security/security-model.md) | Process execution and security boundaries |
| [Troubleshooting](docs/troubleshooting/common-errors.md) | Diagnostic workflow and framework-specific errors |
| [AI development](docs/ai-development/AI_PROMPT.md) | ESP-IDF prompt and framework selection |
| [Rust AI prompt](docs/ai-development/RUST_ESP_HAL_PROMPT.md) | Rust ESP-HAL project-generation rules |

## Command reference

The following names are the English command titles from the current package localization file. VS Code may show localized titles when its display language is Turkish.

| Command | Purpose |
|---|---|
| ESP Native: Create Project | Create an ESP-IDF or ESP-HAL project |
| ESP Native: Setup ESP-IDF Environment | Prepare the ESP-IDF/Python/tool environment |
| ESP Native: Check / Install Rust Tools | Detect and install missing Rust tools |
| ESP Native: Select Target | Select ESP32-S3 or ESP32-C3 |
| ESP Native: Select Serial Port | Choose the board's serial port |
| ESP Native: Build Firmware | Build the active project with its framework backend |
| ESP Native: Flash Firmware | Flash the active project's firmware |
| ESP Native: Open Serial Monitor | Open the framework-specific serial monitor |
| ESP Native: Build, Flash and Monitor | Run build, flash, and monitor sequentially |
| ESP Native: Clean Build | Remove generated build output using the selected backend |
| ESP Native: Run Diagnostics | Run IDF or Rust environment checks |
| ESP Native: Configure Build | Select Automatic, Manual, or Turbo parallelism |
| ESP Native: Open Marketplace | Open the unified component and development-tools catalog |
| ESP Native: Open Settings | Open ESP Native settings |

## Important limitations

- ESP-IDF versions available from the Environment Tools Marketplace are selected per workspace; ESP-IDF 6.1.1 remains the current validated baseline.
- The documented target list is limited to ESP32-S3 and ESP32-C3.
- The current ESP-HAL backend supports one binary Cargo target per project.
- ESP-HAL monitoring opens an external VS Code terminal running espflash; ESP-IDF uses its managed monitor path.
- Component Marketplace operations are for ESP-IDF components, not Cargo crates.
- The process runner uses explicit executable/argument separation and input validation, but it is not a sandbox. Child processes run with the current user's OS permissions.
- Windows is the primary documented host. Other operating systems need independent verification.

## License

The project metadata declares the MIT license. See the repository's LICENSE file for the license text.
