# Environment setup

ESP Native needs a validated ESP-IDF installation, a compatible Python environment, and the toolchain executables for the selected targets. **Setup Environment** builds and stores the runtime environment state used by subsequent commands.

## Required settings

At minimum, configure:

- `espNative.idfPath`: ESP-IDF 6.1.1 source/check-out root.
- `espNative.toolsPath`: ESP-IDF-managed tools root.
- `espNative.pythonEnvPath`: directory for the ESP-IDF Python virtual environment.

`espNative.pythonPath` supplies the base Python executable used during provisioning. It may be left empty when the extension can discover a suitable interpreter.

`espNative.installTools` controls whether the setup routine asks ESP-IDF's installer to install the target tool packages. If it is false, the tools must already be installed and discoverable beneath `toolsPath`.

## What setup validates

The IDF manager checks for the expected files in the ESP-IDF checkout, reads the version from `tools/cmake/version.cmake`, and requires version `6.1.1`. It also checks that the version-specific constraints file exists and is not empty.

The Python provisioning operation invokes the ESP-IDF tool installer with the `install-python-env` action and the `core` feature set. The setup environment includes paths such as `IDF_PATH`, `IDF_TOOLS_PATH`, and `IDF_PYTHON_ENV_PATH`, as well as pip configuration used by the installer.

When tool installation is enabled, the current tool list includes `xtensa-esp-elf`, `riscv32-esp-elf`, CMake, Ninja, `esp-rom-elfs`, and `idf-exe` for ESP32-S3 and ESP32-C3.

## Run setup

1. Open a valid ESP-IDF project workspace.
2. Open ESP Native settings and verify the three required paths.
3. Confirm `installTools` matches the state of the tools directory.
4. Run **ESP Native: Setup Environment**.
5. Allow the process to finish; it can be cancelled through the VS Code progress notification.
6. Run **ESP Native: Doctor** to inspect the resulting environment.

## What setup does not do

Setup does not create or write your firmware application. It does not select the correct board for you, wire the board, choose flash/PSRAM settings, validate your partition table, or prove that your program behaves correctly.

Do not run environment setup on every firmware build. Once the environment is ready, use Build, Flash, and Monitor. Re-run setup after changing the ESP-IDF checkout, moving the tools or Python environment, or changing the intended toolchain installation.

## Output and logs

The extension writes progress and tool output to the **ESP Native** Output channel. If setup fails, retain the first error message and the preceding setup output; later errors may be consequences of the first failure.

See [Python errors](../troubleshooting/python-errors.md) and [Common errors](../troubleshooting/common-errors.md) for diagnostic steps.
