# ESP Native settings reference

ESP Native settings are contributed through VS Code's standard Settings system. Run **ESP Native: Open Settings** to open the filtered settings page, or open Settings and search for `@ext:local.esp-native`.

The table below reflects settings found in the project configuration records and the current development decisions. If the live `package.json` in your checkout declares a different default or enum, use that exact schema as the final authority.

## Environment settings

| Setting | Type | Default / allowed values | Meaning |
|---|---|---|---|
| `espNative.idfPath` | string | Empty | Root directory of the ESP-IDF checkout. The current IDF manager requires version 6.1.1. |
| `espNative.pythonPath` | string | Empty | Full path to the base Python executable used to prepare the ESP-IDF virtual environment. Empty means the extension may attempt automatic discovery. |
| `espNative.toolsPath` | string | Empty | Root directory used for ESP-IDF-managed tools. |
| `espNative.pythonEnvPath` | string | Empty | Directory containing the dedicated ESP-IDF Python virtual environment. This is a directory, not the interpreter executable. |
| `espNative.installTools` | boolean | `true` | When enabled, environment setup requests installation of the supported compiler and utility packages for ESP32-S3 and ESP32-C3. |

`idfPath`, `toolsPath`, and `pythonEnvPath` must be configured for Setup Environment in the recorded implementation. A missing or blank required path produces a configuration error before setup.

## Target and serial settings

| Setting | Type | Default | Constraints / meaning |
|---|---|---|---|
| `espNative.target` | string | `esp32s3` | Allowed target values are `esp32s3` and `esp32c3`. |
| `espNative.port` | string | Empty | Selected serial device, usually a Windows COM name such as `COM4`. |
| `espNative.baudRate` | number | `115200` | Monitor baud rate; recorded setting schema allows 1200–3,000,000. |

The target and port are stored in workspace configuration when selected from the ESP Native commands. The port name is validated before flash and monitor operations.

## Build-directory setting

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `espNative.buildDirectory` | string | `.esp-native/build` | Build directory relative to the workspace root. The path resolver rejects paths that escape the workspace. |

Keep generated build files separate from source code. Do not set this to the project's `main` directory or any directory containing hand-maintained source files.

## Build parallelism settings

| Setting | Type | Default / allowed values | Meaning |
|---|---|---|---|
| `espNative.buildJobsMode` | string | `automatic`; modes: `automatic`, `manual`, `turbo` | Chooses the parallel build policy. |
| `espNative.buildJobs` | integer | `4`; range 1–64 | Number of jobs used when Manual mode is selected. |

The build configuration command provides a Quick Pick for Automatic, Manual, and Turbo. Manual mode asks for a whole number from 1 through 64. The existing manual value is not silently rewritten by switching to Turbo.

See [Build configuration](build-configuration.md) for the scheduler model and trade-offs.

## Build-storage setting

| Setting | Type | Default / allowed values | Meaning |
|---|---|---|---|
| `espNative.buildStorageMode` | string | `ssd`; modes: `automatic`, `ssd` | Selects the build-storage policy. The current project decision is to keep build files on a normal persistent filesystem, preferably an SSD. |

The RAM-disk design was dropped. Neither setting means that ESP Native creates a RAM drive. The extension does not pin build files in memory or control the Windows standby/file cache. Windows manages its own file cache automatically.

The exact handling of any optional custom SSD directory must be checked against the current `BuildStorageManager` and package schema before documenting or setting an additional field. Do not invent an `ssdDirectory` setting if it is not present in the live schema.

## Where settings are stored

The extension updates target, serial port, and build mode with `vscode.ConfigurationTarget.Workspace` in the recorded command implementation. Therefore these selections are associated with the open workspace rather than being treated as one universal machine-wide choice.

VS Code may store workspace settings in a `.vscode/settings.json` file or in the workspace file, depending on how the workspace is opened. Avoid editing the same setting in multiple scopes unless you understand VS Code setting precedence.

## Recommended baseline

For a typical ESP32-S3 or ESP32-C3 project:

- Set IDF, tools, and Python environment paths explicitly.
- Use the correct target for the physical chip.
- Leave `port` empty until the board is connected and selected.
- Keep the monitor baud rate at the firmware's configured console rate, commonly 115200.
- Keep `buildDirectory` at `.esp-native/build` unless there is a clear reason to change it.
- Use Automatic as the conservative starting policy; use Turbo or Manual after observing the project's resource behavior.
- Keep build files on an SSD-backed normal filesystem.

## Resetting a setting

Use VS Code Settings to clear or reset the field. Be aware that an empty string can be different from an omitted setting: the extension may call `get(key, default)` and receive an explicitly stored empty string rather than the fallback value. For required paths, use a valid directory rather than relying on a fallback that may not be applied to an empty value.
