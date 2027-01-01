# ESP Native settings reference

ESP Native contributes its settings under the espNative namespace. Run **ESP Native: Open Settings** to open the filtered settings page, or search for @ext:local.esp-native in VS Code Settings.

The table below is aligned with the current package.json schema. Defaults and accepted values may change in later releases; the checked-out package.json is authoritative.

## Framework and language

| Setting | Type | Default | Allowed values / purpose |
|---|---|---|---|
| espNative.framework | string | espidf | espidf or esphal. Project creation records the selected framework in workspace settings. |
| espNative.language | string | en | en, tr, or system. Controls extension-owned interface strings that use the internal localization helper. |

Command titles are supplied separately through package.nls.json and package.nls.tr.json. VS Code applies those package translations according to its display language.

## ESP-IDF environment

| Setting | Type | Default | Meaning |
|---|---|---|---|
| espNative.idfPath | string | Empty | Root directory of the ESP-IDF checkout. The current manager requires version 6.1.1. |
| espNative.pythonPath | string | Empty | Full path to the base Python executable used during provisioning. Empty allows automatic discovery. |
| espNative.toolsPath | string | Empty | Root directory for ESP-IDF-managed tools. |
| espNative.pythonEnvPath | string | Empty | Directory of the dedicated ESP-IDF Python virtual environment; not the python.exe file. |
| espNative.installTools | boolean | true | Allows the ESP-IDF setup workflow to request installation of the required tool packages. |

The current ESP-IDF setup requires idfPath, toolsPath, pythonEnvPath, and the version-specific constraints file under toolsPath. pythonPath may be left empty when discovery works.

These settings are for ESP-IDF. ESP-HAL builds use rustup, Cargo, espup, esp-generate, and espflash instead of the ESP-IDF Python environment.

## Target and serial

| Setting | Type | Default | Meaning |
|---|---|---|---|
| espNative.target | string | esp32s3 | Target identifier: esp32s3 or esp32c3. |
| espNative.port | string | Empty | Selected serial device, usually a Windows COM port. |
| espNative.baudRate | number | 115200 | Serial monitor baud rate; package schema allows 1200–3000000. |

Target and port selections are saved at workspace scope by their selection commands. The ESP-HAL target used for builds is also recorded in .esp-native/project.json at project creation; the current Select Target command does not rewrite that Rust metadata.

## Build output and storage

| Setting | Type | Default | Meaning |
|---|---|---|---|
| espNative.buildDirectory | string | .esp-native/build | ESP-IDF build directory relative to the workspace root. |
| espNative.buildStorageMode | string | ssd | automatic or ssd. Both resolve to normal persistent filesystem storage in the current implementation; no RAM disk is created. |

The buildDirectory setting is for the ESP-IDF build tree. Cargo maintains Rust build artifacts in its own target directory. Do not point the ESP-IDF build directory at an authored source directory.

The path resolver checks that the resolved ESP-IDF build directory stays inside the workspace boundary. Do not use parent traversal to escape the workspace.

## Build parallelism

| Setting | Type | Default | Range / values |
|---|---|---|---|
| espNative.buildJobsMode | string | automatic | automatic, manual, turbo |
| espNative.buildJobs | integer | 4 | 1–64; used in Manual mode |

The same job policy is used when calculating parallelism for direct Ninja builds and Cargo release builds. See [Build configuration](build-configuration.md).

## Where settings are stored

The target, port, and build-policy commands update settings at VS Code workspace scope. VS Code may store these in .vscode/settings.json or the active workspace file, depending on how the project is opened.

The project-creation wizard also writes framework and target to the generated project's .vscode/settings.json. It stores framework, target, and runtime in .esp-native/project.json.

Avoid defining the same setting at multiple scopes unless you understand VS Code setting precedence.

## Recommended starting configuration

For ESP-IDF:
- Set IDF, tools, and Python environment paths explicitly.
- Keep installTools enabled until the required tool packages are present.
- Use the correct chip target and current COM port.
- Keep buildDirectory at .esp-native/build.
- Start with Automatic parallelism.

For ESP-HAL:
- Install rustup before running the Rust tool setup command.
- Confirm the generated project target in .esp-native/project.json.
- Use Rust Doctor before the first build.
- Select the serial port and match the baud rate to the firmware console.

## Resetting settings

Use VS Code Settings to reset a value. An explicitly stored empty string can differ from an omitted setting when code reads a setting with a default value. Required directory settings must contain valid paths.
