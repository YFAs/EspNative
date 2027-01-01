# ESP Native Doctor

Doctor runs diagnostic checks against the configured development environment and writes a timestamped report to the **ESP Native** Output channel.

## Run Doctor

1. Open the Command Palette.
2. Run **ESP Native: Doctor**.
3. Open **View → Output** in VS Code.
4. Select the **ESP Native** output channel.
5. Read the report from the first failed check onward.

## Report format

The report contains a timestamp and one line per check. Passing checks use `[PASS]`; failed checks use `[FAIL]`. The extension shows an information message when the report is healthy and a warning when required checks fail.

The precise set of checks is version-dependent. The current environment implementation validates the ESP-IDF installation and its dependent Python/tool locations; recorded successful setups include checks of Python dependencies, Xtensa/RISC-V compilers, CMake, and Ninja.

## What a healthy report proves

A healthy report means the checks that Doctor currently implements passed at that moment. It is evidence that the host toolchain is available to the extension.

It does not prove:

- The connected board is the target selected in settings.
- USB or UART wiring is correct.
- A flash operation will succeed on every board.
- Flash and PSRAM configuration matches the physical module.
- The firmware has no compile-time or runtime bugs.
- The firmware's partition table fits the physical flash.
- Wi-Fi, Bluetooth, sensors, or other application functions work.

## How to use a failed report

Fix the earliest failure first, then run Doctor again. For example, a missing compiler directory may produce follow-on build failures; resolving the compiler path may clear those secondary symptoms.

Use [Environment setup](environment-setup.md) and the [Troubleshooting](../troubleshooting/common-errors.md) guides to map check failures to settings and files.
