# ESP Native

**Native ESP-IDF development workflow for Visual Studio Code**  
**Documentation version:** 1.0  
**Extension version documented:** 0.1.0  
**ESP-IDF baseline:** 6.1.1  
**Primary platform:** Windows 10 / Windows 11

ESP Native is a Visual Studio Code extension intended to make common ESP-IDF development tasks available through native VS Code commands and an Activity Bar view. It provides a managed workflow for environment setup and validation, target selection, serial-port selection, firmware builds, flashing, serial monitoring, and cleaning generated build output.

It is designed around the official ESP-IDF toolchain rather than the Arduino framework. The currently documented chip targets are **ESP32-S3** and **ESP32-C3**.

> **Accuracy note:** This documentation is based on the ESP Native 0.1.0 implementation details and behavior recorded during development through 27 December 2026. A feature marked as implemented has supporting source or test evidence in the project history. A feature marked as partially verified has a working implementation but not exhaustive coverage across all boards and host configurations. Always treat the checked-out `package.json` and source code as the final authority if they differ from this guide.

## At a glance

- Native VS Code Activity Bar and TreeView interface; no custom Webview is required for the main panel.
- ESP-IDF 6.1.1 environment validation and setup.
- ESP32-S3 and ESP32-C3 target selection.
- Windows serial-port discovery and selected-port management.
- Build, Flash, Monitor, Build–Flash–Monitor, Clean Build, and Doctor commands.
- Adaptive build parallelism: Automatic, Manual, and Turbo modes.
- Direct Ninja build execution when the configured build directory contains a compatible Ninja/CMake build; fallback through `idf.py` when direct Ninja execution cannot be used.
- Build artifacts remain on the configured filesystem, normally the project SSD/NTFS volume. Windows manages its own file cache.
- Process execution uses argument arrays with `shell: false`, cancellation support, bounded captured output, and explicit validation of targets, serial-port names, URLs, and workspace-relative paths.
- Component Marketplace with category/search browsing, dependency planning, SHA-verified installation, application CMake integration, update checks, version history, rollback, and guarded uninstall.

## What ESP Native is — and is not

ESP Native is a workflow controller around ESP-IDF. It prepares the environment variables and executable paths needed to run Espressif's tools, invokes the ESP-IDF build/flash operations, starts the ESP-IDF serial monitor, and presents status and output through VS Code.

It does not replace ESP-IDF, CMake, Ninja, the Xtensa/RISC-V compiler toolchains, Python, or the device bootloader. The firmware source code remains the responsibility of the project being opened in VS Code.

The extension is not an operating-system sandbox. It validates inputs and launches child processes without a shell, but those processes still run under the current user's Windows account and inherit the permissions and access granted to that account.

The default documented workflow does not depend on OpenOCD or the ESP-IDF Unity test framework. Debug-probe workflows and Unity-based testing are outside the current core feature set.

## Main workflow

1. Open the root folder of an ESP-IDF project in VS Code.
2. Configure the ESP-IDF, tools, and Python virtual-environment paths in ESP Native settings.
3. Run **ESP Native: Setup Environment**.
4. Select **ESP32-S3** or **ESP32-C3**.
5. Build the project.
6. Select the board's serial port.
7. Flash the firmware.
8. Start the serial monitor and inspect the device output.

The complete walkthrough is in [Getting Started](docs/getting-started/quick-start.md).

## Documentation map

| Section | What it covers |
|---|---|
| [Getting started](docs/getting-started/requirements.md) | Requirements, installation, first project, quick start |
| [User guide](docs/user-guide/activity-bar.md) | Activity Bar, environment setup, targets, ports, build, flash, monitor, clean, doctor |
| [Component Marketplace](docs/user-guide/component-marketplace.md) | Browse, install, dependency resolution, CMake integration, updates, rollback, and safe uninstall |
| [Configuration](docs/configuration/settings.md) | Extension settings, build policies, build-directory layout |
| [Architecture](docs/architecture/overview.md) | Extension lifecycle, commands, environment, process, build and serial modules |
| [Security](docs/security/security-model.md) | Input validation, path boundaries, child-process behavior and limitations |
| [Troubleshooting](docs/troubleshooting/common-errors.md) | Common setup, build, Python and serial-port failures |
| [AI development](docs/ai-development/AI_PROMPT.md) | Copy-ready prompt and rules for generating ESP-IDF projects for ESP Native |
| [Contributing](docs/contributing/documentation-maintenance.md) | How to keep documentation aligned with code |

## Core commands

| Command Palette title | Purpose |
|---|---|
| `ESP Native: Setup Environment` | Validate and prepare the ESP-IDF environment |
| `ESP Native: Select Target` | Select ESP32-S3 or ESP32-C3 |
| `ESP Native: Select Serial Port` | Discover and select a serial port |
| `ESP Native: Build` | Compile the open ESP-IDF project |
| `ESP Native: Flash` | Upload the built firmware to the selected board |
| `ESP Native: Monitor` | Open the ESP-IDF serial monitor |
| `ESP Native: Build, Flash and Monitor` | Run build, flash, then monitor sequentially |
| `ESP Native: Clean Build` | Confirm and remove generated build output through `idf.py fullclean` |
| `ESP Native: Doctor` | Run environment diagnostics and report checks |
| `ESP Native: Configure Build` | Select Automatic, Manual, or Turbo build parallelism |
| `ESP Native: Open Settings` | Open ESP Native extension settings |
| `ESP Native: Refresh View` | Refresh the ESP Native sidebar |
| `ESP Native: Browse Component Marketplace` | Browse published components by category and search text |
| `ESP Native: Add Component to Application` | Preview and add an installed component to main/CMakeLists.txt |
| `ESP Native: Check Component Updates` | Compare installed component versions with the current catalog |
| `ESP Native: Update All Components` | Update every component with an available compatible version |
| `ESP Native: Rollback Component` | Restore a previously installed component version |
| `ESP Native: Uninstall Component` | Remove a component only after file-integrity checks |

## Supported baseline

| Component | Documented baseline |
|---|---|
| VS Code API | `^1.95.0` engine requirement |
| ESP-IDF | Exactly `6.1.1` is validated by the current IDF manager |
| Python | Current development environment uses Python `3.15.x`; the configured IDF virtual environment is used for ESP-IDF operations |
| Build system | CMake + Ninja |
| C compiler targets | Xtensa for ESP32-S3; RISC-V for ESP32-C3 |
| Chip targets | `esp32s3`, `esp32c3` |
| Extension language | TypeScript, strict compiler configuration |

Compatibility outside this baseline must be verified before being advertised. The fact that the TypeScript implementation contains non-Windows path branches does not mean every host platform has equivalent testing or support.

## Important design decisions

### Native-first interface

The main user interface uses the VS Code Activity Bar and TreeView APIs. Commands and settings remain accessible through the standard Command Palette and Settings UI.

### ESP-IDF is the framework

Projects generated for this environment should use official ESP-IDF project structure, CMake component registration, ESP-IDF drivers and services, and FreeRTOS APIs as appropriate. Arduino-specific APIs should not be introduced unless explicitly requested.

### Build files stay on disk

The default build folder is `.esp-native/build`, relative to the opened workspace. The extension does not create a RAM disk, virtual drive, custom filesystem, or pinned in-memory build cache. Windows may cache file data automatically and reclaims cache memory when applications need it; ESP Native does not control that cache.

### Explicit resource policy

Automatic and Turbo modes estimate an appropriate Ninja job count from host CPU and memory observations. Manual mode uses the configured job count. These are scheduling policies, not guarantees that a particular job count is optimal for every project.

## Development status and evidence

The recorded environment successfully compiled and built ESP32-S3 projects with ESP-IDF 6.1.1. A recent Turbo-mode build on a machine reporting 20 logical processors and 31.71 GB total RAM selected 20 parallel jobs. A no-source-change incremental build completed in 407 ms, and a source-change build that executed nine Ninja steps completed in 7.14 seconds. These timings are examples from one specific project and machine, not benchmarks or performance guarantees.

See [CHANGELOG](CHANGELOG.md) for the documented baseline and recorded validation.

## License

The extension package metadata identifies the project license as MIT. Confirm that the repository contains the corresponding `LICENSE` file before redistributing a source archive or binary package. This documentation ZIP contains Markdown documentation only and does not add or replace a license file.
