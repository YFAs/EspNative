# Installation and initial configuration

This guide describes the environment setup expected by the current ESP Native extension. It assumes that Visual Studio Code is installed and that the ESP Native extension source or a compiled local extension build is available.

## 1. Prepare the ESP-IDF checkout

Use the version pinned by the current extension manager: **ESP-IDF 6.1.1**. A typical directory layout is:

```text
C:\ESP32\SDK\esp-idf
```

The exact path is not mandatory. The directory must be the ESP-IDF repository root, not its `tools` subdirectory.

Confirm that the following files exist:

```text
<IDF_PATH>\tools\idf_tools.py
<IDF_PATH>\tools\tools.json
<IDF_PATH>\tools\cmake\version.cmake
```

The version file must report 6.1.1. The extension's IDF validation reads these version fields from `version.cmake`.

## 2. Prepare the tools directory

Choose a persistent directory for ESP-IDF-managed tools. For example:

```text
C:\ESP32\TOOLCHAIN
```

This is the directory referenced by `IDF_TOOLS_PATH`. It is not the firmware workspace and should not be confused with the project's build folder.

The setup routine expects the IDF constraints file at:

```text
C:\ESP32\TOOLCHAIN\espidf.constraints.v6.1.txt
```

The constraints file must exist and must not be empty.

## 3. Prepare Python

Install a suitable base Python version for the selected ESP-IDF release. The current development setup uses Python 3.15.x.

Choose a dedicated virtual-environment directory, for example:

```text
C:\ESP32\PYTHON\idf6.1.1_py3.15
```

Configure the **directory**, not the `python.exe` file, in `espNative.pythonEnvPath`.

For the base interpreter, `espNative.pythonPath` accepts the full executable path, for example:

```text
C:\Users\<user>\AppData\Local\Python\pythoncore-3.15-64\python.exe
```

The extension's environment manager uses the configured base interpreter to provision the ESP-IDF Python environment. Later operations use the interpreter inside the configured virtual environment.

## 4. Open the firmware workspace

In VS Code, open the root directory of the ESP-IDF project. The folder should contain the top-level project `CMakeLists.txt`.

Do not open only `main`, `components`, or the generated build folder.

## 5. Configure ESP Native settings

Open the Command Palette and run:

```text
ESP Native: Open Settings
```

Set these three required paths:

| Setting | Example |
|---|---|
| `espNative.idfPath` | `C:\ESP32\SDK\esp-idf` |
| `espNative.toolsPath` | `C:\ESP32\TOOLCHAIN` |
| `espNative.pythonEnvPath` | `C:\ESP32\PYTHON\idf6.1.1_py3.15` |

Set `espNative.pythonPath` to the base Python executable if automatic discovery does not find it. Keep `espNative.installTools` enabled when the tools should be installed by the setup workflow.

See [All settings](../configuration/settings.md) for the meaning of each option.

## 6. Run environment setup

Run **ESP Native: Setup Environment** from the Command Palette or the ESP Native view.

The setup process validates ESP-IDF, checks its constraints file, prepares the ESP-IDF Python environment, and installs the configured tool set when `espNative.installTools` is true. The operation is presented with a VS Code progress notification and supports cancellation.

Wait until VS Code reports that the ESP-IDF environment is ready. If setup fails, open the **ESP Native** Output channel and read the first error and the relevant command output.

## 7. Run Doctor

Run **ESP Native: Doctor**. It produces a timestamped report and records each check as `[PASS]` or `[FAIL]` in the **ESP Native** Output channel.

A healthy report means the checks implemented by the current Doctor manager passed. It does not certify the board wiring, firmware application logic, flash partition design, or every ESP-IDF feature.

## 8. Select a target

Run **ESP Native: Select Target** and choose the correct chip:

- ESP32-S3 → `esp32s3`
- ESP32-C3 → `esp32c3`

The selected target is saved in workspace settings and applied to ESP-IDF operations.

## 9. Select the serial port

Connect the board with a data-capable USB cable. Run **ESP Native: Select Serial Port** and select the COM port belonging to the board.

If the port does not appear, check Windows Device Manager, the board's USB/UART interface, cable, and driver before retrying.

## 10. Verify the complete workflow

Run Build first. If the build succeeds, run Flash. Then run Monitor and confirm that the firmware prints the expected startup message.

The individual operations are documented in [Build](../user-guide/build.md), [Flash](../user-guide/flash.md), and [Monitor](../user-guide/monitor.md).

## If you are developing ESP Native itself

The extension source package uses TypeScript. The recorded package scripts include:

```powershell
npm.cmd install
npm.cmd run compile
```

Use the VS Code Extension Development Host workflow (for example, press `F5` when the launch configuration is present) to run the extension from its source tree. The package metadata identifies the extension as version `0.1.0` and its VS Code engine requirement as `^1.95.0`.

The current documentation package does not assume a particular VSIX packaging command or release pipeline. Add packaging instructions only after the repository's release tooling is confirmed.
