# System requirements

This page lists the tools and host configuration required by the documented ESP Native workflow.

## Host computer

The primary and best-documented host is Windows 10 or Windows 11, using a local VS Code workspace. The extension invokes local executables and accesses the project's filesystem and serial devices.

A practical development computer should have:

- A supported 64-bit Windows installation.
- Visual Studio Code meeting the extension engine requirement `^1.95.0`.
- A local project directory on a writable filesystem.
- Enough free disk space for ESP-IDF, compiler toolchains, Python packages, and generated build artifacts.
- A USB data cable and the correct USB-to-UART or native USB connection for the development board.

ESP Native's build scheduler observes logical CPU count and available-memory information and calculates a job count. It does not require a fixed CPU or RAM specification. Larger projects and high parallelism require more memory and disk capacity.

## ESP-IDF baseline

The current ESP-IDF manager validates **ESP-IDF 6.1.1**. It reads the version from:

```text
<IDF_PATH>\tools\cmake\version.cmake
```

The manager checks the major, minor, and patch values and rejects a version other than `6.1.1`. Do not assume a different ESP-IDF version is supported merely because `idf.py` exists on disk.

Use a complete ESP-IDF checkout that includes at least the expected tools metadata and scripts, including `tools\idf_tools.py`, `tools\tools.json`, and the version metadata.

## Python

The environment setup uses a base Python executable to create or provision the ESP-IDF-specific virtual environment. It then uses the Python interpreter inside that virtual environment for ESP-IDF operations.

The active development setup uses Python 3.15.x. Compatibility is governed by the selected ESP-IDF release and its requirements/constraints files. A successful Python interpreter installation by itself does not prove that all ESP-IDF dependencies are installed.

Required paths:

- Base Python executable: configured through `espNative.pythonPath`, or discovered by the extension if the setting is empty and its discovery logic finds a suitable interpreter.
- ESP-IDF virtual-environment directory: configured through `espNative.pythonEnvPath`.
- ESP-IDF constraints file: `<toolsPath>\espidf.constraints.v6.1.txt`.

## Toolchain and build tools

The setup workflow can install tools for the two documented targets. The tool set includes:

| Tool | Purpose |
|---|---|
| `xtensa-esp-elf` | Compiler toolchain used by ESP32-S3 |
| `riscv32-esp-elf` | Compiler toolchain used by ESP32-C3 |
| CMake | Configure and generate the build system |
| Ninja | Execute build actions |
| `esp-rom-elfs` | ESP-IDF ROM symbol files used by relevant tooling |
| `idf-exe` | ESP-IDF helper executable package |

When `espNative.installTools` is enabled, the current setup routine requests the above tool packages for `esp32s3` and `esp32c3`. If it is disabled, the user must ensure the required tools already exist under the configured tools directory.

## Supported chip targets

The current target selector exposes:

- `esp32s3`
- `esp32c3`

Do not infer support for other ESP32 variants. Different chips have different peripherals, memory capabilities, instruction sets, and driver support.

## Serial connection

To flash and monitor a board, Windows must expose its USB/UART interface as a serial port, for example `COM4`. The selected port must not be exclusively held by another serial application.

The documented default monitor baud rate is `115200`. The rate can be changed through `espNative.baudRate`.

## Project requirements

The opened workspace must be the root folder of an ESP-IDF project, not an arbitrary source subfolder. A minimal project typically contains a root `CMakeLists.txt` and a `main` component directory.

The current command manager uses the first VS Code workspace folder. Multi-root workspace behavior should therefore be treated as limited; open the intended firmware project as the primary workspace folder.

## Network requirements during setup

Initial environment setup may download Python packages and Espressif tool packages. The current implementation validates approved HTTPS download endpoints for Espressif resources. A network connection and appropriate proxy/firewall access may be required during initial installation. Normal local build operations use the already installed toolchain and project files.

## Not required by the core workflow

- Arduino framework.
- A RAM disk or virtual drive.
- OpenOCD for the documented build/flash/monitor workflow.
- Unity test framework for the documented default project workflow.

These statements describe the current documented core workflow, not every optional facility that ESP-IDF could support independently.
