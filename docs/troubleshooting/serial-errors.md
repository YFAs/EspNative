# Serial-port, flash, and monitor errors

ESP Native shares serial-port selection between ESP-IDF and ESP-HAL. The flashing and monitor executables differ: ESP-IDF uses idf.py and its monitor; ESP-HAL uses espflash.

## No serial port is listed

- Use a USB data cable, not a charge-only cable.
- Check Windows Device Manager for a COM port or unknown device.
- Install the correct USB/UART or native USB driver for the board.
- Try another USB port and cable.
- Confirm that the connector exposes the expected serial interface.
- Run **ESP Native: Select Serial Port** again.

## No port selected or stale COM number

Run Select Serial Port and choose the currently connected board. The value espNative.port is saved at workspace scope, but Windows may change the COM number after reconnecting.

## Access denied or port busy

Close:
- other serial monitors;
- other VS Code monitor terminals;
- terminal programs;
- Arduino IDE or vendor tools;
- separate flash utilities.

Only one process may be able to own the serial interface at a time.

## ESP-IDF flash cannot connect

Confirm the selected port, board power, USB driver, cable, and the board-specific boot/download-mode procedure. Check the first error from idf.py output.

## ESP-HAL espflash cannot connect

Confirm espflash is installed and available to the extension, then check the port and board-specific download-mode procedure. ESP-HAL flashes the Cargo ELF using espflash; it does not use idf.py flash.

For an active ESP-HAL monitor, ESP Native asks whether it may stop its own monitor terminal before flashing. If a third-party process still owns the port, close that application manually.

## Monitor output is garbled

Verify espNative.baudRate matches the firmware console rate. The default is 115200. Also verify the selected UART/USB console routing.

Some boot ROM output may use a different baud rate from the application log. This does not necessarily indicate a failed monitor.

## Monitor starts but no output appears

Check board power, selected port, firmware flash result, console routing, reset state, and whether the firmware emits startup logs. Confirm that the selected port belongs to the intended physical board.

## Reboot loop or PSRAM initialization error

Repeated boot output reports device behavior. Verify the exact module, actual PSRAM presence/type, supported bus mode and speed, flash configuration, and board-specific pins. Do not copy settings from a different board revision.

## Monitor does not stop

Close the monitor terminal/session. The ESP-HAL monitor runs in an external VS Code terminal; the ESP-IDF monitor uses the managed ESP-IDF monitor path. If a process remains, inspect Task Manager and retain its name/output before terminating it manually.

Restart VS Code only after recording the first relevant error and confirming that no needed monitor output will be lost.
