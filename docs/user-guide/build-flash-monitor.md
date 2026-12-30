# Build, Flash and Monitor

The combined command runs the three primary operations in this order:

1. Build the currently opened project.
2. Flash the resulting firmware to the selected serial port.
3. Start the serial monitor.

The implementation awaits each operation before starting the next. Consequently, a build failure prevents the flash and monitor stages from being reached; a flash failure prevents monitor startup.

## Before starting

Prepare the ESP-IDF environment, select the correct chip target, select the correct serial port, and verify that the board is connected. Confirm that the workspace contains the intended ESP-IDF project.

## Run the command

Open the Command Palette and choose **ESP Native: Build, Flash and Monitor**.

The command is a convenience wrapper around the separate operations. It does not change their underlying behavior, settings, or error handling.

## When to use separate commands

Use separate Build and Flash commands when:

- You want to inspect the build result before programming the board.
- You want to build without connecting hardware.
- You want to flash a previously generated image after confirming the output.
- You need to preserve the monitor session while performing other steps.

## Important

The combined command writes firmware to the device. It should not be used when the selected port or connected board is uncertain. Check the target and port before starting.
