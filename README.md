# ESP Native

A native VS Code extension for ESP-IDF development targeting **ESP32-S3** and **ESP32-C3**.

- ESP-IDF: pinned to **v6.1.1**
- Python: **3.15**
- Windows-first workflow
- No `child_process.exec`
- No `shell: true`
- No external serial-port npm package
- No telemetry
- No OpenOCD or Unity installation requested by this extension

> Status: source project scaffold. It must be compiled and validated on the target Windows machine before daily use. The ZIP does not contain ESP-IDF, Python, toolchains, or firmware.

## 1. Requirements

1. Windows 10/11.
2. VS Code 1.95 or newer.
3. Git, Node.js and npm.
4. ESP-IDF **v6.1.1** checkout.
5. Python **3.15** base installation.
6. Internet access to official Espressif endpoints during environment setup.
7. ESP32-S3 or ESP32-C3 USB serial driver.

This project intentionally does not install OpenOCD or Unity. The tool installation command requests the ESP32-S3 and ESP32-C3 target toolchains.

## 2. Suggested directory layout

This matches the previously selected ESP32 workspace layout:

```text
C:\\ESP32
├── SDK
│   └── esp-idf
├── TOOLCHAIN
├── PYTHON
│   └── idf6.1.1_py3.15
├── BUILD
├── PROJECTS
└── TOOLS
    └── esp-native
```

The extension's Python environment path is configurable. If you want to reuse the existing environment, set it to:

```text
C:\\ESP32\\PYTHON\\idf6.1.1_py3.15
```

Do not create a second virtual environment inside an existing virtual environment.

## 3. Install dependencies and compile

Extract the ZIP to:

```text
C:\\ESP32\\TOOLS\\esp-native
```

Open that folder in VS Code. In the integrated terminal, run:

```powershell
npm.cmd install
npm.cmd run compile
```

Use `npm.cmd`, not `npm`, if PowerShell blocks `npm.ps1` due to execution policy.

If compilation succeeds, VS Code should contain:

```text
out\\extension.js
```

## 4. Run the extension

1. Open the `esp-native` folder in VS Code.
2. Press `F5`.
3. If prompted, select **VS Code Extension Development Host**.
4. In the new Extension Development Host window, open an ESP-IDF project folder.
5. Open Command Palette (`Ctrl+Shift+P`).
6. Run **ESP Native: Setup Environment**.

If F5 does not offer the Extension Development Host option, open the Run and Debug view and create a launch configuration for an Extension Host. The extension source includes no debugger-specific launch file by default.

## 5. Configure settings

Open Settings (`Ctrl+,`) and search for `ESP Native`.

Recommended values for the existing machine layout:

| Setting | Value |
|---|---|
| `espNative.idfPath` | `C:\\ESP32\\SDK\\esp-idf` |
| `espNative.pythonPath` | `C:\\ESP32\\PYTHON\\idf6.1.1_py3.15\\Scripts\\python.exe` or a base Python 3.15 executable |
| `espNative.toolsPath` | `C:\\ESP32\\TOOLCHAIN` |
| `espNative.pythonEnvPath` | `C:\\ESP32\\PYTHON\\idf6.1.1_py3.15` |
| `espNative.target` | `esp32s3` |
| `espNative.port` | `COM4` (only if that is the currently connected board) |
| `espNative.baudRate` | `115200` |

**Python path note:** `espNative.pythonPath` is intended to identify the base Python installation. The environment manager attempts to detect a configured virtual environment and locate its base interpreter, but for a clean setup it is preferable to configure the actual base Python 3.15 executable.

If the configured Python environment already exists and is healthy, setup reuses it. If it is present but broken, the extension asks before recreating it.

## 6. Commands

| Command | Action |
|---|---|
| Setup Environment | Validate IDF/Python, prepare venv, install IDF Python requirements and optionally toolchains |
| Select Target | Select `esp32s3` or `esp32c3` |
| Select Serial Port | Discover COM ports and select one |
| Build | Run `idf.py build` |
| Flash | Stop monitor if needed, then run `idf.py -p PORT flash` |
| Monitor | Open an interactive VS Code terminal running `idf.py monitor` |
| Build, Flash and Monitor | Run the three operations sequentially |
| Clean Build | Confirm, then run `idf.py fullclean` |
| Doctor | Check Python dependencies, ESP-IDF tools, CMake, Ninja and constraints |

Build artifacts are placed in the configured `espNative.buildDirectory`, which must remain inside the workspace root.

## 7. Output and diagnostics

Open **View → Output**, then select **ESP Native**.

The output channel contains build/flash output and Doctor results. Errors are also shown as VS Code notifications.

## 8. Security design

- Child processes are launched with `spawn()` and argument arrays.
- `shell: false` is explicit.
- No `exec()` or `execSync()` calls are used.
- Serial port and target values are validated against allowlists.
- Build directory resolution prevents workspace traversal.
- PowerShell discovery uses a fixed script encoded as UTF-16LE Base64. No user-supplied PowerShell code is evaluated.
- ESP-IDF environment variables are applied to child processes, not the VS Code process.
- Download URL validation is limited to the Espressif ESP-IDF GitHub repository and official Espressif package/download endpoints.
- No telemetry implementation is included.

## 9. Known limitations and validation required

This is a Windows-first initial implementation, not a certified release.

Before relying on it:

1. Compile with `npm.cmd run compile`.
2. Run Setup Environment and inspect the full output.
3. Run Doctor.
4. Confirm the S3 appears as the expected COM port.
5. Test Monitor, keyboard input, terminal close and reconnect.
6. Test Flash after stopping Monitor.
7. Repeat with ESP32-C3.
8. Test cancellation and VS Code shutdown while a process is running.

The serial discovery implementation currently supports Windows COM ports. The validator recognizes the specified `/dev/tty.*` and `/dev/cu.*` forms, but non-Windows discovery is not implemented.

The extension does not bundle ESP-IDF or its toolchains. It calls the configured ESP-IDF checkout and Python environment.

## 10. Troubleshooting

### `Python 3.15 was not found`

Set `espNative.pythonPath` to the absolute path of the base Python 3.15 executable. Avoid the Windows Store alias.

### Constraints file missing

Check that the configured `espNative.toolsPath` contains:

```text
espidf.constraints.v6.1.txt
```

Run Setup Environment again after verifying the IDF checkout and tools path.

### COM port is not listed

Check Windows Device Manager, USB cable, board power and CH343/USB serial driver. Close other serial monitors that may interfere with device discovery or access.

### Port is busy during flash

Close other serial terminal applications. The extension stops its own monitor session before flashing, but cannot safely terminate unrelated applications.

### PowerShell blocks npm

Use:

```powershell
npm.cmd install
npm.cmd run compile
```

No machine-wide execution-policy change is required for those commands.

## 11. License

MIT. See `LICENSE`.
