# Architecture overview

ESP Native is a TypeScript Visual Studio Code extension that orchestrates ESP-IDF tooling. It is not a replacement build system. Its architecture separates VS Code integration, command orchestration, process execution, environment preparation, serial-device handling, build scheduling/storage, and view/status presentation.

## High-level components

```text
VS Code API
   │
   ├── Activity Bar / TreeView
   │       └── EspNativeViewProvider
   │
   ├── Command Palette commands
   │       └── CommandManager
   │              ├── EnvironmentManager
   │              │      ├── EspIdfManager
   │              │      ├── PythonManager
   │              │      └── DoctorManager
   │              ├── ProcessRunner
   │              ├── SerialManager
   │              │      ├── WindowsSerialDiscovery
   │              │      └── MonitorTerminal
   │              ├── BuildManager / BuildScheduler
   │              └── BuildStorageManager
   │
   └── StatusBarManager
```

The diagram shows conceptual responsibilities. The exact constructor graph can change; consult `src/extension.ts` for the current composition root.

## Composition root

`src/extension.ts` creates the output channel and the main managers, registers the ESP Native TreeView, registers settings and refresh commands, adds disposables to the extension context, initializes status from the current workspace configuration, and logs activation.

This keeps construction and dependency wiring separate from individual command implementations.

## Command layer

`CommandManager` is the user-workflow coordinator. It registers commands, reads workspace settings, checks whether the ESP-IDF environment is ready, selects a target and serial port, resolves the build directory, and invokes the lower-level services.

A command callback catches exceptions, writes an `[ERROR]` message to the ESP Native Output channel, and shows a VS Code error notification.

## Environment layer

`EnvironmentManager` combines IDF validation, Python environment provisioning, tool installation/discovery, and diagnostics. The IDF manager validates the expected 6.1.1 checkout and uses ESP-IDF's own installer script. The Doctor manager reports environment checks.

## Process layer

`ProcessRunner` starts external executables through Node's child-process `spawn` API. It passes an explicit argument array, uses `shell: false`, forwards stdout/stderr, caps captured output, and supports cancellation tokens.

The serial monitor is long-lived and has its own lifecycle handling because it must remain active while the user reads device output.

## Build layer

The build subsystem determines the build directory, selects the parallelism mode, observes CPU and memory, and chooses a direct Ninja path when the existing build tree is compatible. ESP-IDF's `idf.py` remains the fallback and the framework authority for project operations.

Build output is kept on persistent storage. Windows manages its own file cache; the extension does not implement a RAM drive or pin files in memory.

## Serial layer

The serial manager discovers Windows serial ports, maintains the selected port, performs preparation before flashing, and creates/controls the monitor terminal. Port syntax is validated before it is passed to flash and monitor operations.

## Security layer

`SecurityValidator` contains input checks for supported targets, serial-port names, workspace-contained paths, and approved HTTPS endpoints. These controls reduce malformed input and shell/path risks but do not create a kernel-level process sandbox.

See [Security model](../security/security-model.md).

## Data flow for a build

1. The user invokes Build.
2. The command manager requires an open workspace and ready environment.
3. The selected target is validated.
4. The build directory is resolved within the workspace boundary.
5. The build manager/scheduler selects a concurrency policy and job count.
6. The build path uses Ninja directly when its generated build files are suitable, otherwise it uses `idf.py`.
7. Output is streamed to the ESP Native Output channel.
8. The result and duration are recorded and reported.

## Data flow for flashing

1. The command reads the selected serial port or configured fallback.
2. The port name is validated.
3. Serial preparation runs.
4. ESP-IDF `idf.py` receives the `-p <port> flash` action and selected target/build directory.
5. A successful process exit produces a success notification.

## Data flow for monitor

The command manager prepares the required environment and monitor options. The serial manager launches the ESP-IDF monitor process using the configured Python environment and baud rate, streams output to a terminal session, and controls process termination when the session is closed.

## Design principles

- Use native VS Code APIs for user interaction.
- Delegate firmware build/flash/monitor semantics to ESP-IDF.
- Keep process invocation explicit and avoid shell command-string construction.
- Validate user-controlled target, port, and path values.
- Keep build artifacts on persistent storage.
- Make long-running operations cancellable or stoppable where supported.
- Expose detailed diagnostics in the Output channel.
