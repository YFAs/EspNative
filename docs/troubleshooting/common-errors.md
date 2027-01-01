# Common errors and diagnostic workflow

Use this page when an ESP Native operation fails and the source is not yet clear. Start by identifying the active project framework and the earliest failing operation. Reinstalling tools or cleaning the build directory immediately can hide the original cause.

## 1. Identify the active framework

Check .esp-native/project.json:
- framework esphal selects the Rust ESP-HAL backend.
- framework espidf selects the ESP-IDF backend.
- Projects without valid ESP-HAL metadata follow the ESP-IDF path.

ESP-IDF uses idf.py/CMake/Ninja and an IDF Python environment. ESP-HAL uses Cargo, a target-specific Rust toolchain, and espflash.

## 2. Start with the Output channel

1. Open **View → Output** in VS Code.
2. Select **ESP Native**.
3. Find the first meaningful error, not only the final nonzero exit summary.
4. Note whether the failure occurred during setup, project generation, CMake configuration, Ninja/Cargo compilation, linking, flash, or monitor.
5. Keep the command and the surrounding output.

The final message such as "ninja failed with exit code 1" or "cargo build failed" is usually only a summary.

## 3. Run Doctor

Run **ESP Native: Run Diagnostics**.

Doctor selects checks according to the project framework:
- ESP-IDF: configured Python environment, IDF dependencies, and compiler/build tools.
- ESP-HAL: selected Rust compiler/toolchain, Cargo, esp-generate, and espflash.

Fix the first failed check and run Doctor again. A healthy report proves only that the implemented executable/environment checks passed; it does not compile firmware or validate board wiring.

## 4. Confirm the workspace root and metadata

Open the actual project root, not only main, src, components, or the build directory.

An ESP-IDF project normally has a root CMakeLists.txt. An ESP-HAL project has Cargo.toml and .esp-native/project.json.

For generated projects, do not remove .esp-native/project.json. It controls framework and target routing. If the metadata is malformed or missing, inspect it before attempting a manual repair.

## 5. Confirm the framework-specific prerequisites

For ESP-IDF:
- espNative.idfPath points to the ESP-IDF 6.1.1 root.
- espNative.toolsPath points to the IDF tools directory.
- espNative.pythonEnvPath points to the Python virtual-environment directory.
- The constraints file exists and is non-empty.

For ESP-HAL:
- rustup and Cargo are installed.
- The ESP32-S3 Xtensa or ESP32-C3 RISC-V toolchain is installed.
- esp-generate and espflash are available.
- RUSTUP_TOOLCHAIN and the Rust target match project metadata.

See [Python errors](python-errors.md) or [Rust errors](rust-errors.md).

## 6. Confirm target and serial port

The target must match the actual chip. ESP32-S3 and ESP32-C3 use different compiler toolchains.

The selected serial port must be current and belong to the intended board. Windows can reassign COM numbers after reconnecting. Close other serial programs before Flash or Monitor.

Important: for an existing ESP-HAL project, the target triple is read from .esp-native/project.json. The current Select Target command does not retarget that Rust project.

## 7. Do not clean too early

Clean Build removes generated output using idf.py fullclean for ESP-IDF or cargo clean for ESP-HAL. It is destructive to generated build output and the next build takes longer.

First inspect the original error, toolchain, dependency graph, and target. Preserve useful logs before cleaning.

## 8. Preserve a useful failure report

When reporting a problem, include:
- ESP Native and VS Code versions;
- active framework and chip target;
- ESP-IDF version or rustup toolchain details;
- the command being run;
- full first error block and 20–40 lines before it;
- clean or incremental build status;
- selected serial port and whether another application was using it.

Never include Wi-Fi passwords, tokens, private keys, or other secrets in a diagnostic paste.
