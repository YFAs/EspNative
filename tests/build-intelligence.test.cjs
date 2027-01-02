const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const {
    analyzeBuildFailure,
    countBuildMessages
} = require("../out/build/BuildFailureAnalyzer.js");
const { AdaptiveBuildScheduler } = require("../out/build/AdaptiveBuildScheduler.js");
const { BuildCacheAnalyzer } = require("../out/build/BuildCacheAnalyzer.js");

test("classifies memory pressure before generic compiler failures", () => {
    const result = analyzeBuildFailure(
        "cc1.exe: fatal error: Killed signal terminated program cc1\nninja: build stopped"
    );
    assert.equal(result.category, "memory");
    assert.ok(result.suggestions.length > 0);
    assert.ok(result.evidence.length > 0);
});

test("classifies missing ESP-IDF components", () => {
    const result = analyzeBuildFailure(
        "CMake Error at CMakeLists.txt: Component xyz was not found"
    );
    assert.equal(result.category, "missing-dependency");
});

test("classifies unresolved linker symbols", () => {
    const result = analyzeBuildFailure(
        "main.c:(.text+0x20): undefined reference to 'sensor_init'"
    );
    assert.equal(result.category, "linker");
});

test("returns a safe unknown diagnosis for unrecognized output", () => {
    const result = analyzeBuildFailure("ninja: build stopped: subcommand failed");
    assert.equal(result.category, "unknown");
    assert.ok(result.suggestions.length > 0);
});

test("counts compiler warnings and errors", () => {
    const result = countBuildMessages(
        "warning: deprecated API\nerror: unknown identifier\nCMake Warning at CMakeLists.txt"
    );
    assert.equal(result.warnings, 2);
    assert.equal(result.errors, 1);
});

test("scheduler returns a bounded positive job count", () => {
    const scheduler = new AdaptiveBuildScheduler();
    const result = scheduler.calculate();
    assert.ok(Number.isInteger(result.jobs));
    assert.ok(result.jobs >= 1);
    assert.ok(result.jobs <= Math.min(64, os.cpus().length));
});

test("adaptive profile never increases jobs after memory pressure", () => {
    const scheduler = new AdaptiveBuildScheduler();
    const baseline = scheduler.calculate();
    const adapted = scheduler.calculate({
        sampleCount: 4,
        averageCpuPercent: 95,
        minimumAvailableMemoryRatio: 0.08,
        memoryFailureCount: 1
    });
    assert.ok(adapted.jobs <= baseline.jobs);
});

test("build cache analyzer counts files and recognizes Ninja metadata", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "esp-native-build-cache-"));
    try {
        await fs.writeFile(path.join(directory, "CMakeCache.txt"), "CMAKE_GENERATOR:INTERNAL=Ninja");
        await fs.writeFile(path.join(directory, "build.ninja"), "ninja_required_version = 1.10");
        await fs.mkdir(path.join(directory, "CMakeFiles"));
        await fs.writeFile(path.join(directory, "CMakeFiles", "sample.obj"), Buffer.alloc(1_100_000));
        const report = await new BuildCacheAnalyzer().analyze(directory);
        assert.equal(report.fileCount, 3);
        assert.ok(report.totalBytes > 1_000_000);
        assert.equal(report.hasCMakeCache, true);
        assert.equal(report.hasNinjaGraph, true);
        assert.equal(report.largestFiles[0].path, path.join("CMakeFiles", "sample.obj"));
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test("adaptive profile increases no more than one job and respects CPU bounds", () => {
    const scheduler = new AdaptiveBuildScheduler();
    const baseline = scheduler.calculate();
    const adapted = scheduler.calculate({
        sampleCount: 5,
        averageCpuPercent: 20,
        minimumAvailableMemoryRatio: 0.50,
        memoryFailureCount: 0
    });
    assert.ok(adapted.jobs <= baseline.jobs + 1);
    assert.ok(adapted.jobs <= Math.min(64, os.cpus().length));
    assert.ok(adapted.jobs >= 1);
});
