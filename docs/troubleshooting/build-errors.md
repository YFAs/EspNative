# Build errors

Build errors depend on the active backend. ESP-IDF uses CMake/Ninja and an IDF Python environment; ESP-HAL uses Cargo and a target-specific Rust toolchain.

## ESP-IDF: idf.py or Python cannot be found

Confirm Setup ESP-IDF Environment completed, espNative.idfPath points to ESP-IDF 6.1.1, and the virtual-environment interpreter exists under:

~~~text
<pythonEnvPath>/Scripts/python.exe
~~~

Do not put the base Python executable path in espNative.pythonEnvPath. See [Python errors](python-errors.md).

## ESP-IDF: CMake cannot find project.cmake

Check the project root CMakeLists.txt and IDF environment:

~~~cmake
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(my_project)
~~~

IDF_PATH must point to the ESP-IDF repository root. Do not hardcode another developer's SDK path.

## ESP-IDF: source file or header not found

Check that every source is registered in the relevant idf_component_register call, that INCLUDE_DIRS contains the required header directory, and that dependencies are declared with REQUIRES or PRIV_REQUIRES as appropriate.

A successful editor autocomplete is not proof that CMake's component dependency graph is correct.

## ESP-IDF: compiler or API error

Read the first compiler error. Verify the API, header, component name, Kconfig option, and return type against ESP-IDF 6.1.1. Do not mix declarations from another ESP-IDF release.

If an AI assistant generated the code, supply the exact error and ask it to verify the relevant 6.1.1 declaration instead of inventing a replacement API.

## ESP-IDF: linker or undefined reference

Check source registration, component dependencies, function definitions, C/C++ linkage, linker script, and memory section placement. Do not copy arbitrary archives into the build directory to silence a missing symbol.

## ESP-IDF: partition size failure

Inspect the partition table, app partition size, firmware image size, flash offsets, and the physical flash capacity of the module. A configuration value cannot add physical flash memory.

## ESP-IDF: direct Ninja failure

When direct Ninja is selected, inspect the first failing build action. Check that build.ninja and CMakeCache.txt match the current chip target and ESP-IDF installation.

If the generated build tree is incompatible, ESP Native may use the idf.py build fallback. Clean only after preserving logs and confirming that stale generated files are the cause.

## ESP-HAL: compiler/linker or target-not-found failure

Confirm that .esp-native/project.json identifies the expected target. The Rust backend selects:
- ESP32-S3: Espressif esp toolchain and Xtensa target.
- ESP32-C3: stable toolchain and riscv32imc-unknown-none-elf target.

Run **ESP Native: Run Diagnostics**. For S3, check rustc +esp and xtensa-esp32s3-elf-gcc. For C3, verify the stable target is installed.

See [Rust errors](rust-errors.md).

## ESP-HAL: no binary Cargo target or multiple binary targets

The current backend resolves one root-package binary through cargo metadata. It fails when no binary target exists or when more than one is declared. This is a documented backend limitation, not a missing compiler.

## ESP-HAL: Cargo build fails but Rust Analyzer is green

The Rust language server and Cargo build are separate checks. Read the first Cargo compiler/linker error, verify the selected target and dependencies, and run Doctor. See [Rust Analyzer troubleshooting](rust-errors.md#rust-analyzer-shows-red-imports-or-unresolved-crates).

## Build succeeds but board fails at boot

A successful link and flash image do not verify runtime hardware. Inspect serial output for bootloader, partition, PSRAM, reset, panic, or watchdog failures. Confirm the exact board/module revision, flash configuration, PSRAM capability, GPIO mapping, and peripheral wiring.

A PSRAM initialization error is a runtime memory/board configuration issue, not a Ninja scheduling problem.

## Clean-build caution

Clean Build invokes idf.py fullclean for ESP-IDF or cargo clean for ESP-HAL. Preserve useful logs and confirm that cleanup is appropriate before proceeding. The first build after cleanup normally takes longer.
