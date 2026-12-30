# Common errors and diagnostic workflow

Use this page when an ESP Native command fails and the cause is not yet clear. The most efficient diagnostic approach is to identify the earliest failing operation rather than immediately cleaning the build or reinstalling everything.

## Start with the Output channel

1. Open **View → Output** in VS Code.
2. Select the **ESP Native** output channel.
3. Scroll to the first error, not only the final failure summary.
4. Copy the command line and the first complete error block.
5. Note which stage failed: environment, CMake configure, Ninja compile, link, partition check, flash, or monitor.

A final message such as `ninja failed with exit code 1` is usually a summary. The cause normally appears earlier in the output.

## Run Doctor

Run **ESP Native: Doctor** and review its timestamped checks. Fix the first failed check and run Doctor again before testing Build.

Doctor checks the environment; it does not validate all board wiring or firmware runtime behavior.

## Confirm workspace root

The opened folder must be the ESP-IDF project root. It should contain the top-level `CMakeLists.txt`. If the command reports that no workspace is open, open the project folder rather than a source subfolder.

The current command manager uses the first VS Code workspace folder. For a predictable run, open one firmware project as the primary workspace.

## Confirm required paths

Review:

- `espNative.idfPath`
- `espNative.toolsPath`
- `espNative.pythonEnvPath`
- `espNative.pythonPath` when automatic discovery is not suitable

Make sure each configured path points to the expected directory or executable. Do not put the Python executable path into `pythonEnvPath`; that setting expects the environment directory.

## Confirm versions

The current manager expects ESP-IDF 6.1.1. It reads version metadata from `tools/cmake/version.cmake`. A different IDF version is rejected by the recorded implementation.

A base Python installation is not the same as the ESP-IDF Python virtual environment. Run setup and Doctor to check the environment used by ESP Native.

## Confirm the target

Run **ESP Native: Select Target** and verify the selected value matches the physical chip. ESP32-S3 and ESP32-C3 are different targets and use different compiler architectures.

Changing target in an existing build folder can make the CMake cache incompatible. Use the intended build directory and run Clean Build when the generated configuration cannot be reused safely.

## Confirm the serial port

If Flash or Monitor fails before starting, check that a port is selected, that the selected COM port belongs to the board, and that another terminal has not opened it.

## Do not clean too early

Clean Build removes generated output and may remove managed-component state through ESP-IDF's fullclean behavior. It also makes the next build slower because the build tree must be regenerated. First fix missing files, incorrect settings, component dependencies, or compiler errors.

## Preserve a useful failure report

When reporting a failure, include:

- ESP Native version and relevant package setting values (redact usernames or private paths if needed).
- ESP-IDF version.
- Target (`esp32s3` or `esp32c3`).
- The command being run.
- Full first error block and 20–40 lines before it.
- Whether the failure occurred on a clean or incremental build.
- Whether the serial port was in use by another program.

Never include Wi-Fi passwords, access tokens, private keys, or other secrets in a diagnostic paste.
