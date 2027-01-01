# Build, Flash and Monitor

The combined command runs three framework-aware operations sequentially:

1. Build the active project.
2. Flash the resulting firmware to the selected serial port.
3. Start the serial monitor.

The project metadata determines which backend is used:
- ESP-IDF: idf.py / Ninja, idf.py flash, ESP-IDF monitor.
- ESP-HAL: Cargo, espflash flash, espflash monitor.

## Before starting

Prepare the toolchain for the active framework, run diagnostics, select the correct target, connect the intended board, and select its current serial port.

For ESP-HAL, the chip target is recorded in .esp-native/project.json when the project is generated. The current Select Target command updates the workspace target setting; it does not rewrite the Rust project's metadata or retarget its Cargo configuration.

## Run the combined command

Choose **ESP Native: Build, Flash and Monitor** from the Command Palette or the ESP Native Quick Actions section.

A build failure prevents flash and monitor. A flash failure prevents monitor startup. ESP-HAL flash also requires the monitor to release the selected port if a monitor is already active.

## When to use separate commands

Use the individual Build, Flash, and Monitor commands when you need to:
- inspect the build result before programming the board;
- build without hardware connected;
- flash a previously built image;
- retain a monitor session while inspecting project files;
- diagnose one stage at a time.

## Safety

The combined operation writes firmware to hardware. Verify the target and serial port before running it. Never assume a familiar COM number still belongs to the same board after reconnecting.
