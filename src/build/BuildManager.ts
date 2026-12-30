
import * as vscode from "vscode";
import { performance } from "node:perf_hooks";
import type { BuildResult, BuildStatus } from "./BuildTypes";

type BuildExecutor = (
    token?: vscode.CancellationToken
) => Promise<void>;

export class BuildManager {
    private readonly execute: BuildExecutor;
    private readonly output: vscode.OutputChannel;

    private status: BuildStatus = "idle";
    private active = false;
    private lastResult?: BuildResult;

    public constructor(
        execute: BuildExecutor,
        output: vscode.OutputChannel
    ) {
        this.execute = execute;
        this.output = output;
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

        this.output.appendLine("\n[BUILD] Build started.");

        try {
            await this.execute(token);

            const result: BuildResult = {
                status: "succeeded",
                startedAt,
                finishedAt: new Date().toISOString(),
                durationMs: Math.round(performance.now() - startTime)
            };

            this.lastResult = result;
            this.status = "succeeded";

            this.output.appendLine(
                `[BUILD] Completed successfully in ${this.formatDuration(result.durationMs)}.`
            );

            return result;
        } catch (error) {
            const message = error instanceof Error
                ? error.message
                : String(error);

            const cancelled = token?.isCancellationRequested === true;

            const result: BuildResult = {
                status: cancelled ? "cancelled" : "failed",
                startedAt,
                finishedAt: new Date().toISOString(),
                durationMs: Math.round(performance.now() - startTime),
                error: message
            };

            this.lastResult = result;
            this.status = result.status;

            this.output.appendLine(
                `[BUILD] ${result.status.toUpperCase()} after ${this.formatDuration(result.durationMs)}.`
            );

            this.output.appendLine(`[BUILD] ${message}`);

            throw error;
        } finally {
            this.active = false;
        }
    }

    private formatDuration(durationMs: number): string {
        if (durationMs < 1000) {
            return `${durationMs} ms`;
        }

        return `${(durationMs / 1000).toFixed(2)} s`;
    }
}
