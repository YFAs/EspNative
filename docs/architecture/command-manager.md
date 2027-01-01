# CommandManager

CommandManager is the central workflow coordinator. It translates VS Code commands into framework-specific calls and shared device operations.

## Responsibilities

- Register build, flash, monitor, clean, Doctor, target, serial, environment, and build-policy commands.
- Read the espNative workspace configuration.
- Resolve the first active workspace folder.
- Detect ESP-HAL projects from .esp-native/project.json.
- Require a ready ESP-IDF environment for ESP-IDF operations.
- Delegate ESP-HAL build/flash/monitor/clean/Doctor to RustProjectManager.
- Delegate ESP-IDF setup and diagnostics to EnvironmentManager.
- Resolve the workspace-contained ESP-IDF build directory.
- Read the shared serial-port and baud-rate settings.
- Update status and report process failures.

## Backend selection

The active workspace is routed to the Rust backend only when RustProjectManager validates metadata with framework esphal. ESP-HAL metadata also identifies the target used by RustProjectManager.

Other projects use the ESP-IDF path. ESP-IDF operations require the EnvironmentManager ready state; the Rust path does not.

Do not add framework-specific shell commands directly to UI callbacks. Keep the routing and validation in the command/service layer.

## Workspace selection

workspaceRoot() uses the first VS Code workspace folder. If no folder is open, the command fails with an instruction to open a project.

Multi-root workspace behavior is limited. Open the intended firmware project as the primary workspace folder.

## ESP-IDF environment gate

Before IDF operations, the manager checks that the environment ready state, validated IDF information, paths, and exported variables are present. Setup failures must stop the operation before invoking idf.py.

## Build routing

For ESP-HAL, the manager asks RustProjectManager to build using the shared build-job policy.

For ESP-IDF, it obtains the ready environment, validates the configured target, resolves the build directory, logs the scheduler allocation, and delegates to BuildManager. BuildManager chooses direct Ninja or the idf.py fallback.

## Flash and monitor routing

Both backends use the current selected serial port or configured workspace fallback, then validate its shape.

- ESP-IDF flash/monitor uses the ready IDF environment and SerialManager.
- ESP-HAL flash/monitor uses RustProjectManager and espflash.

The ESP-HAL monitor runs in a VS Code terminal. RustProjectManager prompts to stop its own active monitor before starting a flash operation.

## Clean and Doctor routing

Clean displays a confirmation before selecting idf.py fullclean or cargo clean.

Doctor selects the ESP-IDF environment checks or the ESP-HAL Rust executable checks according to project metadata.

## Rust tool setup

The Rust setup command first requires rustup and Cargo. It checks whether espup, the Xtensa toolchain, the C3 RISC-V target, esp-generate, and espflash are present. When all are detected, it reports ready and exits without running installation commands. When components are missing, it asks the user for permission and schedules only missing items.

Do not change this flow to install every Rust component unconditionally.

## Error handling

Registered command callbacks catch exceptions, write [ERROR] messages to the ESP Native Output channel, and show a VS Code notification. Preserve the original process output and use actionable error messages.

## Rules for future commands

- Keep one espNative configuration namespace.
- Preserve the framework boundary.
- Validate user-controlled target, port, path, URL, and executable inputs.
- Prefer explicit argument arrays and shell:false.
- Use cancellable VS Code progress for longer operations.
- Add new command contributions, runtime registration, user documentation, and troubleshooting coverage together.
