# Flash firmware

Flash uploads the built firmware to the board attached to the selected serial port. The implementation chooses ESP-IDF or espflash according to the active project framework.

## Pre-flight checklist

- The project built successfully.
- The project framework and chip target are correct.
- The selected serial port belongs to the connected board.
- The port is not held by another monitor or flashing application.
- The board is powered and connected with a data-capable USB cable.
- Flash capacity, mode, partition layout, and memory configuration match the physical module.

## Select the serial port

Run **ESP Native: Select Serial Port** and choose the current COM port. The selection is stored in the workspace setting espNative.port. Windows can assign a different COM number after reconnecting.

## ESP-IDF flash

For an ESP-IDF workspace, ESP Native prepares the serial subsystem and invokes the ESP-IDF flash action with the selected port. The command uses the active IDF environment, project configuration, and generated build outputs.

## ESP-HAL flash

For an ESP-HAL workspace, the extension resolves the ELF produced by Cargo and invokes espflash with:
- the selected port;
- the configured baud rate;
- the resolved firmware ELF.

The current Rust backend supports one binary Cargo target. If the ESP-HAL monitor is active on the selected port, the extension asks whether it may stop the monitor before flashing. Declining cancels the flash operation.

## What success means

A successful flash means the selected flashing tool exited successfully. It does not prove that:
- the firmware boots correctly;
- PSRAM or flash settings match the physical board;
- the application's peripherals are wired correctly;
- the runtime logic is free of faults.

After flashing, open the serial monitor and inspect boot and application logs.

## Common problems

- **No port selected:** run Select Serial Port.
- **Port busy:** stop other serial terminals and monitor sessions.
- **Wrong chip target:** rebuild for the actual chip.
- **ELF not found:** build the ESP-HAL project before flashing.
- **Connection failure:** check cable, driver, board power, and the board-specific download-mode procedure.
- **Boot failure after flash:** inspect monitor output; this is a runtime/configuration problem, not necessarily a flashing failure.

See [Serial errors](../troubleshooting/serial-errors.md).
