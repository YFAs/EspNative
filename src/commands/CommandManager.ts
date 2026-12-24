import * as path from "node:path";
import { access, mkdir, readFile } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import { SecurityValidator } from "../core/SecurityValidator";
import { EnvironmentManager } from "../environment/EnvironmentManager";
import { SerialManager } from "../serial/SerialManager";
import { StatusBarManager } from "../statusbar/StatusBarManager";
import { BuildManager } from "../build/BuildManager";
import { AdaptiveBuildScheduler } from "../build/AdaptiveBuildScheduler";


export class CommandManager implements vscode.Disposable {
    private readonly disposables: vscode.Disposable[] = [];
    private readonly runner: ProcessRunner;
    private readonly output: vscode.OutputChannel;
    private readonly environment: EnvironmentManager;
    private readonly serial: SerialManager;
    private readonly status: StatusBarManager;
    private readonly buildManager: BuildManager;
    private readonly buildScheduler = new AdaptiveBuildScheduler();

    public constructor(
        runner: ProcessRunner,
        output: vscode.OutputChannel,
        environment: EnvironmentManager,
        serial: SerialManager,
        status: StatusBarManager
    ) {
        this.runner = runner;
        this.output = output;
        this.environment = environment;
        this.serial = serial;
        this.status = status;
        this.buildManager = new BuildManager(
            (token?: vscode.CancellationToken) =>
                this.runBuild(token),
            this.output
        );
        this.register();
    }

    private register(): void {
        this.command("espNative.setupEnvironment", () => this.setupEnvironment());
        this.command("espNative.selectTarget", () => this.selectTarget());
        this.command("espNative.selectPort", () => this.selectPort());
        this.command("espNative.build", () => this.build());
        this.command("espNative.flash", () => this.flash());
        this.command("espNative.monitor", () => this.monitor());
        this.command("espNative.buildFlashMonitor", () => this.buildFlashMonitor());
        this.command("espNative.clean", () => this.clean());
        this.command("espNative.doctor", () => this.doctor());
    }

    private command(id: string, callback: () => Promise<void>): void {
        this.disposables.push(vscode.commands.registerCommand(id, async () => {
            try {
                await callback();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                this.output.appendLine(`[ERROR] ${message}`);
                void vscode.window.showErrorMessage(message);
            }
        }));
    }

    private config() {
        return vscode.workspace.getConfiguration("espNative");
    }

    private workspaceRoot(): string {
        const folder = vscode.workspace.workspaceFolders?.[0];
        if (!folder) throw new Error("Open an ESP-IDF project folder first.");
        return folder.uri.fsPath;
    }

    private getBuildDirectory(): string {
        const root = this.workspaceRoot();
        const configured = this.config().get<string>("buildDirectory", ".esp-native/build");
        return SecurityValidator.resolveInside(root, configured);
    }

    private async setupEnvironment(): Promise<void> {
        const config = this.config();
        const idfPath = config.get<string>("idfPath", "");
        const toolsPath = config.get<string>("toolsPath", "");
        const pythonEnvPath = config.get<string>(
            "pythonEnvPath",
            toolsPath ? path.join(toolsPath, "python_env", "idf6.1_py3.15") : ""
        );
        if (!idfPath || !toolsPath || !pythonEnvPath) {
            throw new Error(
                "Configure espNative.idfPath, espNative.toolsPath and espNative.pythonEnvPath in Settings."
            );
        }

        const tokenSource = new vscode.CancellationTokenSource();
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: "Setting up ESP-IDF 6.1.1 environment",
            cancellable: true
        }, async (_progress, token) => {
            const subscription = token.onCancellationRequested(() => tokenSource.cancel());
            try {
                const state = await this.environment.setup({
                    idfPath,
                    toolsPath,
                    pythonPath: config.get<string>("pythonPath", "") || undefined,
                    pythonEnvPath,
                    installTools: config.get<boolean>("installTools", true)
                }, tokenSource.token);
                this.status.setEnvironment(state.ready);
                this.output.appendLine("ESP-IDF environment setup completed.");
                void vscode.window.showInformationMessage("ESP-IDF environment is ready.");
            } finally {
                subscription.dispose();
                tokenSource.dispose();
            }
        });
    }

    private async selectTarget(): Promise<void> {
        const selected = await vscode.window.showQuickPick(
            [
                { label: "ESP32-S3", value: "esp32s3" },
                { label: "ESP32-C3", value: "esp32c3" }
            ],
            { title: "Select ESP target" }
        );
        if (!selected) return;
        const target = SecurityValidator.validateTarget(selected.value);
        await this.config().update("target", target, vscode.ConfigurationTarget.Workspace);
        this.status.setTarget(target);
        void vscode.window.showInformationMessage(`Target set to ${target}.`);
    }

    private async selectPort(): Promise<void> {
        const port = await this.serial.selectPort();
        if (!port) return;
        await this.config().update("port", port, vscode.ConfigurationTarget.Workspace);
        this.status.setPort(port);
        void vscode.window.showInformationMessage(`Serial port selected: ${port}`);
    }

    private getReadyEnvironment() {
        const state = this.environment.getState();
        if (!state?.ready || !state.idf || !state.paths || !state.variables) {
            throw new Error("ESP-IDF environment is not ready. Run Setup Environment first.");
        }
        return state;
    }



private async runBuild(
    token?: vscode.CancellationToken
): Promise<void> {
    const state = this.getReadyEnvironment();
    const root = this.workspaceRoot();

    const target = SecurityValidator.validateTarget(
        this.config().get<string>("target", "esp32s3")
    );

    const buildDir = this.getBuildDirectory();
    const plan = this.buildScheduler.calculate();

    this.output.appendLine("\n[BUILD] Adaptive resource allocation");
    this.output.appendLine(
        `CPU: ${plan.logicalProcessors} logical processors`
    );
    this.output.appendLine(
        `RAM: ${plan.availableMemoryGB} GB available / ${plan.totalMemoryGB} GB total`
    );
    this.output.appendLine(
        `RAM reserve: ${plan.reservedMemoryGB} GB`
    );
    this.output.appendLine(
        `Memory job limit: ${plan.memoryJobLimit}`
    );
    this.output.appendLine(
        `Selected parallel jobs: ${plan.jobs}`
    );

    const cachePath = path.join(buildDir, "CMakeCache.txt");
    const ninjaBuildPath = path.join(buildDir, "build.ninja");

    let ninjaPath: string | undefined;

    try {
        await Promise.all([
            access(cachePath),
            access(ninjaBuildPath)
        ]);

        const cache = await readFile(cachePath, "utf8");

        const getCacheValue = (key: string): string | undefined => {
            const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const match = cache.match(
                new RegExp(`^${escapedKey}:[^=]*=(.*)$`, "m")
            );

            return match?.[1]?.trim();
        };

        const generator = getCacheValue("CMAKE_GENERATOR");
        const cachedTarget = getCacheValue("IDF_TARGET");
        const makeProgram = getCacheValue("CMAKE_MAKE_PROGRAM");

        if (
            generator === "Ninja" &&
            cachedTarget === target &&
            makeProgram
        ) {
            await access(makeProgram);
            ninjaPath = makeProgram;
        }
    } catch {
        // Invalid or incomplete build cache:
        // use the standard ESP-IDF build path.
    }

    if (!ninjaPath) {
        this.output.appendLine(
            "[BUILD] Ninja cache unavailable or incompatible. Using idf.py."
        );
        await this.runIdf(
            ["build"],
            "Building",
            token,
            {
                IDF_PY_BUILD_JOBS: String(plan.jobs)
            }
        );

        return;
    }

    if (token?.isCancellationRequested) {
        throw new Error("Build cancelled before launch.");
    }

    this.status.setActivity("Building");

    this.output.appendLine("\n[BUILD] Using direct Ninja execution.");
    this.output.appendLine(
        `> "${ninjaPath}" -j ${plan.jobs} -C "${buildDir}" all`
    );

    try {
        const result = await this.runner.run({
            command: ninjaPath,
            args: [
                "-j", String(plan.jobs),
                "-C", buildDir,
                "all"
            ],
            cwd: root,
            env: {
                ...state.variables,
                IDF_TARGET: target
            },
            cancellationToken: token,
            maxOutputCharacters: 1_000_000,
            onOutput: (_stream, data) => this.output.append(data)
        });

        if (result.exitCode !== 0) {
            throw new Error(
                `Ninja build failed with exit code ${result.exitCode}. See ESP Native output.`
            );
        }
    } finally {
        this.status.setActivity("Idle");
    }
}



        private async runIdf(
            args: string[],
            label: string,
            token?: vscode.CancellationToken,
            extraEnv: NodeJS.ProcessEnv = {}
        ): Promise<void> {
        const state = this.getReadyEnvironment();
        const root = this.workspaceRoot();
        const target = SecurityValidator.validateTarget(
            this.config().get<string>("target", "esp32s3")
        );
        const buildDir = this.getBuildDirectory();
        await mkdir(buildDir, { recursive: true });
        const python = process.platform === "win32"
            ? path.join(state.paths!.pythonEnvPath, "Scripts", "python.exe")
            : path.join(state.paths!.pythonEnvPath, "bin", "python");
        const idfPy = path.join(state.idf!.path, "tools", "idf.py");
        const finalArgs = [
            idfPy, "-B", buildDir, "-D", `IDF_TARGET=${target}`, ...args
        ];
        this.status.setActivity(label);
        this.output.appendLine(`\n> idf.py ${finalArgs.slice(1).join(" ")}`);
        try {
            const result = await this.runner.run({
                command: python,
                args: finalArgs,
                cwd: root,
                env: {
                ...state.variables,
                IDF_TARGET: target,
                ...extraEnv
            },
                cancellationToken: token,
                maxOutputCharacters: 1_000_000,
                onOutput: (_stream, data) => this.output.append(data)
            });
            if (result.exitCode !== 0) {
                throw new Error(`${label} failed with exit code ${result.exitCode}. See ESP Native output.`);
            }
        } finally {
            this.status.setActivity("Idle");
        }
    }

private async build(): Promise<void> {
    const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: "ESP Native: Building",
        cancellable: true
    }, async (_progress, token) => {
        return this.buildManager.build(token);
    });

    const duration = (result.durationMs / 1000).toFixed(2);

    void vscode.window.showInformationMessage(
        `ESP-IDF build completed in ${duration} seconds.`
    );
}

    private async flash(): Promise<void> {
        const port = this.serial.getSelectedPort() ||
            this.config().get<string>("port", "");
        if (!port) throw new Error("Select a serial port first.");
        SecurityValidator.validateSerialPort(port);
        await this.serial.prepareForFlash();
        await this.runIdf(["-p", port, "flash"], "Flashing");
        void vscode.window.showInformationMessage("ESP32 flash completed.");
    }


private async monitor(): Promise<void> {
    const state = this.getReadyEnvironment();
    const root = this.workspaceRoot();

    const port = this.serial.getSelectedPort() ||
        this.config().get<string>("port", "");

    if (!port) throw new Error("Select a serial port first.");

    SecurityValidator.validateSerialPort(port);

    const baudRate = this.config().get<number>("baudRate", 115200);

    await this.serial.startMonitor({
        idfPath: state.idf!.path,
        pythonEnvPath: state.paths!.pythonEnvPath,
        toolsPath: state.paths!.toolsPath,
        projectDirectory: root,
        buildDirectory: this.getBuildDirectory(),
        baudRate,
        environment: state.variables!
    });
}


    private async buildFlashMonitor(): Promise<void> {
        await this.build();
        await this.flash();
        await this.monitor();
    }

    private async clean(): Promise<void> {
        const answer = await vscode.window.showWarningMessage(
            "Remove generated build files for this workspace?",
            { modal: true },
            "Clean Build"
        );
        if (answer !== "Clean Build") return;
        await this.runIdf(["fullclean"], "Cleaning");
        void vscode.window.showInformationMessage("Build directory cleaned.");
    }

    private async doctor(): Promise<void> {
        const report = await this.environment.doctor();
        this.output.appendLine("\nESP Native Doctor");
        this.output.appendLine(`Timestamp: ${report.timestamp}`);
        for (const check of report.checks) {
            this.output.appendLine(
                `${check.passed ? "[PASS]" : "[FAIL]"} ${check.name}: ${check.detail}`
            );
        }
        if (report.healthy) {
            void vscode.window.showInformationMessage("ESP Native Doctor: all required checks passed.");
        } else {
            void vscode.window.showWarningMessage("ESP Native Doctor found environment problems. See Output: ESP Native.");
        }
    }

    public dispose(): void {
        for (const item of this.disposables) item.dispose();
        this.disposables.length = 0;
    }
}