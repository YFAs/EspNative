# Serial-port selection

ESP Native uses a selected serial port for flashing and monitoring. On Windows, a port normally appears as COM3, COM4, and so on.

## Select a port

1. Connect the board through a data-capable USB cable.
2. Close applications that may have opened the serial interface.
3. Run **ESP Native: Select Serial Port**.
4. Choose the port belonging to the board.
5. Confirm the selected value in the extension view or output message.

The selection is stored at workspace scope in espNative.port.

## Identify the correct COM port

Open Windows Device Manager and note the serial devices. Disconnect and reconnect the board and observe which entry appears or disappears. Check the device description and hardware ID when multiple adapters are attached.

Do not rely on a memorized COM number. Windows can reassign it after a reconnect, driver change, or USB topology change.

## Port validation and limits

ESP Native validates the port name before passing it to the flashing or monitor tool. This protects against malformed port values; it does not prove that the port exists, belongs to the expected physical board, or is currently available.

The serial driver and operating system still determine whether a process can open the port.

## Flash and monitor conflicts

Many serial drivers provide exclusive access. Close other monitor terminals, IDEs, terminal programs, or flashing utilities before starting another operation.

For ESP-HAL, the extension tracks its own espflash monitor terminal and asks to stop it before flashing. This does not automatically stop unrelated third-party serial applications.

## Baud rate

The default baud rate is 115200. Set espNative.baudRate to match the firmware's console configuration. The package schema allows 1200 through 3000000.

A mismatch commonly produces unreadable characters rather than a completely empty connection.

## If no port appears

1. Try a known data-capable cable.
2. Check Device Manager for a COM port or unknown device.
3. Install the correct USB-to-UART/native USB driver if required.
4. Reconnect the board and refresh the Workspace or ESP Native view.
5. Check that the selected connector exposes the board's serial interface.
6. Close other applications that may hold the device.

See [Serial errors](../troubleshooting/serial-errors.md).
