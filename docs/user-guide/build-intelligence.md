# Build Intelligence

ESP Native's Build Intelligence adds local performance history and diagnostics around the existing ESP-IDF and ESP-HAL build engines. It does not replace Ninja, idf.py, CMake, or Cargo.

## What is recorded

After each build, ESP Native stores a bounded record containing:
- success, failure, or cancellation status and elapsed duration;
- project framework, target, build engine, selected parallelism mode, and job count;
- warning and error counts from captured build output;
- sampled system CPU utilization and minimum free physical memory;
- peak RSS of the VS Code extension host;
- a best-effort failure category and supporting output lines when a build fails.

The latest 50 records are stored in VS Code workspace state. The history is local to the workspace, is not written into the project source tree, and is not uploaded as telemetry.

## Analyze build performance

Run **ESP Native: Analyze Build Performance** from the Command Palette. The report contains:
- success/failure/cancelled totals;
- median successful build duration;
- average sampled system CPU use;
- the latest comparable successful build versus the previous successful build for the same framework, target, and engine;
- recent build records and the latest failure diagnosis.

A comparable duration is only a useful signal when the projects, source changes, build type, and machine load are sufficiently similar. The extension does not claim to benchmark clean and incremental builds as interchangeable.

## Automatic scheduling feedback

Automatic mode first calculates its existing CPU/RAM-based job estimate. Once at least three measured builds exist for the same framework and target, it can apply a small feedback adjustment using up to the last eight matching records:
- reduce the estimate after a memory-classified failure or repeated low free-memory headroom;
- increase by at most one job when average sampled CPU utilization is low and minimum free-memory headroom is high;
- otherwise retain the resource-based estimate.

Manual mode continues to use the explicitly selected job count. Turbo continues to use its aggressive CPU/RAM heuristic without history-based adjustment. The scheduler does not reserve RAM or guarantee the selected number of jobs will run simultaneously.

## Failure diagnosis

When a build fails, the captured output is checked for common patterns:
- memory pressure or compiler process termination;
- missing components, packages, headers, or files;
- CMake / ESP-IDF target configuration problems;
- unresolved or duplicate linker symbols;
- network and package-fetch failures;
- missing or unavailable tools;
- compiler diagnostics.

The report includes a small number of matching evidence lines and troubleshooting suggestions. Pattern matching is only a hint; always inspect the earliest relevant error in the ESP Native Output channel.

## Analyze build cache

Run **ESP Native: Analyze Build Cache** for a read-only inventory:
- number of generated files;
- total generated size;
- largest files above 1 MiB;
- file-extension distribution;
- presence of CMakeCache.txt and build.ninja in the analyzed directory.

For ESP-IDF, the configured espNative.buildDirectory is analyzed. For ESP-HAL, the conventional workspace target directory is analyzed. Custom Cargo target directories may require manual inspection.

The command does not delete, move, rewrite, or compact any build output. Use **ESP Native: Clean Build** only when an intentional clean operation is required.

## Measurement limitations

CPU and free-memory values are system-wide samples observed during the build. Peak extension-host RSS is not the memory usage of Ninja, CMake, GCC, rustc, or linker child processes. Very short builds may finish before a meaningful CPU interval is available. These measurements are advisory and should be compared across equivalent build types and similar system conditions.
