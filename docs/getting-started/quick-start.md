# Quick start

Use the path that matches the active project's framework. ESP-IDF and ESP-HAL share the device workflow, but their environment setup and build tools are different.

## One-time setup: ESP-IDF

1. Open an ESP-IDF project root or create one with **ESP Native: Create Project**.
2. Open **ESP Native: Open Settings**.
3. Set espNative.idfPath, espNative.toolsPath, and espNative.pythonEnvPath.
4. Set espNative.pythonPath to the base python.exe when automatic discovery is not suitable.
5. Keep espNative.installTools enabled when the setup process should install missing IDF tools.
6. Run **ESP Native: Setup ESP-IDF Environment**.
7. Run **ESP Native: Run Diagnostics**.

The current IDF manager validates ESP-IDF 6.1.1.

## One-time setup: ESP-HAL / Rust

1. Install Rust using rustup.
2. Restart VS Code.
3. Open or create an ESP-HAL project.
4. Run **ESP Native: Check / Install Rust Tools**.
5. Confirm installation only if required tools are missing.
6. Reload VS Code when prompted.
7. Run **ESP Native: Run Diagnostics**.

The Rust path does not require the ESP-IDF Python environment.

## Per-project workflow

1. Check that the active project framework is correct.
2. Confirm the chip target. For ESP-HAL, the target is fixed in the generated project metadata.
3. Run **ESP Native: Build Firmware**.
4. Connect the board and run **ESP Native: Select Serial Port**.
5. Run **ESP Native: Flash Firmware**.
6. Run **ESP Native: Open Serial Monitor**.

## Combined fast path

After the environment, project target, and serial port are ready, run **ESP Native: Build, Flash and Monitor**. The command performs the three stages sequentially. A build failure stops the workflow before flashing; a flash failure stops it before the monitor starts.

Always verify the selected board and serial port before using the combined command because it writes firmware to hardware.

## Useful commands

- **ESP Native: Create Project** — create an ESP-IDF or ESP-HAL starter.
- **ESP Native: Run Diagnostics** — run framework-aware checks.
- **ESP Native: Configure Build** — select Automatic, Manual, or Turbo parallelism.
- **ESP Native: Clean Build** — confirmed cleanup through idf.py fullclean or cargo clean, according to the active backend.
- **ESP Native: Refresh View** — refresh the main status/workflow tree.

See [Troubleshooting](../troubleshooting/common-errors.md) when a step fails.
