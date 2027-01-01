# Architecture overview

ESP Native is a TypeScript Visual Studio Code extension that coordinates two firmware backends: ESP-IDF (C/C++) and ESP-HAL (Rust). It keeps the editor UI, project metadata, command orchestration, process execution, environment management, build scheduling, and serial workflow in separate modules.

## High-level architecture

~~~text
VS Code API
│
├── Activity Bar / TreeViews
│   ├── EspNativeViewProvider
│   ├── WorkspaceViewProvider
│   └── ComponentViewProvider
│
├── Project creation
│   └── ProjectCreationManager
│       ├── ESP-IDF project provider logic
│       └── ESP-HAL / esp-generate logic
│
├── Command orchestration
│   └── CommandManager
│       ├── EnvironmentManager (ESP-IDF)
│       ├── RustProjectManager (ESP-HAL)
│       ├── BuildManager / AdaptiveBuildScheduler
│       ├── BuildStorageManager
│       └── SerialManager
│
├── Component Marketplace
│   ├── ComponentMarketplace
│   └── ComponentCommands
│
└── Shared services
    ├── ProcessRunner
    ├── SecurityValidator
    ├── StatusBarManager
    └── Localization helper
~~~

The diagram is conceptual. Consult src/extension.ts for the current object construction and dependency wiring.

## Composition root

src/extension.ts creates the output channel and shared services, constructs the project, command, component, workspace, and view managers, registers the TreeViews, and places their disposables into the extension context.

The extension currently provides three views in the Activity Bar container: ESP Native, Workspace, and Components.

## Project metadata and backend routing

The project wizard and CLI write .esp-native/project.json with:
- schemaVersion;
- framework (espidf or esphal);
- target (esp32s3 or esp32c3);
- runtime (freertos, bare-metal, or embassy).

The command manager asks RustProjectManager whether the active workspace is an ESP-HAL project. If so, build/flash/monitor/clean/Doctor route to the Rust backend. Other workspaces follow the ESP-IDF path.

This routing prevents Cargo from being used for ESP-IDF projects and prevents idf.py from being used for ESP-HAL projects.

## Command layer

CommandManager registers the user-facing commands, reads VS Code workspace configuration, selects target and serial port values, resolves the IDF build directory, manages progress/status, and delegates to framework services.

ProjectCreationManager owns the interactive project wizard. The companion CLI in src/cli.ts provides non-GUI project creation with equivalent framework, target, runtime, name, and output parameters.

## ESP-IDF environment layer

EnvironmentManager coordinates EspIdfManager, PythonManager, and DoctorManager. It validates the ESP-IDF 6.1.1 checkout, prepares the Python environment, optionally installs IDF tools, builds environment variables, and reports diagnostics.

ESP-IDF operations require the ready environment state. The Rust backend does not depend on this Python environment.

## Rust backend

RustProjectManager reads and validates project metadata, configures Rust Analyzer workspace settings for ESP-HAL, selects the target-specific Rust toolchain environment, invokes Cargo release builds, resolves a single binary ELF through Cargo metadata, flashes with espflash, and starts an external espflash monitor terminal.

The Rust tool installation command lives in CommandManager. It requires rustup/Cargo to exist first and checks installed components before offering to install missing tools.

## Build layer

AdaptiveBuildScheduler calculates Automatic and Turbo job counts from CPU and memory observations. Manual mode uses the configured job count. The job count is applied to direct Ninja builds and Cargo release builds.

For ESP-IDF, BuildManager uses a compatible generated Ninja build tree directly where possible and otherwise falls back to idf.py. For ESP-HAL, RustProjectManager runs Cargo.

Generated build data remains on persistent filesystem storage. Windows manages its own file cache; ESP Native does not create a RAM disk.

## Serial layer

SerialManager provides port discovery, selection, validation boundary coordination, and the ESP-IDF monitor lifecycle. ESP-HAL monitoring is handled separately by RustProjectManager through an external VS Code terminal running espflash monitor.

## Component Marketplace

ComponentMarketplace and ComponentCommands manage ESP-IDF component packages using the repository registry and project lock file. This system does not manage Cargo crates.

## Security layer

ProcessRunner uses explicit executable/argument separation and shell:false, streams output, bounds captured output, and supports cancellation. SecurityValidator checks selected targets, serial-port syntax, workspace build paths, and approved download URLs.

These protections do not create a security sandbox. Tool processes run with the current user's OS permissions.

## Framework data flows

### ESP-IDF build

1. The user runs Build Firmware.
2. The command manager checks ESP-IDF environment readiness.
3. The selected target and workspace-contained build directory are resolved.
4. The scheduler chooses a job count.
5. The extension uses direct Ninja when the build tree is compatible; otherwise it invokes idf.py.
6. Output is streamed to the ESP Native Output channel.

### ESP-HAL build

1. The user runs Build Firmware.
2. Project metadata identifies the workspace as ESP-HAL and provides the target.
3. The scheduler chooses a job count.
4. RustProjectManager invokes cargo build --release --jobs.
5. Cargo metadata is used to locate the single binary ELF.
6. The extension verifies the artifact and reports the result.

### Flash and monitor

The command manager reads the selected serial port and baud rate. ESP-IDF uses its IDF flash/monitor tools; ESP-HAL uses espflash and an external terminal for monitoring. Both backends share the serial-port selection setting.

## Design principles

- Use native VS Code APIs for the main user interface.
- Keep ESP-IDF and ESP-HAL build paths separate.
- Let each framework own its project and dependency semantics.
- Use explicit process arguments and trusted executable resolution.
- Validate user-controlled targets, ports, paths, and network destinations.
- Keep generated files on persistent storage.
- Make long operations cancellable or stoppable where supported.
- Report actionable diagnostics in the ESP Native Output channel.
