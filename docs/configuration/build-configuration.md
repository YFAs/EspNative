# Build configuration and parallelism

ESP Native supports three parallel-build policies: **Automatic**, **Manual**, and **Turbo**. The selected policy controls the requested number of parallel jobs. ESP Native does not change the source code, compiler, linker, framework, or chip target.

The policy is used by the direct Ninja path for ESP-IDF and by Cargo release builds for ESP-HAL.

## Configure the policy

Run **ESP Native: Configure Build**.

- **Automatic** stores espNative.buildJobsMode = automatic.
- **Manual** asks for an integer from 1 through 64, stores it in espNative.buildJobs, and sets the mode to manual.
- **Turbo** stores espNative.buildJobsMode = turbo.

The selection is stored at workspace scope.

## Automatic mode

The current implementation estimates available parallelism using:
- 1.5 GiB memory heuristic per build job;
- system reserve equal to the greater of 12% of physical RAM or 3 GiB;
- logical CPU count as the CPU cap;
- a minimum fallback of one job.

It observes total and free memory, subtracts its estimated reserve, calculates a memory-derived limit, and applies the CPU limit.

## Manual mode

Manual mode uses espNative.buildJobs, validated as a whole number from 1 to 64.

Use Manual when you have measured a stable value for a known project or need a repeatable job count. A higher value is not automatically faster. It may increase memory pressure, paging, disk contention, or system unresponsiveness.

Switching away from Manual does not silently overwrite the stored manual value.

## Turbo mode

Turbo uses a more aggressive estimate:
- 1 GiB memory heuristic per build job;
- system reserve equal to the greater of 5% of physical RAM or 1 GiB;
- logical CPU count as the CPU cap;
- an overall job limit of 64 and a minimum fallback of one job.

Turbo is not a fixed 64-job mode. It is limited by the CPU and memory observations made by the scheduler.

## How the selected count is used

- ESP-IDF direct Ninja path: the requested count is passed as Ninja's -j value.
- ESP-HAL Rust path: the requested count is passed to cargo build --release --jobs.

When ESP-IDF uses the idf.py fallback, the direct Ninja job argument may not be applied in the same way as the direct path. Check the actual command and output for the active build path.

The selected count is a maximum concurrency request, not a count of jobs guaranteed to run simultaneously.

## Interpreting the output

The ESP-IDF build log includes:
- selected mode;
- logical processor count;
- available and total RAM observations;
- estimated memory reserve;
- memory-derived job limit;
- selected parallel jobs;
- the scheduler reason;
- selected executable/build path.

Rust build output records the Cargo command and requested jobs.

## Example observation

A previous ESP32-S3 development run on one host with 20 logical processors and about 31.71 GiB total RAM selected 20 jobs in Turbo mode. A no-change incremental build and a source-change incremental build completed successfully on that machine. Those timings are historical machine-specific observations, not benchmarks or performance promises.

## Windows cache and SSD storage

ESP Native stores build files on a normal persistent filesystem. Use SSD storage when available. Windows manages file caching automatically and can reclaim cached memory when applications need it.

ESP Native does not create a RAM disk, pin build files in memory, change the Windows standby list, or reserve physical RAM for Ninja/Cargo.

## Practical tuning

1. Start with Automatic.
2. Record framework, target, build type, requested jobs, duration, and memory observations.
3. Compare clean builds with clean builds and incremental builds with incremental builds.
4. Test Turbo and one or more Manual values only on a representative project.
5. Watch for paging, memory pressure, disk saturation, and system responsiveness.
6. Keep the most stable repeatable policy rather than choosing based on one unusually short run.

## Scheduler limitations

The scheduler does not model each source file's compile complexity, dependency graph critical path, disk throughput, thermal throttling, or future background load. It does not reserve RAM at the operating-system level; its calculation is a snapshot and heuristic.
