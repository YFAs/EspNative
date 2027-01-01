# Build configuration and parallelism

ESP Native supports three parallel-build policies: **Automatic**, **Manual**, and **Turbo**. The selected policy determines the number of parallel jobs passed to the direct Ninja build path when that path is available. It does not change the C compiler, project source, target, or ESP-IDF version.

## Configure the policy

Run **ESP Native: Configure Build**.

- **Automatic** stores `espNative.buildJobsMode = automatic`.
- **Manual** asks for a whole number from 1 through 64, stores it in `espNative.buildJobs`, and sets the mode to `manual`.
- **Turbo** stores `espNative.buildJobsMode = turbo`.

The mode is stored at workspace scope in the recorded command implementation.

## Automatic

Automatic uses a conservative host-resource estimate. In the implementation delivered for the current development baseline, the initial policy is:

- Memory estimate per job: 1.5 GiB.
- System reserve: the greater of 12% of physical RAM or 3 GiB.
- CPU cap: the host's logical processor count, bounded by the scheduler's configured maximum.
- Minimum fallback: at least one job, even when the calculated free-memory limit is below one.

The scheduler observes CPU and memory values available through Node's operating-system information. It subtracts the reserve estimate from the observed free memory, calculates a memory-derived job limit, and applies the CPU limit.

The calculation is an estimate. A particular C/C++ compilation step can use more or less memory than the per-job heuristic.

## Manual

Manual uses the configured integer `espNative.buildJobs`, with a validated range of 1 to 64.

Manual mode is appropriate when:

- The user has measured a stable job count for a known project.
- The host is shared with other memory/CPU-intensive workloads.
- A CI or repeatable benchmark environment requires a fixed value.
- The user deliberately wants to experiment with a value outside the automatic scheduler's estimate.

A high value is not automatically faster. More concurrent C/C++ compilation can increase RAM pressure, disk contention, context switching, or system responsiveness problems.

The user's existing Manual setting of 64 is preserved when switching to other modes. Turbo computes its own job count; it does not rewrite the Manual value.

## Turbo

Turbo uses a more aggressive initial resource estimate than Automatic. The implementation proposed and tested for this baseline uses:

- Memory estimate per job: 1 GiB.
- System reserve: the greater of 5% of physical RAM or 1 GiB.
- CPU cap: up to the host's logical processor count, with an overall limit of 64.
- Minimum fallback: at least one job.

Turbo is not a fixed 64-job mode. It remains constrained by the scheduler's CPU and RAM calculations. On a host with 20 logical processors and sufficient memory, the selected count can be 20 rather than 64.

The reserve and per-job estimates are heuristics, not guarantees of safety or optimal speed. Projects with unusually memory-heavy compile units may need Manual mode with a lower job count.

## Interpreting the build log

The output includes the selected mode, logical processor count, available/total RAM observation, reserve, memory job limit, selected parallel jobs, and scheduler reason. For a direct Ninja build, look for a command similar to:

```text
ninja.exe -j 20 -C "<workspace>\\.esp-native\\build" all
```

The `-j` value is the requested maximum concurrent Ninja jobs. It does not indicate how many jobs were actually running simultaneously at every instant.

## Recorded test observation

One recorded ESP32-S3 project build on a host with 20 logical processors and 31.71 GB total RAM reported approximately 20.54 GB available, 1.59 GB reserved, a memory job limit of 20, and 20 selected jobs in Turbo mode.

- Unchanged incremental build: 4 Ninja actions; 407 ms.
- Source-change incremental build: 9 Ninja actions; 7.14 seconds.

These runs verify that the Turbo selection reached Ninja and the tested builds succeeded. They do not constitute a clean-build benchmark, do not prove that Turbo is faster than Manual 64, and must not be generalized to other computers.

## Windows file cache and SSD storage

ESP Native keeps generated build files on the normal configured filesystem, normally an SSD-backed NTFS volume. Windows automatically caches file data and can reclaim cache memory for applications. ESP Native does not create a RAM disk, pin selected files in RAM, set standby-list policies, or guarantee cache retention.

Do not add a RAM-disk driver or custom filesystem to the documented workflow. The build scheduler controls concurrency; Windows controls its own memory cache.

## Practical tuning method

1. Start with Automatic.
2. Record the exact project, target, build type (clean or incremental), job count, elapsed time, and memory observation.
3. Repeat a representative clean build under Turbo and one selected Manual value.
4. Compare like-for-like runs; do not compare a no-change incremental build with a clean build.
5. Watch for memory pressure, paging, disk activity, and system responsiveness.
6. Retain the policy that is stable and repeatable, not merely the one that wins a single short test.

## Scheduler limits

The scheduler does not model per-source compile complexity, Ninja dependency graph critical paths, SSD throughput, thermal throttling, or background load in detail. It does not reserve RAM at the operating-system level; it only makes a job-count estimate based on a snapshot. Another application can consume memory immediately after the snapshot.
