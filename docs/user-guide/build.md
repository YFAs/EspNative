# Build

The Build command compiles the currently opened ESP-IDF workspace for the selected target. ESP Native delegates project configuration and compilation to ESP-IDF, CMake, and Ninja; it does not implement a separate C compiler or linker.

## Before building

Confirm all of the following:

- The VS Code workspace is the ESP-IDF project root.
- The ESP-IDF environment has been prepared successfully.
- The selected target matches the physical chip.
- The project has a valid root `CMakeLists.txt` and component registration.
- Required external components and configuration files are available.
- The build directory is writable and has sufficient disk space.

## Start a build

Run **ESP Native: Build**. The command checks that the environment is ready, reads the selected target and workspace root, resolves the configured build directory, and starts the build operation.

The normal build directory default is:

```text
<workspace>\.esp-native\build
```

The build location is resolved inside the workspace boundary by the path validator. The extension creates the directory when needed.

## Build execution paths

The current build implementation uses the generated CMake/Ninja build when the build directory contains a compatible `CMakeCache.txt` and `build.ninja`. In that case, ESP Native can launch the Ninja executable directly and pass the calculated or configured job count.

When a valid Ninja build cannot be located or used, the build flow can fall back to the ESP-IDF `idf.py build` path. This keeps ESP-IDF as the project build authority while allowing the extension to select a direct Ninja path for an already generated build tree.

The exact executable path and arguments are written to the **ESP Native** Output channel.

## Build output

A successful ESP-IDF build commonly produces artifacts such as:

- An ELF executable containing linked firmware and debug symbols.
- A BIN image suitable for flashing.
- Bootloader and partition-table outputs.
- CMake/Ninja metadata and object/library files.

The exact files depend on the project configuration and ESP-IDF target. Do not manually edit generated artifacts.

ESP-IDF checks application and bootloader sizes against the configured partition layout. A successful compile can still report a size warning or fail when an image does not fit its partition.

## Cancellation and status

The build is wrapped in a VS Code progress operation and supports cancellation through its cancellation token. The build manager records the start time, finish time, duration, and final status (`succeeded`, `failed`, or `cancelled`). A second build is rejected while another build operation is already active.

Cancellation is not the same as a compiler failure. When cancellation is requested, the child process is terminated according to the process runner's platform-specific termination behavior.

## Reading the output

The build log includes a resource-allocation section with:

- Selected mode.
- Logical processor count.
- RAM observation and total memory.
- Reserved memory estimate.
- Calculated memory job limit.
- Selected parallel job count.
- The reason reported by the scheduler for Automatic or Turbo.

It also records whether direct Ninja execution is used and displays Ninja or ESP-IDF output. The selected parallel count is a scheduling decision, not a promise that every job runs at the same time or that performance scales linearly.

## Incremental build versus clean build

An incremental build reuses existing CMake/Ninja metadata and previously generated outputs when they remain valid. If source files have not changed, the build may only perform a few checks and finish quickly.

A clean build removes generated build output and forces more configuration and compilation work. Do not compare an unchanged incremental build to a clean build as if they were equivalent benchmarks.

## Build failure workflow

1. Find the first meaningful compiler, CMake, component-manager, or linker error.
2. Read the lines immediately before it; the final Ninja nonzero exit is often only a summary.
3. Confirm the selected target.
4. Confirm that dependencies are declared in the appropriate component `CMakeLists.txt`.
5. Confirm that the source file is registered in `idf_component_register`.
6. Confirm that the build directory does not contain artifacts from another target or an incompatible ESP-IDF revision.
7. Only then consider Clean Build.

See [Build errors](../troubleshooting/build-errors.md).
