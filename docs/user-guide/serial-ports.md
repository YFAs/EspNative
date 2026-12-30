# Serial-port selection

ESP Native uses a selected serial port for flashing and the serial monitor. On Windows, ports are typically named `COM3`, `COM4`, and so on.

## Select a port

1. Connect the development board with a USB data cable.
2. Close other programs that may have opened the device's serial interface.
3. Run **ESP Native: Select Serial Port**.
4. Choose the port that belongs to the board.
5. Confirm the selected port in the extension status or output message.

The selected port is saved to the workspace setting `espNative.port`.

## Port validation

Before flash and monitor operations, the extension validates the port name. This prevents malformed values from being passed as the serial-port argument. It does not prove that the port physically exists or that it belongs to the intended board; Windows and the serial subsystem still determine whether the port can be opened.

## Identifying the correct COM port

When multiple devices are connected, note the ports listed in Device Manager before and after connecting the board. The newly appearing entry is often the correct candidate. Check the device's description and hardware ID when several serial adapters are present.

Do not choose a port merely because its COM number is familiar. A port can be reassigned by Windows after reconnection or a USB topology change.

## Flashing and monitoring conflicts

The serial port is an exclusive resource in many driver and terminal configurations. Close another serial monitor, terminal, IDE, or flashing utility before flashing or starting a new monitor session.

ESP Native calls its serial manager's flash-preparation operation before invoking the IDF flash action. This preparation should not be interpreted as proof that every third-party process has released the port.

## Baud rate

The default baud rate is `115200`. Change `espNative.baudRate` when the firmware's console output uses another rate. The setting schema recorded for this extension allows values from 1200 through 3,000,000.

A baud-rate mismatch often produces unreadable characters rather than a completely empty serial connection.

## If no port appears

1. Try a known data-capable USB cable.
2. Check Device Manager for a new COM port or an unknown device.
3. Install the correct USB-to-UART or USB driver for the board, if needed.
4. Reconnect the board and refresh the ESP Native view.
5. Check that the board exposes a serial interface through the connector being used.
6. Close other applications that may have captured the port.

See [Serial errors](../troubleshooting/serial-errors.md) for further diagnostics.
