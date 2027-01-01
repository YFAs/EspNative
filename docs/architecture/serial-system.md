# Serial subsystem architecture

ESP Native shares serial-port selection between the ESP-IDF and ESP-HAL backends, but the monitor process implementation differs.

## SerialManager

SerialManager provides selected-port discovery and state, Windows serial-port discovery, preparation before ESP-IDF flashing, and the managed ESP-IDF monitor lifecycle.

The command manager persists selected ports in the workspace setting espNative.port and reads espNative.baudRate for monitoring/flashing operations.

## WindowsSerialDiscovery

The discovery module searches for serial devices and presents candidates to the user. A detected port is not proof of board identity; the user must select the device attached to the intended target.

Do not hardcode a COM number. Windows may assign a different number after reconnecting, changing drivers, or moving USB ports.

## ESP-IDF monitor

The ESP-IDF monitor path receives the IDF checkout, Python environment, tools root, project path, build directory, selected port, baud rate, and exported environment.

It is a long-running process managed by the extension's serial terminal/session lifecycle.

## ESP-HAL monitor

RustProjectManager starts espflash monitor in an external VS Code terminal with the selected port and baud rate. It tracks that terminal and prevents duplicate Rust monitor sessions within the manager.

Before ESP-HAL flashing, the manager asks the user to stop its active monitor. Declining leaves the monitor running and cancels flashing.

The Rust monitor path does not use the ESP-IDF Python environment or the ESP-IDF MonitorTerminal implementation.

## Flash/monitor coordination

Many serial interfaces are exclusive. ESP Native can manage its own monitor sessions, but cannot guarantee that unrelated third-party terminals or flashing applications have released the COM port.

## Reliability requirements

When changing serial behavior:
- dispose terminal close listeners and event subscriptions;
- stop the monitor process on terminal closure and extension deactivation;
- validate the port at the command boundary;
- preserve workspace port selection;
- prevent duplicate monitor sessions;
- report executable launch and nonzero-exit errors;
- test both ESP-IDF and ESP-HAL paths separately.
