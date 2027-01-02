# Build-system architecture

ESP Native routes builds to the framework selected by project metadata. ESP-IDF owns its component and CMake configuration; ESP-HAL uses Cargo and the Rust target/toolchain selected during project generation.

## Framework detection

The ESP-HAL backend is selected when .esp-native/project.json has schemaVersion 1 and framework esphal with a supported target. Projects without that ESP-HAL metadata follow the ESP-IDF build path.

## ESP-IDF build directory

The command manager reads espNative.buildDirectory, whose default is .esp-native/build, and resolves the path relative to the workspace root. The path validator rejects a resolved directory that escapes the workspace.

The ESP-IDF environment supplies the executable paths and variables used by IDF commands.

## ESP-IDF build paths

When a generated CMake/Ninja tree contains compatible metadata such as CMakeCache.txt and build.ninja, BuildManager can resolve Ninja from the prepared tool environment and launch it directly:

~~~text
ninja.exe -j <jobs> -C <build-directory> all
~~~

When the direct Ninja tree cannot be used, ESP Native falls back to idf.py build. ESP-IDF remains the authority for project configuration and generated build graph semantics.

## ESP-HAL Cargo path

For ESP-HAL projects, RustProjectManager runs:

~~~text
cargo build --release --jobs <jobs>
~~~

The child environment selects the target-specific Rust toolchain:
- ESP32-S3 uses RUSTUP_TOOLCHAIN=esp and the Xtensa compiler path.
- ESP32-C3 uses RUSTUP_TOOLCHAIN=stable and the RISC-V target triple.

Cargo metadata is queried to locate the root package and its binary target. The current backend requires exactly one binary target and verifies that the release ELF exists after the build.

Cargo owns the Rust build output directory. The ESP-IDF buildDirectory setting does not relocate Cargo's target directory.

## Parallel job scheduling

AdaptiveBuildScheduler provides Automatic and Turbo estimates. Manual mode uses the validated workspace setting. The resulting job count is passed to direct Ninja builds and Cargo release builds. Scheduler values are heuristics from a system snapshot, not OS-level reservations.

See [Build configuration](../configuration/build-configuration.md).

## Clean operations

The Clean Build command displays confirmation before cleanup:
- ESP-IDF invokes idf.py fullclean.
- ESP-HAL invokes cargo clean.

Do not manually delete build internals while a build is running.

## Performance interpretation

A no-change incremental build, a source-change incremental build, and a clean build are different workloads. Record framework, target, job count, build type, and elapsed time when comparing performance. Avoid comparing unlike runs.


## Build Intelligence

BuildManager records build outcomes through BuildIntelligence. The record includes the framework, target, selected build engine, parallel job mode/count, duration, sampled system resources, warning/error counts, and an optional failure classification.

The last 50 records are stored in the VS Code workspace-state memento. They are local workspace state, are not written into the project tree, and are not transmitted by ESP Native.

Resource sampling is deliberately bounded and lightweight:
- System-wide CPU use is estimated from deltas between operating-system CPU counters.
- Minimum free physical memory is sampled with Node.js `os.freemem()`.
- Peak resident memory of the VS Code extension host is recorded separately.
- Compiler and linker child-process RSS is not available through this sampler and is not represented as such.

Automatic scheduling can use at least three measured builds for the same framework and target. It may reduce the initial resource-based job count after memory pressure or a memory-classified failure, or increase it by one when recent measurements show low CPU use and substantial free-memory headroom. Manual and Turbo modes are not changed by this feedback policy. The scheduler remains a heuristic and does not reserve operating-system resources.

Build failure classification is based on captured output patterns. It is diagnostic guidance, not a proof of root cause. The original build output remains the source of truth.

Build Cache Analysis is read-only. It reports file count, aggregate size, the largest generated files, and file-extension distribution. It does not delete, rewrite, relocate, or compact build artifacts.
