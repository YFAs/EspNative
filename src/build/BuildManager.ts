import * as vscode from "vscode";
import { performance } from "node:perf_hooks";
import { analyzeBuildFailure, countBuildMessages } from "./BuildFailureAnalyzer";
import { BuildIntelligence } from "./BuildIntelligence";
import type {
    BuildExecutionMetadata,
    BuildResourceMetrics,
    BuildResult,
    BuildStatus
} from "./BuildTypes";

type BuildOutputHandler = (stream: "stdout" | "stderr", data: string) => void;
type BuildMetadataHandler = (metadata: BuildExecutionMetadata) => void;
type BuildExecutor = (
    token?: vscode.CancellationToken,
    onOutput?: BuildOutputHandler,
    onMetadata?: BuildMetadataHandler
) => Promise<void>;

export class BuildManager {
    private readonly execute: BuildExecutor;
    private readonly output: vscode.OutputChannel;
    private readonly intelligence: BuildIntelligence;

    private status: BuildStatus = "idle";
    private active = false;
    private lastResult?: BuildResult;

    public constructor(
        execute: BuildExecutor,
        output: vscode.OutputChannel,
        intelligence: BuildIntelligence
    ) {
        this.execute = execute;
        this.output = output;
        this.intelligence = intelligence;
    }

    public getStatus(): BuildStatus {
        return this.status;
    }

    public getLastResult(): BuildResult | undefined {
        return this.lastResult;
    }

    public async build(
        token?: vscode.CancellationToken
    ): Promise<BuildResult> {
        if (this.active) {
            throw new Error("A build operation is already running.");
        }
        if (token?.isCancellationRequested) {
            throw new Error("Build cancelled before launch.");
        }

        this.active = true;
        this.status = "building";
        const startTime = performance.now();
        const startedAt = new Date().toISOString();
        const stopSampling = this.intelligence.startResourceSampling();
        let resourceMetrics!: BuildResourceMetrics;
        let execution: BuildExecutionMetadata | undefined;
        let failure: unknown;
        let status: BuildResult["status"] = "succeeded";
        let capturedOutput = "";

        const captureOutput: BuildOutputHandler = (_stream, data) => {
            capturedOutput = (capturedOutput + data).slice(-500_000);
        };
        const captureMetadata: BuildMetadataHandler = metadata => {
            execution = metadata;
        };

        this.output.appendLine("\n[BUILD] Build started.");
        try {
            await this.execute(token, captureOutput, captureMetadata);
        } catch (error) {
            failure = error;
            status = token?.isCancellationRequested ? "cancelled" : "failed";
        } finally {
            resourceMetrics = stopSampling();
            this.active = false;
        }

        const finishedAt = new Date().toISOString();
        const durationMs = Math.round(performance.now() - startTime);
        const errorMessage = failure === undefined
            ? undefined
            : failure instanceof Error ? failure.message : String(failure);
        const diagnosticText = [errorMessage ?? "", capturedOutput].join("\n");
        const counts = countBuildMessages(capturedOutput);
        const diagnostic = status === "failed"
            ? analyzeBuildFailure(diagnosticText)
            : undefined;

        const result: BuildResult = {
            status,
            startedAt,
            finishedAt,
            durationMs,
            ...(errorMessage ? { error: errorMessage } : {}),
            ...(execution ? { execution } : {}),
            resourceMetrics,
            warningCount: counts.warnings,
            errorCount: Math.max(counts.errors, status === "failed" ? 1 : 0),
            ...(diagnostic ? { diagnostic } : {})
        };

        this.lastResult = result;
        this.status = result.status;
        this.output.appendLine(
            "[BUILD] " + result.status.toUpperCase() +
            " after " + this.formatDuration(result.durationMs) + "."
        );

        if (result.error) this.output.appendLine("[BUILD] " + result.error);
        this.logResourceMetrics(resourceMetrics, counts.warnings, counts.errors);
        if (diagnostic) {
            this.output.appendLine("[BUILD INTELLIGENCE] " + diagnostic.title + ": " + diagnostic.summary);
            for (const suggestion of diagnostic.suggestions) {
                this.output.appendLine("[BUILD INTELLIGENCE] Recommendation: " + suggestion);
            }
            for (const evidence of diagnostic.evidence) {
                this.output.appendLine("[BUILD INTELLIGENCE] Evidence: " + evidence);
            }
        }

        await this.intelligence.record(result).catch(error => {
            this.output.appendLine(
                "[BUILD INTELLIGENCE] Could not save local build history: " +
                (error instanceof Error ? error.message : String(error))
            );
        });

        if (failure !== undefined) throw failure;
        return result;
    }

    private logResourceMetrics(
        metrics: BuildResourceMetrics,
        warnings: number,
        errors: number
    ): void {
        this.output.appendLine(
            "[BUILD INTELLIGENCE] Sampled system CPU: " +
            (metrics.cpuSampleCount > 0 ? metrics.averageCpuPercent + "% average / " + metrics.peakCpuPercent + "% peak" : "not available (build completed before a CPU interval was sampled)")
        );
        this.output.appendLine(
            "[BUILD INTELLIGENCE] Minimum free RAM: " +
            (metrics.minimumAvailableMemoryBytes / 1024 ** 3).toFixed(2) + " / " +
            (metrics.totalMemoryBytes / 1024 ** 3).toFixed(2) + " GiB"
        );
        this.output.appendLine(
            "[BUILD INTELLIGENCE] Peak extension-host RSS: " +
            (metrics.peakExtensionHostRssBytes / 1024 ** 2).toFixed(1) + " MiB (compiler child processes are not included)"
        );
        this.output.appendLine(
            "[BUILD INTELLIGENCE] Captured diagnostics: " + warnings + " warnings, " + errors + " errors."
        );
    }

    private formatDuration(durationMs: number): string {
        if (durationMs < 1000) return durationMs + " ms";
        return (durationMs / 1000).toFixed(2) + " s";
    }
}
