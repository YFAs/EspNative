# Build-system architecture

ESP Native orchestrates the ESP-IDF build rather than defining a separate firmware build model. ESP-IDF owns component discovery and configuration; CMake generates the build graph; Ninja executes the graph; the ESP compiler and linker produce firmware artifacts.

## Build directory resolution

The command manager reads the configured `espNative.buildDirectory`, whose default is `.esp-native/build`. It resolves the path relative to the active workspace root and passes it to ESP-IDF through the `-B` build-directory option.

The security validator rejects a resolved path that escapes the workspace root. The build-storage manager in the current architecture resolves a persistent filesystem destination; the accepted direction is normal SSD-backed storage rather than RAM disk.

## Build policy

The build scheduler provides Automatic and Turbo calculation paths. Manual mode bypasses the calculated job count and uses the validated `espNative.buildJobs` setting. The selected number is passed to Ninja as the `-j` value on the direct execution path.

The scheduler reports logical processors, total memory, an available-memory observation, a reserve, a memory job limit, a selected count, and a reason. These are snapshots and heuristics.

## Direct Ninja path

Before direct execution, the build manager checks for relevant generated metadata such as `CMakeCache.txt` and `build.ninja`. It reads the CMake cache to inspect build configuration and resolves the Ninja executable from the prepared tools environment. When the cache and build tree are suitable, the extension launches Ninja directly in the configured build directory.

A direct Ninja invocation in the log has this general form:

```text
<ninja.exe> -j <jobs> -C <build-directory> all
```

The exact executable path and arguments are emitted to the output channel.

## ESP-IDF fallback

If a compatible direct Ninja build cannot be used, the flow uses ESP-IDF's `idf.py build` operation. This fallback preserves ESP-IDF's configuration path rather than attempting to reconstruct a CMake graph itself.

## Build result

The build manager records status and timestamps and calculates elapsed time. Its states include idle, building, succeeded, failed, and cancelled. A second build is blocked while one is already active.

## Clean build

Clean Build delegates to `idf.py fullclean` after a modal confirmation. It is the supported path for removing generated build output; do not delete CMake/Ninja internals manually while a build is running.

## Performance interpretation

A no-change incremental build, a source-change incremental build, and a clean build are different workloads. Build logs should always be preserved with the selected job count and the type of build. Scheduler settings are not universal performance guarantees.
