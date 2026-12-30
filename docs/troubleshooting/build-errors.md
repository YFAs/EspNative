# Build errors

Build failures can originate in project structure, CMake configuration, component dependencies, compiler diagnostics, linker configuration, partition sizing, or the generated build cache.

## `idf.py` or ESP-IDF command cannot be found

Check that Setup Environment completed and that `espNative.idfPath` points to the ESP-IDF 6.1.1 root. The IDF script expected by the command manager is:

```text
<idfPath>\tools\idf.py
```

The Python executable used to launch it comes from the configured ESP-IDF virtual environment. A wrong `pythonEnvPath` can therefore make an otherwise valid IDF checkout unusable.

## CMake cannot find `project.cmake`

Check that the root `CMakeLists.txt` uses the ESP-IDF CMake entry point and that the IDF environment was set up successfully:

```cmake
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(my_project)
```

The `IDF_PATH` value must resolve to the root of the ESP-IDF checkout. Do not hardcode a path to a different machine's IDF installation into a reusable project file.

## A source file is not compiled

Check that it is registered in the relevant component's `idf_component_register` call. For example:

```cmake
idf_component_register(
    SRCS "main.c" "sensor_driver.c"
    INCLUDE_DIRS "." "include"
    REQUIRES driver
)
```

The component dependencies must match the APIs used by the component. Do not add every ESP-IDF component indiscriminately; add the actual required dependencies.

## Header file not found

Verify:

- The header exists at the path shown in the project tree.
- The component declares the relevant include directory.
- The dependent component is declared with `REQUIRES` or `PRIV_REQUIRES` as appropriate.
- The header belongs to the selected ESP-IDF version or an installed component.

A successful editor autocomplete is not proof that the CMake component dependency graph is correct.

## Compiler error

Read the first error in the compilation output. Fix the original type, declaration, API, include, or configuration error before interpreting later diagnostics. Cascading errors can be misleading.

If an AI assistant generated the code, provide it the exact compiler output and require it to correct the actual ESP-IDF 6.1.1 API usage rather than replacing the framework or inventing missing interfaces.

## Linker error or undefined reference

Check that the source file is registered in CMake and that its component declares dependencies. Confirm that the function has a compiled definition and that C/C++ linkage is correct when mixing languages. Verify any custom linker script or memory section configuration before changing it.

Do not resolve an undefined reference by copying arbitrary library files into the build folder.

## Partition size failure

ESP-IDF checks the resulting application size against the app partition. A message reporting that an image is larger than the smallest app partition is a firmware/partition-table sizing issue, not a Ninja scheduling problem.

Review:

- Partition table CSV and partition offsets/sizes.
- Selected flash capacity.
- Application image size.
- Bootloader and partition-table offsets.
- Whether the correct target configuration was used.

Do not increase flash size in `sdkconfig` unless the physical module actually has that capacity. A configuration value cannot add physical flash memory.

## Direct Ninja fails

If the log shows direct Ninja execution, inspect the first failing Ninja action. Check that `build.ninja` and `CMakeCache.txt` belong to the currently selected target and ESP-IDF installation.

If cache metadata is missing or incompatible, the extension's build flow may use the `idf.py build` fallback. If the build tree remains inconsistent, consider Clean Build after preserving any needed logs.

## Build succeeds but the board fails at boot

A successful link and BIN generation do not verify runtime hardware. Use Monitor to inspect ROM and bootloader output. Common runtime configuration issues include incorrect flash settings, partition table, PSRAM mode/pins/speed, GPIO assumptions, and peripheral wiring.

A message such as “PSRAM chip is not connected, or wrong PSRAM line mode” indicates a runtime external-memory initialization problem. Do not treat it as a Ninja or CMake error; verify the exact module and ESP-IDF PSRAM configuration.

## Clean-build caution

Use **ESP Native: Clean Build** only after preserving relevant logs and confirming that a clean rebuild is appropriate. It invokes `idf.py fullclean`; the first subsequent build will reconfigure and recompile generated outputs.
