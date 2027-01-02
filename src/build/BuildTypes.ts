export type BuildStatus =
    | "idle"
    | "building"
    | "succeeded"
    | "failed"
    | "cancelled";

export type BuildFramework = "espidf" | "esphal";
export type BuildEngine = "ninja" | "idf.py" | "cargo";
export type BuildMode = "automatic" | "manual" | "turbo";

export interface BuildExecutionMetadata {
    readonly framework: BuildFramework;
    readonly target: string;
    readonly engine: BuildEngine;
    readonly mode: BuildMode;
    readonly jobs: number;
}

export interface BuildResourceMetrics {
    readonly sampleCount: number;
    readonly cpuSampleCount: number;
    readonly averageCpuPercent: number;
    readonly peakCpuPercent: number;
    readonly minimumAvailableMemoryBytes: number;
    readonly totalMemoryBytes: number;
    readonly peakExtensionHostRssBytes: number;
}

export interface BuildAdaptiveProfile {
    readonly sampleCount: number;
    readonly averageCpuPercent: number;
    readonly minimumAvailableMemoryRatio: number;
    readonly memoryFailureCount: number;
}

export interface BuildFailureDiagnostic {
    readonly category:
        | "memory"
        | "missing-dependency"
        | "configuration"
        | "linker"
        | "network"
        | "toolchain"
        | "compiler"
        | "unknown";
    readonly title: string;
    readonly summary: string;
    readonly suggestions: readonly string[];
    readonly evidence: readonly string[];
}

export interface BuildResult {
    readonly status: Exclude<BuildStatus, "idle" | "building">;
    readonly startedAt: string;
    readonly finishedAt: string;
    readonly durationMs: number;
    readonly error?: string;
    readonly execution?: BuildExecutionMetadata;
    readonly resourceMetrics?: BuildResourceMetrics;
    readonly warningCount?: number;
    readonly errorCount?: number;
    readonly diagnostic?: BuildFailureDiagnostic;
}
