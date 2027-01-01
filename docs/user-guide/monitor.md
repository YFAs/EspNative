# Serial monitor

The Monitor command opens the serial console for the selected board. The backend depends on the current project framework.

## Start a monitor

1. Connect the board.
2. Run **ESP Native: Select Serial Port** if the current port is not selected.
3. Confirm espNative.baudRate matches the firmware console setting. The default is 115200.
4. Run **ESP Native: Open Serial Monitor**.

## ESP-IDF monitor

For ESP-IDF projects, ESP Native launches the ESP-IDF monitor using the configured IDF checkout, Python virtual environment, tools root, project directory, build directory, selected port, and baud rate.

The extension manages the monitor process and its lifecycle through its serial subsystem. Close or stop the monitor session to release the port.

## ESP-HAL monitor

For ESP-HAL projects, ESP Native opens an external VS Code terminal running espflash monitor with the selected port and baud rate. This terminal is separate from the managed ESP-IDF monitor path.

Close the terminal to stop monitoring. Before flashing, the extension asks whether an active ESP-HAL monitor should be stopped.

## What to inspect

The serial log can help determine whether:
- ROM boot output is visible;
- the bootloader starts;
- the application image is accepted;
- runtime memory and peripherals initialize;
- app_main (ESP-IDF) or the Rust entry point begins execution;
- application logs, errors, panics, or watchdog events occur.

A successful monitor launch only means the terminal/process started. It does not prove that the device is booting or transmitting at the expected rate.

## Troubleshooting

- **Garbled characters:** verify the baud rate and console configuration.
- **No output:** check board power, port selection, cable, console routing, and firmware startup.
- **Port cannot open:** close other serial programs.
- **Repeated reset output:** inspect the first boot error and board configuration.
- **Monitor remains active:** close its terminal/session and confirm the process exits.

See [Serial errors](../troubleshooting/serial-errors.md).
