import * as os from "node:os";
import * as vscode from "vscode";
import type {
    BuildAdaptiveProfile,
    BuildResult,
    BuildResourceMetrics
} from "./BuildTypes";

const HISTORY_KEY = "espNative.buildIntelligence.history.v1";
const MAX_HISTORY = 50;

interface CpuTimes {
    readonly total: number;
    readonly idle: number;
}

function readCpuTimes(): CpuTimes {
    const cpus = os.cpus();
    let total = 0;
    let idle = 0;
    for (const cpu of cpus) {
        for (const value of Object.values(cpu.times)) total += value;
        idle += cpu.times.idle;
    }
    return { total, idle };
}

function validBuildResult(value: unknown): value is BuildResult {
    if (typeof value !== "object" || value === null) return false;
    const item = value as Partial<BuildResult>;
    return typeof item.startedAt === "string" &&
        typeof item.finishedAt === "string" &&
        typeof item.durationMs === "number" &&
        (item.status === "succeeded" || item.status === "failed" || item.status === "cancelled");
}

function formatDuration(ms: number): string {
    if (ms < 1000) return Math.round(ms) + " ms";
    if (ms < 60_000) return (ms / 1000).toFixed(2) + " s";
    return Math.floor(ms / 60_000) + "m " + Math.round((ms % 60_000) / 1000) + "s";
}

function median(values: number[]): number | undefined {
    if (values.length === 0) return undefined;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? (sorted[middle - 1] + sorted[middle]) / 2
        : sorted[middle];
}

export class BuildIntelligence {
    public constructor(private readonly workspaceState: vscode.Memento) {}

    public startResourceSampling(intervalMs = 1000): () => BuildResourceMetrics {
        let previousCpu = readCpuTimes();
        let sampleCount = 0;
        let cpuSampleCount = 0;
        let cpuTotal = 0;
        let peakCpuPercent = 0;
        let minimumAvailableMemoryBytes = Number.POSITIVE_INFINITY;
        let totalMemoryBytes = os.totalmem();
        let peakExtensionHostRssBytes = process.memoryUsage().rss;

        const sample = (): void => {
            const currentCpu = readCpuTimes();
            const totalDelta = currentCpu.total - previousCpu.total;
            const idleDelta = currentCpu.idle - previousCpu.idle;
            if (totalDelta > 0 && idleDelta >= 0 && idleDelta <= totalDelta) {
                const percent = Math.max(0, Math.min(100, ((totalDelta - idleDelta) / totalDelta) * 100));
                cpuTotal += percent;
                cpuSampleCount++;
                peakCpuPercent = Math.max(peakCpuPercent, percent);
            }
            previousCpu = currentCpu;

            totalMemoryBytes = os.totalmem();
            minimumAvailableMemoryBytes = Math.min(minimumAvailableMemoryBytes, os.freemem());
            peakExtensionHostRssBytes = Math.max(peakExtensionHostRssBytes, process.memoryUsage().rss);
            sampleCount++;
        };

        sample();
        const timer = setInterval(sample, Math.max(250, intervalMs));
        return () => {
            clearInterval(timer);
            sample();
            return {
                sampleCount,
                cpuSampleCount,
                averageCpuPercent: cpuSampleCount > 0 ? Number((cpuTotal / cpuSampleCount).toFixed(1)) : 0,
                peakCpuPercent: Number(peakCpuPercent.toFixed(1)),
                minimumAvailableMemoryBytes: Number.isFinite(minimumAvailableMemoryBytes)
                    ? minimumAvailableMemoryBytes
                    : os.freemem(),
                totalMemoryBytes,
                peakExtensionHostRssBytes
            };
        };
    }

    public async record(result: BuildResult): Promise<void> {
        const history = this.readHistory();
        await this.workspaceState.update(HISTORY_KEY, [result, ...history].slice(0, MAX_HISTORY));
    }

    public async getHistory(limit = 20): Promise<BuildResult[]> {
        return this.readHistory().slice(0, Math.max(0, Math.min(MAX_HISTORY, limit)));
    }

    public async clearHistory(): Promise<void> {
        await this.workspaceState.update(HISTORY_KEY, []);
    }

    public async getAdaptiveProfile(
        framework: "espidf" | "esphal",
        target: string
    ): Promise<BuildAdaptiveProfile | undefined> {
        const matching = this.readHistory().filter(item =>
            item.execution?.framework === framework &&
            item.execution.target === target &&
            item.status !== "cancelled"
        ).slice(0, 8);
        const measured = matching.filter(item =>
            item.resourceMetrics && item.resourceMetrics.cpuSampleCount > 0
        );
        if (measured.length === 0) return undefined;

        const ratios = measured.map(item =>
            item.resourceMetrics!.minimumAvailableMemoryBytes /
            Math.max(1, item.resourceMetrics!.totalMemoryBytes)
        );
        const cpuAverage = measured.reduce(
            (sum, item) => sum + item.resourceMetrics!.averageCpuPercent,
            0
        ) / measured.length;

        return {
            sampleCount: measured.length,
            averageCpuPercent: Number(cpuAverage.toFixed(1)),
            minimumAvailableMemoryRatio: Math.min(...ratios),
            memoryFailureCount: matching.filter(item =>
                item.status === "failed" && item.diagnostic?.category === "memory"
            ).length
        };
    }

    public async createReport(): Promise<string> {
        const history = await this.getHistory(MAX_HISTORY);
        if (history.length === 0) {
            return "No build history is available for this workspace yet. Run a build, then analyze it again.";
        }

        const successful = history.filter(item => item.status === "succeeded");
        const failed = history.filter(item => item.status === "failed");
        const cancelled = history.filter(item => item.status === "cancelled");
        const successfulMedian = median(successful.map(item => item.durationMs));
        const cpuMeasurements = history
            .map(item => item.resourceMetrics)
            .filter((item): item is BuildResourceMetrics => !!item && item.cpuSampleCount > 0);
        const averageCpu = cpuMeasurements.length > 0
            ? cpuMeasurements.reduce((sum, item) => sum + item.averageCpuPercent, 0) / cpuMeasurements.length
            : undefined;
        const latestSuccessful = successful[0];
        const previousComparable = latestSuccessful
            ? successful.slice(1).find(item =>
                item.execution?.framework === latestSuccessful.execution?.framework &&
                item.execution?.target === latestSuccessful.execution?.target &&
                item.execution?.engine === latestSuccessful.execution?.engine
            )
            : undefined;

        const lines = [
            "ESP NATIVE BUILD INTELLIGENCE",
            "=============================",
            "Stored locally in VS Code workspace state; no build telemetry is uploaded.",
            "",
            "SUMMARY",
            "-------",
            "Recorded builds: " + history.length + " (maximum retained: " + MAX_HISTORY + ")",
            "Succeeded: " + successful.length + " | Failed: " + failed.length + " | Cancelled: " + cancelled.length,
            successfulMedian === undefined
                ? "Median successful duration: not available"
                : "Median successful duration: " + formatDuration(successfulMedian),
            averageCpu === undefined
                ? "Average sampled system CPU use: not available"
                : "Average sampled system CPU use: " + averageCpu.toFixed(1) + "%",
            previousComparable && latestSuccessful
                ? "Latest comparable successful build: " +
                    (latestSuccessful.durationMs <= previousComparable.durationMs ? "faster by " : "slower by ") +
                    formatDuration(Math.abs(previousComparable.durationMs - latestSuccessful.durationMs)) +
                    " versus the previous recorded build."
                : "Latest comparable build: not enough matching successful history.",
            "",
            "RECENT BUILDS",
            "-------------"
        ];

        for (const item of history.slice(0, 15)) {
            const date = item.finishedAt.replace("T", " ").replace(/\.\d{3}Z$/, "Z");
            const execution = item.execution;
            lines.push(
                date + " | " + item.status.toUpperCase() + " | " +
                (execution ? execution.framework + "/" + execution.target + "/" + execution.engine : "unknown build path") +
                " | " + formatDuration(item.durationMs) +
                (execution ? " | " + execution.jobs + " jobs (" + execution.mode + ")" : "") +
                (item.warningCount ? " | " + item.warningCount + " warnings" : "")
            );
            if (item.diagnostic) {
                lines.push("  Diagnosis: " + item.diagnostic.title + " — " + item.diagnostic.summary);
            }
        }

        if (failed.length > 0) {
            const latestFailure = failed[0];
            lines.push("", "LATEST FAILURE ANALYSIS", "------------------------");
            if (latestFailure.diagnostic) {
                lines.push(latestFailure.diagnostic.title, latestFailure.diagnostic.summary);
                for (const suggestion of latestFailure.diagnostic.suggestions) {
                    lines.push("  • " + suggestion);
                }
                for (const evidence of latestFailure.diagnostic.evidence) {
                    lines.push("  Evidence: " + evidence);
                }
            } else {
                lines.push(latestFailure.error ?? "No diagnostic details were captured.");
            }
        }

        lines.push(
            "",
            "RESOURCE METRIC NOTES",
            "---------------------",
            "CPU and free-memory values are system-wide samples during the build.",
            "Peak extension-host RSS is not the compiler/linker child-process memory usage.",
            "The scheduler treats these measurements as guidance, not guaranteed OS reservations."
        );

        return lines.join("\n");
    }

    private readHistory(): BuildResult[] {
        const value = this.workspaceState.get<unknown>(HISTORY_KEY, []);
        return Array.isArray(value)
            ? value.filter(validBuildResult).slice(0, MAX_HISTORY)
            : [];
    }
}
