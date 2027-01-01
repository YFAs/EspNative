# Quick start

This is the shortest safe route from an opened ESP-IDF workspace to a running firmware image.

## One-time environment preparation

1. Open the firmware project's root folder in VS Code.
2. Run **ESP Native: Open Settings**.
3. Set `espNative.idfPath`, `espNative.toolsPath`, and `espNative.pythonEnvPath`.
4. Set `espNative.pythonPath` when automatic base-Python discovery is not suitable.
5. Keep `espNative.installTools` enabled if ESP Native should install the compiler and build tools.
6. Run **ESP Native: Setup Environment**.
7. Run **ESP Native: Doctor** and inspect the report.

## Per-project workflow

1. Run **ESP Native: Select Target**.
2. Choose ESP32-S3 or ESP32-C3 according to the physical chip.
3. Run **ESP Native: Build**.
4. Connect the board and run **ESP Native: Select Serial Port**.
5. Run **ESP Native: Flash**.
6. Run **ESP Native: Monitor**.

## Fast path

After the environment, target, and serial port are configured, use **ESP Native: Build, Flash and Monitor** to run the three operations sequentially.

The combined operation does not replace the separate commands. Use separate Build and Flash commands when you want to inspect the output or avoid writing firmware to the device.

## Useful commands when something goes wrong

- **Refresh View:** refreshes the ESP Native Activity Bar tree.
- **Doctor:** reports environment checks.
- **Open Settings:** opens the extension-specific settings.
- **Clean Build:** removes generated build output after an explicit confirmation. It is not a routine first troubleshooting step; try the focused diagnostics first.

See [Troubleshooting](../troubleshooting/common-errors.md) for error-specific guidance.
