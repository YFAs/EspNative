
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
import { BuildStorageManager } from "../build/storage/BuildStorageManager";
import type { BuildStorageMode } from "../build/storage/StorageTypes";
import { RustProjectManager } from "../rust/RustProjectManager";

type BuildJobsMode = "automatic" | "manual" | "turbo";

export class CommandManager implements vscode.Disposable {
    private readonly disposables: vscode.Disposable[] = [];

    private readonly runner: ProcessRunner;
    private readonly output: vscode.OutputChannel;
    private readonly environment: EnvironmentManager;
    private readonly serial: SerialManager;
    private readonly status: StatusBarManager;
    

    private readonly buildManager: BuildManager;
    private readonly buildScheduler = new AdaptiveBuildScheduler();
    private readonly buildStorage = new BuildStorageManager();
    private readonly rustProjects: RustProjectManager;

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
        this.rustProjects = new RustProjectManager(runner, output);

        this.buildManager = new BuildManager(
            (token?: vscode.CancellationToken) =>
                this.runBuild(token),
            this.output
        );

        this.register();
    }

    private register(): void {
        this.command("espNative.setupEnvironment", () => this.setupEnvironment());
        this.command("espNative.setupRustEnvironment", () => this.setupRustEnvironment());
        this.command("espNative.selectTarget", () => this.selectTarget());
        this.command("espNative.selectPort", () => this.selectPort());
        this.command("espNative.build", () => this.build());
        this.command("espNative.flash", () => this.flash());
        this.command("espNative.monitor", () => this.monitor());
        this.command("espNative.buildFlashMonitor", () => this.buildFlashMonitor());
        this.command("espNative.clean", () => this.clean());
        this.command("espNative.doctor", () => this.doctor());
        this.command("espNative.configureBuild", () => this.configureBuild());
    }

    private command(
        id: string,
        callback: () => Promise<void>
    ): void {
        this.disposables.push(
            vscode.commands.registerCommand(id, async () => {
                try {
                    await callback();
                } catch (error) {
                    const message = error instanceof Error
                        ? error.message
                        : String(error);

                    this.output.appendLine(`[ERROR] ${message}`);
                    void vscode.window.showErrorMessage(message);
                }
            })
        );
    }

    private config() {
        return vscode.workspace.getConfiguration("espNative");
    }

    private workspaceRoot(): string {
        const folder = vscode.workspace.workspaceFolders?.[0];

        if (!folder) {
            throw new Error("Open an ESP-IDF project folder first.");
        }

        return folder.uri.fsPath;
    }

private getBuildDirectory(): string {
    const root = this.workspaceRoot();

    const configured = this.config().get<string>(
        "buildDirectory",
        ".esp-native/build"
    );

    const configuredMode = this.config().get<string>(
        "buildStorageMode",
        "automatic"
    );

    const mode: BuildStorageMode =
        configuredMode === "ssd" ? "ssd" : "automatic";

    const storage = this.buildStorage.resolve({
        workspaceRoot: root,
        mode,
        ssdDirectory: configured
    });

    return storage.directory;
}

    // ---------------------------------------------------------
    // BUILD CONFIGURATION
    // ---------------------------------------------------------

    private async configureBuild(): Promise<void> {
        const config = this.config();

        const selected = await vscode.window.showQuickPick(
            [
                {
                    label: "Automatic",
                    description: "Calculate jobs according to CPU and available RAM.",
                    value: "automatic" as const
                },
                {
                    label: "Manual",
                    description: "Specify the number of parallel build jobs.",
                    value: "manual" as const
                },
                {
                    label: "Turbo",
                    description: "Maximum CPU parallelism with an aggressive RAM budget.",
                    value: "turbo" as const
                }
            ],
            {
                title: "Build Configuration",
                placeHolder: "Select build parallelism mode",
                matchOnDescription: true
            }
        );

        if (!selected) {
            return;
        }

        if (selected.value === "automatic") {
            await config.update(
                "buildJobsMode",
                "automatic",
                vscode.ConfigurationTarget.Workspace
            );

            void vscode.window.showInformationMessage(
                "Build mode set to Automatic."
            );

            return;
        }

        if (selected.value === "turbo") {
    await config.update(
        "buildJobsMode",
        "turbo",
        vscode.ConfigurationTarget.Workspace
    );

    void vscode.window.showInformationMessage(
        "Build mode set to Turbo."
    );

    return;
}

        const currentJobs = config.get<number>("buildJobs", 4);

        const input = await vscode.window.showInputBox({
            title: "Manual Build Jobs",
            prompt: "Enter the number of parallel build jobs (1–64).",
            value: String(currentJobs),
            validateInput: value => {
                if (!/^\d+$/.test(value.trim())) {
                    return "Enter a whole number between 1 and 64.";
                }

                const jobs = Number(value);

                if (jobs < 1 || jobs > 64) {
                    return "Enter a number between 1 and 64.";
                }

                return undefined;
            }
        });

        if (input === undefined) {
            return;
        }

        const jobs = Number(input);

        await config.update(
            "buildJobs",
            jobs,
            vscode.ConfigurationTarget.Workspace
        );

        await config.update(
            "buildJobsMode",
            "manual",
            vscode.ConfigurationTarget.Workspace
        );

        void vscode.window.showInformationMessage(
            `Build mode set to Manual (${jobs} jobs).`
        );
    }


private getBuildJobs(): {
    mode: BuildJobsMode;
    jobs: number;
    plan: ReturnType<AdaptiveBuildScheduler["calculate"]>;
} {
    const config = this.config();

    const configuredMode = config.get<string>(
        "buildJobsMode",
        "automatic"
    );

    const mode: BuildJobsMode =
        configuredMode === "manual"
            ? "manual"
            : configuredMode === "turbo"
                ? "turbo"
                : "automatic";

    const plan = mode === "turbo"
        ? this.buildScheduler.calculateTurbo()
        : this.buildScheduler.calculate();

    if (mode === "automatic" || mode === "turbo") {
        return {
            mode,
            jobs: plan.jobs,
            plan
        };
    }

    const manualJobs = config.get<number>("buildJobs", 4);

    if (
        !Number.isInteger(manualJobs) ||
        manualJobs < 1 ||
        manualJobs > 64
    ) {
        throw new Error(
            "Invalid manual build job count. Expected a whole number between 1 and 64."
        );
    }

    return {
        mode,
        jobs: manualJobs,
        plan
    };
}


    // ---------------------------------------------------------
    // ENVIRONMENT
    // ---------------------------------------------------------

    private async setupEnvironment(): Promise<void> {
        const config = this.config();

        const idfPath = config.get<string>("idfPath", "");
        const toolsPath = config.get<string>("toolsPath", "");

        const pythonEnvPath = config.get<string>(
            "pythonEnvPath",
            toolsPath
                ? path.join(toolsPath, "python_env", "idf6.1_py3.15")
                : ""
        );

        if (!idfPath || !toolsPath || !pythonEnvPath) {
            throw new Error(
                "Configure espNative.idfPath, espNative.toolsPath and espNative.pythonEnvPath in Settings."
            );
        }

        const tokenSource = new vscode.CancellationTokenSource();

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "Setting up ESP-IDF 6.1.1 environment",
                cancellable: true
            },
            async (_progress, token) => {
                const subscription = token.onCancellationRequested(
                    () => tokenSource.cancel()
                );

                try {
                    const state = await this.environment.setup(
                        {
                            idfPath,
                            toolsPath,
                            pythonPath:
                                config.get<string>("pythonPath", "") || undefined,
                            pythonEnvPath,
                            installTools: config.get<boolean>(
                                "installTools",
                                true
                            )
                        },
                        tokenSource.token
                    );

                    this.status.setEnvironment(state.ready);

                    this.output.appendLine(
                        "ESP-IDF environment setup completed."
                    );

                    void vscode.window.showInformationMessage(
                        "ESP-IDF environment is ready."
                    );
                } finally {
                    subscription.dispose();
                    tokenSource.dispose();
                }
            }
        );
    }

    private async setupRustEnvironment(): Promise<void> {
        const rustupCheck = await this.runner.run({
            command: process.platform === "win32" ? "rustup.exe" : "rustup",
            args: ["--version"],
            cwd: process.cwd(),
            env: process.env,
            maxOutputCharacters: 20_000
        }).catch(() => undefined);

        if (!rustupCheck || rustupCheck.exitCode !== 0) {
            const action = await vscode.window.showErrorMessage(
                "Rust is not installed. Install rustup from https://rustup.rs, restart VS Code, then run Rust Setup again.",
                "Open rustup.rs"
            );
            if (action === "Open rustup.rs") {
                await vscode.env.openExternal(
                    vscode.Uri.parse("https://rustup.rs")
                );
            }
            return;
        }

        const answer = await vscode.window.showWarningMessage(
            "Install or update the Espressif Rust toolchains, esp-generate and espflash? This can take several minutes and downloads compiler/tool packages.",
            { modal: true },
            "Install Rust Tools"
        );

        if (answer !== "Install Rust Tools") {
            return;
        }

        const steps: Array<{ command: string; args: string[]; label: string }> = [
            {
                command: process.platform === "win32" ? "cargo.exe" : "cargo",
                args: ["install", "espup", "--locked"],
                label: "Installing espup"
            },
            {
                command: process.platform === "win32" ? "espup.exe" : "espup",
                args: ["install"],
                label: "Installing Xtensa and RISC-V toolchains"
            },
            {
                command: process.platform === "win32" ? "rustup.exe" : "rustup",
                args: ["target", "add", "--toolchain", "stable", "riscv32imc-unknown-none-elf"],
                label: "Installing ESP32-C3 Rust target"
            },
            {
                command: process.platform === "win32" ? "cargo.exe" : "cargo",
                args: ["install", "esp-generate", "--locked"],
                label: "Installing esp-generate"
            },
            {
                command: process.platform === "win32" ? "cargo.exe" : "cargo",
                args: ["install", "espflash", "--locked"],
                label: "Installing espflash"
            }
        ];

        const tokenSource = new vscode.CancellationTokenSource();
        try {
            await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: "ESP Native: Rust Toolchain Setup",
                    cancellable: true
                },
                async (progress, token) => {
                    const subscription = token.onCancellationRequested(
                        () => tokenSource.cancel()
                    );
                    try {
                        for (let index = 0; index < steps.length; index++) {
                            const step = steps[index];
                            if (tokenSource.token.isCancellationRequested) {
                                throw new Error("Rust setup cancelled.");
                            }

                            progress.report({
                                increment: 100 / steps.length,
                                message: step.label
                            });
                            this.output.appendLine(
                                `\n[RUST SETUP] ${step.label}`
                            );

                            const result = await this.runner.run({
                                command: step.command,
                                args: step.args,
                                cwd: process.env.USERPROFILE ?? process.cwd(),
                                env: process.env,
                                cancellationToken: tokenSource.token,
                                maxOutputCharacters: 1_000_000,
                                onOutput: (_stream, data) => this.output.append(data)
                            });

                            if (result.exitCode !== 0) {
                                throw new Error(
                                    `${step.label} failed with exit code ${result.exitCode}. See ESP Native output.`
                                );
                            }
                        }
                    } finally {
                        subscription.dispose();
                    }
                }
            );
        } finally {
            tokenSource.dispose();
        }

        const restart = await vscode.window.showInformationMessage(
            "Rust toolchain setup completed. Restart VS Code so the new Xtensa toolchain environment is loaded.",
            "Restart VS Code"
        );

        if (restart === "Restart VS Code") {
            await vscode.commands.executeCommand("workbench.action.reloadWindow");
        }
    }

    // ---------------------------------------------------------
    // TARGET AND SERIAL PORT
    // ---------------------------------------------------------

    private async selectTarget(): Promise<void> {
        const selected = await vscode.window.showQuickPick(
            [
                { label: "ESP32-S3", value: "esp32s3" },
                { label: "ESP32-C3", value: "esp32c3" }
            ],
            {
                title: "Select ESP target"
            }
        );

        if (!selected) {
            return;
        }

        const target = SecurityValidator.validateTarget(selected.value);

        await this.config().update(
            "target",
            target,
            vscode.ConfigurationTarget.Workspace
        );

        this.status.setTarget(target);

        void vscode.window.showInformationMessage(
            `Target set to ${target}.`
        );
    }

    private async selectPort(): Promise<void> {
        const port = await this.serial.selectPort();

        if (!port) {
            return;
        }

        await this.config().update(
            "port",
            port,
            vscode.ConfigurationTarget.Workspace
        );

        this.status.setPort(port);

        void vscode.window.showInformationMessage(
            `Serial port selected: ${port}`
        );
    }

    // ---------------------------------------------------------
    // ENVIRONMENT STATE
    // ---------------------------------------------------------

    private getReadyEnvironment() {
        const state = this.environment.getState();

        if (
            !state?.ready ||
            !state.idf ||
            !state.paths ||
            !state.variables
        ) {
            throw new Error(
                "ESP-IDF environment is not ready. Run Setup Environment first."
            );
        }

        return state;
    }

    // ---------------------------------------------------------
    // BUILD ENGINE
    // ---------------------------------------------------------

    private async runBuild(
        token?: vscode.CancellationToken
    ): Promise<void> {
        const root = this.workspaceRoot();

        if (await this.rustProjects.isEspHalProject(root)) {
            const { jobs } = this.getBuildJobs();
            this.status.setActivity("Building Rust");
            try {
                await this.rustProjects.build(root, jobs, token);
            } finally {
                this.status.setActivity("Idle");
            }
            return;
        }

        const state = this.getReadyEnvironment();

        const target = SecurityValidator.validateTarget(
            this.config().get<string>("target", "esp32s3")
        );

        const buildDir = this.getBuildDirectory();

        const allocation = this.getBuildJobs();
        const { mode, jobs, plan } = allocation;

        this.output.appendLine(
            "\n[BUILD] Build resource allocation"
        );

        this.output.appendLine(`Mode: ${mode.toUpperCase()}`);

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
            `Selected parallel jobs: ${jobs}`
        );

        if (mode === "automatic" || mode === "turbo") {
            this.output.appendLine(
                `${mode === "turbo" ? "Turbo" : "Automatic"} reason: ${plan.reason}`
            );
        }

        const cachePath = path.join(
            buildDir,
            "CMakeCache.txt"
        );

        const ninjaBuildPath = path.join(
            buildDir,
            "build.ninja"
        );

        let ninjaPath: string | undefined;

        try {
            await Promise.all([
                access(cachePath),
                access(ninjaBuildPath)
            ]);

            const cache = await readFile(cachePath, "utf8");

            const getCacheValue = (
                key: string
            ): string | undefined => {
                const escapedKey = key.replace(
                    /[.*+?^${}()|[\]\\]/g,
                    "\\$&"
                );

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
                    IDF_PY_BUILD_JOBS: String(jobs)
                }
            );

            return;
        }

        if (token?.isCancellationRequested) {
            throw new Error("Build cancelled before launch.");
        }

        this.status.setActivity("Building");

        this.output.appendLine(
            "\n[BUILD] Using direct Ninja execution."
        );

        this.output.appendLine(
            `> "${ninjaPath}" -j ${jobs} -C "${buildDir}" all`
        );

        try {
            const result = await this.runner.run({
                command: ninjaPath,
                args: [
                    "-j",
                    String(jobs),
                    "-C",
                    buildDir,
                    "all"
                ],
                cwd: root,
                env: {
                    ...state.variables,
                    IDF_TARGET: target
                },
                cancellationToken: token,
                maxOutputCharacters: 1_000_000,
                onOutput: (_stream, data) =>
                    this.output.append(data)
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

    // ---------------------------------------------------------
    // ESP-IDF COMMAND EXECUTION
    // ---------------------------------------------------------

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
            ? path.join(
                state.paths!.pythonEnvPath,
                "Scripts",
                "python.exe"
            )
            : path.join(
                state.paths!.pythonEnvPath,
                "bin",
                "python"
            );

        const idfPy = path.join(
            state.idf!.path,
            "tools",
            "idf.py"
        );

        const finalArgs = [
            idfPy,
            "-B",
            buildDir,
            "-D",
            `IDF_TARGET=${target}`,
            ...args
        ];

        this.status.setActivity(label);

        this.output.appendLine(
            `\n> idf.py ${finalArgs.slice(1).join(" ")}`
        );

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
                onOutput: (_stream, data) =>
                    this.output.append(data)
            });

            if (result.exitCode !== 0) {
                throw new Error(
                    `${label} failed with exit code ${result.exitCode}. See ESP Native output.`
                );
            }
        } finally {
            this.status.setActivity("Idle");
        }
    }

    // ---------------------------------------------------------
    // BUILD COMMAND
    // ---------------------------------------------------------

    private async build(): Promise<void> {
        const result = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "ESP Native: Building",
                cancellable: true
            },
            async (_progress, token) => {
                return this.buildManager.build(token);
            }
        );

        const duration = (
            result.durationMs / 1000
        ).toFixed(2);

        void vscode.window.showInformationMessage(
            `ESP Native build completed in ${duration} seconds.`
        );
    }

    // ---------------------------------------------------------
    // FLASH
    // ---------------------------------------------------------

    private async flash(): Promise<void> {
        const port = this.serial.getSelectedPort() ||
            this.config().get<string>("port", "");

        if (!port) {
            throw new Error("Select a serial port first.");
        }

        SecurityValidator.validateSerialPort(port);

        const root = this.workspaceRoot();
        const baudRate = this.config().get<number>("baudRate", 115200);

        if (await this.rustProjects.isEspHalProject(root)) {
            await this.rustProjects.flash(root, port, baudRate);
            void vscode.window.showInformationMessage(
                "ESP-HAL firmware flashed successfully."
            );
            return;
        }

        await this.serial.prepareForFlash();

        await this.runIdf(
            ["-p", port, "flash"],
            "Flashing"
        );

        void vscode.window.showInformationMessage(
            "ESP-IDF firmware flashed successfully."
        );
    }

    // ---------------------------------------------------------
    // SERIAL MONITOR
    // ---------------------------------------------------------

    private async monitor(): Promise<void> {
        const root = this.workspaceRoot();

        const port = this.serial.getSelectedPort() ||
            this.config().get<string>("port", "");

        if (!port) {
            throw new Error("Select a serial port first.");
        }

        SecurityValidator.validateSerialPort(port);

        const baudRate = this.config().get<number>(
            "baudRate",
            115200
        );

        if (await this.rustProjects.isEspHalProject(root)) {
            await this.rustProjects.monitor(root, port, baudRate);
            return;
        }

        const state = this.getReadyEnvironment();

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

    // ---------------------------------------------------------
    // BUILD, FLASH AND MONITOR
    // ---------------------------------------------------------

    private async buildFlashMonitor(): Promise<void> {
        await this.build();
        await this.flash();
        await this.monitor();
    }

    // ---------------------------------------------------------
    // CLEAN BUILD
    // ---------------------------------------------------------

    private async clean(): Promise<void> {
        const answer = await vscode.window.showWarningMessage(
            "Remove generated build files for this workspace?",
            {
                modal: true
            },
            "Clean Build"
        );

        if (answer !== "Clean Build") {
            return;
        }

        const root = this.workspaceRoot();

        if (await this.rustProjects.isEspHalProject(root)) {
            await this.rustProjects.clean(root);
        } else {
            await this.runIdf(
                ["fullclean"],
                "Cleaning"
            );
        }

        void vscode.window.showInformationMessage(
            "Build artifacts cleaned."
        );
    }

    // ---------------------------------------------------------
    // DIAGNOSTICS
    // ---------------------------------------------------------

    private async doctor(): Promise<void> {
        const root = this.workspaceRoot();
        const isEspHal = await this.rustProjects.isEspHalProject(root);

        if (isEspHal) {
            const report = await this.rustProjects.doctor(root);
            this.output.appendLine("\nESP Native Rust Doctor");
            for (const check of report.checks) {
                this.output.appendLine(
                    `${check.passed ? "[PASS]" : "[FAIL]"} ${check.name}: ${check.detail}`
                );
            }

            if (report.healthy) {
                void vscode.window.showInformationMessage(
                    "ESP Native Rust Doctor: all required checks passed."
                );
            } else {
                void vscode.window.showWarningMessage(
                    "ESP Native Rust Doctor found missing tools. See Output: ESP Native."
                );
            }
            return;
        }

        const report = await this.environment.doctor();

        this.output.appendLine("\nESP Native Doctor");
        this.output.appendLine(`Timestamp: ${report.timestamp}`);

        for (const check of report.checks) {
            this.output.appendLine(
                `${check.passed ? "[PASS]" : "[FAIL]"} ${check.name}: ${check.detail}`
            );
        }

        if (report.healthy) {
            void vscode.window.showInformationMessage(
                "ESP Native Doctor: all required checks passed."
            );
        } else {
            void vscode.window.showWarningMessage(
                "ESP Native Doctor found environment problems. See Output: ESP Native."
            );
        }
    }

    // ---------------------------------------------------------
    // DISPOSE
    // ---------------------------------------------------------

    public dispose(): void {
        this.rustProjects.dispose();

        for (const item of this.disposables) {
            item.dispose();
        }

        this.disposables.length = 0;
    }
}
