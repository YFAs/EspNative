# Serial subsystem architecture

The serial subsystem handles port discovery, the selected device, preparation before flashing, and the lifecycle of the ESP-IDF monitor.

## SerialManager

The serial manager exposes a port-selection operation, stores the currently selected port, provides a selected-port getter, prepares the port before flashing, and starts the serial monitor with a structured options object.

The command manager persists a port selection into workspace settings and updates extension status state.

## WindowsSerialDiscovery

The Windows discovery module searches for available serial devices and presents suitable port names to the serial manager. A discovered port is a candidate; the user must choose the one connected to the target board.

Do not hardcode a COM number. Windows may assign a different number after a reconnect, driver change, or USB topology change.

## MonitorTerminal

The monitor terminal launches the ESP-IDF monitor process using the configured IDF path, Python virtual environment, tools path, baud rate, and environment. It streams output and tracks monitor process states. It can stop the process when the terminal/session is closed or disposed.

The monitor is a long-running process, unlike one-shot build or flash operations.

## Flash/monitor coordination

Before flash, the command manager calls the serial manager's preparation method. Monitor startup uses the selected port (or the workspace-configured port if no in-memory selection is present) and the configured baud rate.

The subsystem cannot guarantee that an unrelated process has released a COM port. If a port is busy, close all other terminal and flashing applications.

## Reliability requirements for changes

When modifying the serial subsystem:

- Dispose subscriptions and event emitters.
- Stop child processes on terminal closure and extension deactivation.
- Keep port-name validation at the command boundary.
- Preserve the selected-port persistence behavior.
- Avoid starting two monitor processes for the same port.
- Report the executable launch error and exit state to the user.
