import { spawn } from "node:child_process";
import * as vscode from "vscode";

export interface ProcessRunOptions {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly cancellationToken?: vscode.CancellationToken;
    readonly maxOutputCharacters?: number;
    readonly onOutput?: (stream: "stdout" | "stderr", data: string) => void;
}

export interface ProcessResult {
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
}

export class ProcessRunner {
    public run(options: ProcessRunOptions): Promise<ProcessResult> {
        return new Promise((resolve, reject) => {
            if (options.cancellationToken?.isCancellationRequested) {
                reject(new Error("Process cancelled before launch."));
                return;
            }

            const child = spawn(options.command, [...options.args], {
                cwd: options.cwd,
                env: { ...options.env },
                shell: false,
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"]
            });

            const limit = options.maxOutputCharacters ?? 2_000_000;
            let stdout = "";
            let stderr = "";
            let settled = false;
            let cancellation: vscode.Disposable | undefined;

            const append = (current: string, data: string): string => {
                const next = current + data;
                return next.length > limit ? next.slice(-limit) : next;
            };

            const terminate = (): void => {
                if (child.pid && process.platform === "win32") {
                    const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
                    const killer = spawn(
                        `${systemRoot}\\System32\\taskkill.exe`,
                        ["/PID", String(child.pid), "/T", "/F"],
                        { shell: false, windowsHide: true, stdio: "ignore" }
                    );
                    killer.on("error", () => child.kill());
                } else {
                    child.kill("SIGTERM");
                }
            };

            cancellation = options.cancellationToken?.onCancellationRequested(() => {
                terminate();
            });

            child.stdout.setEncoding("utf8");
            child.stderr.setEncoding("utf8");

            child.stdout.on("data", (chunk: string) => {
                stdout = append(stdout, chunk);
                options.onOutput?.("stdout", chunk);
            });
            child.stderr.on("data", (chunk: string) => {
                stderr = append(stderr, chunk);
                options.onOutput?.("stderr", chunk);
            });

            child.once("error", error => {
                if (!settled) {
                    settled = true;
                    cancellation?.dispose();
                    reject(error);
                }
            });

            child.once("close", code => {
                if (settled) return;
                settled = true;
                cancellation?.dispose();
                if (options.cancellationToken?.isCancellationRequested) {
                    reject(new Error("Process cancelled."));
                    return;
                }
                resolve({ exitCode: code ?? 1, stdout, stderr });
            });
        });
    }
}