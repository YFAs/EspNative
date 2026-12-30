# Serial monitor

Monitor opens the ESP-IDF serial monitor for the selected board. It is intended for observing boot messages, logs, runtime diagnostics, and application output.

## Start the monitor

1. Connect the board.
2. Run **ESP Native: Select Serial Port** if no correct port is selected.
3. Verify `espNative.baudRate` matches the firmware's console setting. The default is `115200`.
4. Run **ESP Native: Monitor**.

The monitor receives the prepared ESP-IDF environment, Python virtual-environment path, ESP-IDF path, tools path, selected project directory, build directory, and baud rate.

## Monitor process

The serial monitor is managed as a long-running child process and presented through a VS Code terminal/terminal-like session. It streams serial output while the process runs and maintains a running/stopped/failed lifecycle state.

The monitor is separate from the short-lived Build and Flash processes. It normally remains open until the user closes or stops the monitor session.

## Read device logs

Use the serial output to check:

- Whether ROM boot output appears.
- Whether the bootloader starts.
- Whether the partition table and application image are accepted.
- Whether external memory or peripherals initialize.
- Whether `app_main` starts.
- Whether application logs, errors, or watchdog messages appear.

ESP-IDF log macros such as `ESP_LOGI`, `ESP_LOGW`, and `ESP_LOGE` are suitable for structured application diagnostics.

## Stop the monitor

Close or stop the monitor terminal/session. The serial manager is responsible for stopping the child process and releasing its resources. Do not leave multiple monitor processes attached to the same COM port.

## Troubleshooting

- Garbled characters: check baud rate and UART console configuration.
- No output: check selected port, cable, board power, and console routing.
- Port cannot be opened: close other serial applications.
- Repeated reset messages: inspect the first boot error; the monitor is showing a firmware or hardware initialization problem rather than necessarily causing it.

See [Serial errors](../troubleshooting/serial-errors.md).
