import * as vscode from "vscode";
import * as path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { access } from "node:fs/promises";
import { SecurityValidator } from "../core/SecurityValidator";
import type { SerialMonitorOptions, MonitorState } from "./SerialTypes";

export class MonitorTerminal implements vscode.Pseudoterminal, vscode.Disposable {
    private readonly writeEmitter = new vscode.EventEmitter<string>();
    private readonly closeEmitter = new vscode.EventEmitter<number | void>();
    public readonly onDidWrite = this.writeEmitter.event;
    public readonly onDidClose = this.closeEmitter.event;

    private child?: ChildProcess;
    private state: MonitorState = "idle";
    private closed = false;
    private finished = false;
    private exitCode = 0;
    private cancellationSubscription?: vscode.Disposable;
    private readonly queue: string[] = [];
    private scheduled = false;

    public constructor(
        private readonly options: SerialMonitorOptions,
        token?: vscode.CancellationToken
    ) {
        this.cancellationSubscription = token?.onCancellationRequested(() => {
            void this.stop();
        });
    }

    public getState(): MonitorState { return this.state; }

    public open(_dimensions: vscode.TerminalDimensions | undefined): void {
        void this.start();
    }

    public handleInput(data: string): void {
        if (this.state === "running" && this.child?.stdin &&
            !this.child.stdin.destroyed) {
            this.child.stdin.write(data);
        }
    }

    private enqueue(data: string): void {
        if (this.closed) return;
        this.queue.push(data);
        if (this.scheduled) return;
        this.scheduled = true;
        queueMicrotask(() => {
            this.scheduled = false;
            if (this.closed) {
                this.queue.length = 0;
                return;
            }
            const output = this.queue.splice(0).join("");
            if (output) this.writeEmitter.fire(output);
        });
    }

    private async start(): Promise<void> {
        if (this.state !== "idle" || this.closed) return;
        this.state = "starting";
        try {
            if (!SecurityValidator.isValidSerialPort(this.options.port)) {
                throw new Error("Invalid serial port.");
            }
            if (!Number.isInteger(this.options.baudRate) ||
                this.options.baudRate < 1200 ||
                this.options.baudRate > 3_000_000) {
                throw new Error("Invalid baud rate.");
            }

            const python = process.platform === "win32"
                ? path.join(this.options.pythonEnvPath, "Scripts", "python.exe")
                : path.join(this.options.pythonEnvPath, "bin", "python");
            const idfPy = path.join(this.options.idfPath, "tools", "idf.py");
            await Promise.all([access(python), access(idfPy)]);
            if (this.closed) return;

                this.child = spawn(python, [
                    idfPy,
                    "-B", this.options.buildDirectory,
                    "-p", this.options.port,
                    "-b", String(this.options.baudRate),
                    "monitor"
                ], {
                cwd: this.options.projectDirectory,
                env: {
                    ...this.options.environment,
                    IDF_PATH: this.options.idfPath,
                    IDF_TOOLS_PATH: this.options.toolsPath,
                    IDF_PYTHON_ENV_PATH: this.options.pythonEnvPath,
                    PYTHONUNBUFFERED: "1"
                },
                shell: false,
                windowsHide: true,
                stdio: ["pipe", "pipe", "pipe"]
            });

            this.child.stdout?.setEncoding("utf8");
            this.child.stderr?.setEncoding("utf8");
            this.child.stdout?.on("data", (data: string) => this.enqueue(data));
            this.child.stderr?.on("data", (data: string) => this.enqueue(data));
            this.child.once("error", error => {
                this.state = "failed";
                this.exitCode = 1;
                this.enqueue(`\r\n[ESP NATIVE] ${error.message}\r\n`);
                this.finish();
            });
            this.child.once("exit", (code, signal) => {
                this.exitCode = code ?? (signal ? 1 : 0);
                if (this.state !== "stopping") {
                    this.state = code === 0 ? "stopped" : "failed";
                }
                this.finish();
            });
            this.state = "running";
            this.enqueue(`\r\n[ESP NATIVE] Monitor: ${this.options.port} @ ${this.options.baudRate}\r\n`);
        } catch (error) {
            this.state = "failed";
            this.exitCode = 1;
            this.enqueue(`\r\n[ESP NATIVE ERROR] ${error instanceof Error ? error.message : String(error)}\r\n`);
            this.finish();
        }
    }

    public async stop(): Promise<void> {
        if (this.finished) return;
        this.state = "stopping";
        const child = this.child;
        if (!child || child.exitCode !== null) {
            this.finish();
            return;
        }

        if (process.platform === "win32" && child.pid) {
            const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
            const killer = spawn(
                path.join(systemRoot, "System32", "taskkill.exe"),
                ["/PID", String(child.pid), "/T", "/F"],
                { shell: false, windowsHide: true, stdio: "ignore" }
            );
            await new Promise<void>(resolve => {
                killer.once("error", () => resolve());
                killer.once("close", () => resolve());
            });
        } else {
            child.kill("SIGTERM");
        }

        if (!this.finished) {
            await new Promise<void>(resolve => {
                const timer = setTimeout(resolve, 4000);
                child.once("exit", () => {
                    clearTimeout(timer);
                    resolve();
                });
            });
        }
        if (!this.finished) child.kill();
    }

    private finish(): void {
        if (this.finished) return;
        this.finished = true;
        this.closed = true;
        this.cancellationSubscription?.dispose();
        this.child?.stdin?.destroy();
        this.state = this.state === "failed" ? "failed" : "stopped";
        this.closeEmitter.fire(this.exitCode);
    }

    public close(): void {
        void this.stop();
    }

    public dispose(): void {
        void this.stop().finally(() => {
            this.writeEmitter.dispose();
            this.closeEmitter.dispose();
        });
    }
}