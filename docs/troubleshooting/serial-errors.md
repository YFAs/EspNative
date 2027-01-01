# Serial-port and monitor errors

Flash and Monitor require the selected serial port to exist and be accessible. Most serial failures are caused by port selection, driver, cable, exclusive access, baud rate, or board-level configuration.

## No serial port is listed

- Connect the board with a USB data cable, not a charge-only cable.
- Check Device Manager for a COM port or an unrecognized device.
- Install the required USB/UART driver for the board.
- Try a different USB port and cable.
- Confirm that the board exposes the USB/UART interface through the connector in use.
- Run Select Serial Port again.

The port may be reassigned after reconnecting. Select the currently listed port rather than relying on a previously used COM number.

## Flash says no port is selected

Run **ESP Native: Select Serial Port** and choose the board's current port. Confirm that `espNative.port` is not blank or stale.

## Access denied / port busy

Close all applications that may have opened the device:

- Other serial monitors.
- Arduino IDE or other board tools.
- Terminal programs.
- A second VS Code monitor session.
- Separate flashing utilities.

Disconnect and reconnect the board if the port remains locked. Then select the port again.

## Flash starts but cannot connect to the chip

Check the USB cable, port, board power, boot mode, reset/boot button procedure required by the board, and whether another process owns the interface. Follow the board manufacturer's instructions for entering download mode.

Do not repeatedly change flash frequency, voltage, or mode without confirming the hardware specification.

## Monitor opens but characters are garbled

Check `espNative.baudRate` and ensure it matches the application's console baud rate. The default is `115200`. Also verify the firmware console UART/USB configuration.

## Monitor opens but no output appears

Check that:

- The selected port belongs to the intended board.
- The board has power.
- The firmware was flashed successfully.
- The serial console is routed to the interface being monitored.
- The monitor baud rate matches the firmware.
- The application actually emits startup logs.

Some devices print boot-ROM output at a rate different from the application console. Inspect the board and ESP-IDF configuration before concluding that the monitor is not receiving data.

## Reboot loop or PSRAM initialization error

A monitor that shows repeated boot output is reporting what the chip is doing. It is not necessarily causing the reboot.

For external RAM initialization errors, verify the exact ESP32-S3 module/board variant, whether PSRAM is physically fitted, the supported PSRAM type and line mode, chip-select and clock pin configuration if configurable, and supported frequency. Do not copy a PSRAM configuration from another board.

## Monitor does not stop

Close the monitor terminal/session. If the process remains, check Task Manager for a still-running ESP-IDF/Python monitor process, close the stale session, and restart VS Code if needed. Capture the process and terminal behavior before changing the process-management code.
