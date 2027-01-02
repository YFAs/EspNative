
import * as path from "node:path";
import { access, mkdir, readFile } from "node:fs/promises";
import * as vscode from "vscode";

import { ProcessRunner } from "../core/ProcessRunner";
import { SecurityValidator } from "../core/SecurityValidator";
import { EnvironmentManager } from "../environment/EnvironmentManager";
import { SerialManager } from "../serial/SerialManager";
import { StatusBarManager } from "../statusbar/StatusBarManager";
import { BuildManager } from "../build/BuildManager";
import { BuildIntelligence } from "../build/BuildIntelligence";
import { BuildCacheAnalyzer } from "../build/BuildCacheAnalyzer";
import type { BuildFramework, BuildExecutionMetadata } from "../build/BuildTypes";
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
    private readonly buildIntelligence: BuildIntelligence;
    private readonly buildCacheAnalyzer = new BuildCacheAnalyzer();
    private readonly buildScheduler = new AdaptiveBuildScheduler();
    private readonly buildStorage = new BuildStorageManager();
    private readonly rustProjects: RustProjectManager;

    public constructor(
        runner: ProcessRunner,
        output: vscode.OutputChannel,
        environment: EnvironmentManager,
        serial: SerialManager,
        status: StatusBarManager,
        workspaceState: vscode.Memento
    ) {
        this.runner = runner;
        this.output = output;
        this.environment = environment;
        this.serial = serial;
        this.status = status;
        this.rustProjects = new RustProjectManager(runner, output);
        this.buildIntelligence = new BuildIntelligence(workspaceState);

        this.buildManager = new BuildManager(
            (token, onOutput, onMetadata) =>
                this.runBuild(token, onOutput, onMetadata),
            this.output,
            this.buildIntelligence
        );

        this.register();
        this.initializeRustWorkspace();
    }

    private initializeRustWorkspace(): void {
        const configure = (): void => {
            const folder = vscode.workspace.workspaceFolders?.[0];
            if (!folder) return;

            const root = folder.uri.fsPath;
            void (async () => {
                const metadata = await this.rustProjects.readProjectMetadata(root);

                if (metadata?.framework === "esphal") {
                    this.status.setEnvironment(false, "esphal");
                    const report = await this.rustProjects.doctor(root);
                    this.status.setEnvironment(report.healthy, "esphal");
                } else {
                    this.status.setEnvironment(
                        this.environment.getState()?.ready === true,
                        "espidf"
                    );
                }

                const changed = await this.rustProjects.configureWorkspace(root);
                if (!changed) return;

                const analyzer = vscode.extensions.getExtension("rust-lang.rust-analyzer");
                if (analyzer?.isActive) {
                    void vscode.commands.executeCommand("rust-analyzer.restart")
                        .then(
                            () => this.output.appendLine("[RUST ANALYZER] Restarted with ESP-HAL project settings."),
                            error => this.output.appendLine(`[RUST ANALYZER] Restart was unavailable: ${String(error)}`)
                        );
                }
            })().catch(error => {
                this.output.appendLine(
                    `[RUST ANALYZER] Workspace initialization failed: ${error instanceof Error ? error.message : String(error)}`
                );
            });
        };

        configure();
        this.disposables.push(
            vscode.workspace.onDidChangeWorkspaceFolders(configure)
        );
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
        this.command("espNative.showBuildInsights", () => this.showBuildInsights());
        this.command("espNative.analyzeBuildCache", () => this.analyzeBuildCache());
        this.command("espNative.clearBuildHistory", () => this.clearBuildHistory());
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
            throw new Error(vscode.l10n.t("Open an ESP Native project folder first."));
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
                    label: vscode.l10n.t("Automatic"),
                    description: vscode.l10n.t("Calculate jobs according to CPU and available RAM."),
                    value: "automatic" as const
                },
                {
                    label: vscode.l10n.t("Manual"),
                    description: vscode.l10n.t("Specify the number of parallel build jobs."),
                    value: "manual" as const
                },
                {
                    label: vscode.l10n.t("Turbo"),
                    description: vscode.l10n.t("Maximum CPU parallelism with an aggressive RAM budget."),
                    value: "turbo" as const
                }
            ],
            {
                title: vscode.l10n.t("Build Configuration"),
                placeHolder: vscode.l10n.t("Select build parallelism mode"),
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
                vscode.l10n.t("Build mode set to Automatic.")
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
        vscode.l10n.t("Build mode set to Turbo.")
    );

    return;
}

        const currentJobs = config.get<number>("buildJobs", 4);

        const input = await vscode.window.showInputBox({
            title: vscode.l10n.t("Manual Build Jobs"),
            prompt: vscode.l10n.t("Enter the number of parallel build jobs (1–64)."),
            value: String(currentJobs),
            validateInput: value => {
                if (!/^\d+$/.test(value.trim())) {
                    return vscode.l10n.t("Enter a whole number between 1 and 64.");
                }

                const jobs = Number(value);

                if (jobs < 1 || jobs > 64) {
                    return vscode.l10n.t("Enter a number between 1 and 64.");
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
            vscode.l10n.t("Build mode set to Manual ({0} jobs).", jobs)
        );
    }


private async getBuildJobs(
    framework: BuildFramework,
    target: string
): Promise<{
    mode: BuildJobsMode;
    jobs: number;
    plan: ReturnType<AdaptiveBuildScheduler["calculate"]>;
}> {
    const config = this.config();
    const configuredMode = config.get<string>("buildJobsMode", "automatic");
    const mode: BuildJobsMode =
        configuredMode === "manual"
            ? "manual"
            : configuredMode === "turbo"
                ? "turbo"
                : "automatic";

    const profile = mode === "automatic"
        ? await this.buildIntelligence.getAdaptiveProfile(framework, target)
        : undefined;
    const plan = mode === "turbo"
        ? this.buildScheduler.calculateTurbo()
        : this.buildScheduler.calculate(profile);

    if (mode === "automatic" || mode === "turbo") {
        return { mode, jobs: plan.jobs, plan };
    }

    const manualJobs = config.get<number>("buildJobs", 4);
    if (!Number.isInteger(manualJobs) || manualJobs < 1 || manualJobs > 64) {
        throw new Error(
            vscode.l10n.t("Invalid manual build job count. Expected a whole number between 1 and 64.")
        );
    }
    return { mode, jobs: manualJobs, plan };
}

private logBuildAllocation(
    mode: BuildJobsMode,
    jobs: number,
    plan: ReturnType<AdaptiveBuildScheduler["calculate"]>
): void {
    this.output.appendLine("\n[BUILD] Build resource allocation");
    this.output.appendLine("Mode: " + mode.toUpperCase());
    this.output.appendLine("CPU: " + plan.logicalProcessors + " logical processors");
    this.output.appendLine(
        "RAM: " + plan.availableMemoryGB + " GB available / " + plan.totalMemoryGB + " GB total"
    );
    this.output.appendLine("RAM reserve: " + plan.reservedMemoryGB + " GB");
    this.output.appendLine("Memory job limit: " + plan.memoryJobLimit);
    this.output.appendLine("Selected parallel jobs: " + jobs);
    if (mode === "automatic" || mode === "turbo") {
        this.output.appendLine(mode + " reason: " + plan.reason);
    }
}

private forwardBuildOutput(
    capture: ((stream: "stdout" | "stderr", data: string) => void) | undefined,
    stream: "stdout" | "stderr",
    data: string
): void {
    this.output.append(data);
    capture?.(stream, data);
}

    // ENVIRONMENT
    // ---------------------------------------------------------

    private async setupEnvironment(): Promise<void> {
        const config = this.config();

        const idfPath = config.get<string>("idfPath", "");
        const toolsPath = config.get<string>("toolsPath", "");

        const pythonEnvPath = config.get<string>(
            "pythonEnvPath",
            toolsPath ? path.join(toolsPath, "python_env", "idf") : ""
        );

        if (!idfPath || !toolsPath || !pythonEnvPath) {
            throw new Error(
                vscode.l10n.t("Configure espNative.idfPath, espNative.toolsPath and espNative.pythonEnvPath in Settings.")
            );
        }

        const tokenSource = new vscode.CancellationTokenSource();

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Setting up ESP-IDF environment"),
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
                            ),
                            toolVersions: config.get<Record<string, string>>("toolVersions", {}),
                            targets: [config.get<string>("target", "esp32s3")]
                        },
                        tokenSource.token
                    );

                    this.status.setEnvironment(state.ready);

                    this.output.appendLine(
                        vscode.l10n.t("ESP-IDF environment setup completed.")
                    );

                    void vscode.window.showInformationMessage(
                        vscode.l10n.t("ESP-IDF environment is ready.")
                    );
                } finally {
                    subscription.dispose();
                    tokenSource.dispose();
                }
            }
        );
    }

    private rustToolPaths() {
        const profile = process.env.USERPROFILE || process.env.HOME || process.cwd();
        const cargoHome = process.env.CARGO_HOME || path.join(profile, ".cargo");
        const rustupHome = process.env.RUSTUP_HOME || path.join(profile, ".rustup");
        const extension = process.platform === "win32" ? ".exe" : "";

        return {
            cargoHome,
            rustupHome,
            bin: path.join(cargoHome, "bin"),
            cargo: path.join(cargoHome, "bin", `cargo${extension}`),
            rustup: path.join(cargoHome, "bin", `rustup${extension}`),
            rustc: path.join(cargoHome, "bin", `rustc${extension}`),
            espup: path.join(cargoHome, "bin", `espup${extension}`),
            espGenerate: path.join(cargoHome, "bin", `esp-generate${extension}`),
            espflash: path.join(cargoHome, "bin", `espflash${extension}`),
            xtensaGcc: path.join(
                rustupHome,
                "toolchains",
                "esp",
                "xtensa-esp-elf",
                "bin",
                `xtensa-esp32s3-elf-gcc${extension}`
            )
        };
    }

    private async fileExists(filePath: string): Promise<boolean> {
        try {
            await access(filePath);
            return true;
        } catch {
            return false;
        }
    }

    private async rustCommand(
        command: string,
        args: string[],
        cwd: string,
        env: NodeJS.ProcessEnv
    ) {
        return this.runner.run({
            command,
            args,
            cwd,
            env,
            maxOutputCharacters: 100_000
        }).catch(() => undefined);
    }

    private async setRustReadyStatus(): Promise<void> {
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (root && await this.rustProjects.isEspHalProject(root)) {
            this.status.setEnvironment(true, "esphal");
        }
    }

    private async setupRustEnvironment(): Promise<void> {
        const paths = this.rustToolPaths();
        const env: NodeJS.ProcessEnv = {
            ...process.env,
            PATH: [paths.bin, process.env.PATH || ""].filter(Boolean).join(path.delimiter)
        };
        const cwd = process.env.USERPROFILE || process.cwd();

        if (!(await this.fileExists(paths.rustup))) {
            throw new Error(vscode.l10n.t(
                "Rustup was not found. Install Rust from https://rustup.rs and restart VS Code."
            ));
        }

        if (!(await this.fileExists(paths.cargo))) {
            throw new Error(vscode.l10n.t(
                "Cargo was not found in {0}. Repair the Rust installation before continuing.",
                paths.bin
            ));
        }

        const [espupInstalled, generatorInstalled, espflashInstalled, espToolchainCheck, c3Targets] =
            await Promise.all([
                this.fileExists(paths.espup),
                this.fileExists(paths.espGenerate),
                this.fileExists(paths.espflash),
                this.rustCommand(paths.rustc, ["+esp", "--version"], cwd, env),
                this.rustCommand(paths.rustup, ["target", "list", "--installed", "--toolchain", "stable"], cwd, env)
            ]);

        const xtensaInstalled =
            await this.fileExists(paths.xtensaGcc) &&
            espToolchainCheck?.exitCode === 0;
        const c3TargetInstalled =
            c3Targets?.exitCode === 0 &&
            c3Targets.stdout.split(/\r?\n/).some(line =>
                line.trim() === "riscv32imc-unknown-none-elf"
            );

        const missing: string[] = [];
        if (!espupInstalled) missing.push(vscode.l10n.t("espup installer"));
        if (!xtensaInstalled) missing.push(vscode.l10n.t("ESP32-S3 Xtensa toolchain"));
        if (!c3TargetInstalled) missing.push(vscode.l10n.t("ESP32-C3 Rust target"));
        if (!generatorInstalled) missing.push(vscode.l10n.t("esp-generate"));
        if (!espflashInstalled) missing.push(vscode.l10n.t("espflash"));

        if (missing.length === 0) {
            await this.setRustReadyStatus();
            this.output.appendLine("[RUST SETUP] All required Rust tools are already installed. No installation was run.");
            void vscode.window.showInformationMessage(vscode.l10n.t(
                "Rust environment is ready. All required tools are already installed."
            ));
            return;
        }

        const answer = await vscode.window.showWarningMessage(
            vscode.l10n.t(
                "Missing Rust components: {0}. Install only the missing components?",
                missing.join(", ")
            ),
            { modal: true },
            vscode.l10n.t("Install Missing")
        );

        if (answer !== vscode.l10n.t("Install Missing")) {
            return;
        }

        const steps: Array<{ label: string; command: string; args: string[] }> = [];
        if (!espupInstalled) {
            steps.push({
                label: vscode.l10n.t("Installing espup"),
                command: paths.cargo,
                args: ["install", "espup", "--locked"]
            });
        }
        if (!xtensaInstalled) {
            steps.push({
                label: vscode.l10n.t("Installing ESP32-S3 Xtensa toolchain"),
                command: paths.espup,
                args: ["install"]
            });
        }
        if (!c3TargetInstalled && xtensaInstalled) {
            steps.push({
                label: vscode.l10n.t("Installing ESP32-C3 Rust target"),
                command: paths.rustup,
                args: ["target", "add", "--toolchain", "stable", "riscv32imc-unknown-none-elf"]
            });
        }
        if (!generatorInstalled) {
            steps.push({
                label: vscode.l10n.t("Installing esp-generate"),
                command: paths.cargo,
                args: ["install", "esp-generate", "--locked"]
            });
        }
        if (!espflashInstalled) {
            steps.push({
                label: vscode.l10n.t("Installing espflash"),
                command: paths.cargo,
                args: ["install", "espflash", "--locked"]
            });
        }

        const tokenSource = new vscode.CancellationTokenSource();
        try {
            await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: vscode.l10n.t("ESP Native: Rust Toolchain Setup"),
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
                                throw new Error(vscode.l10n.t("Rust setup was cancelled."));
                            }

                            progress.report({
                                increment: 100 / steps.length,
                                message: step.label
                            });
                            this.output.appendLine(`\n[RUST SETUP] ${step.label}`);

                            const result = await this.runner.run({
                                command: step.command,
                                args: step.args,
                                cwd,
                                env,
                                cancellationToken: tokenSource.token,
                                maxOutputCharacters: 1_000_000,
                                onOutput: (_stream, data) => this.output.append(data)
                            });

                            if (result.exitCode !== 0) {
                                throw new Error(vscode.l10n.t(
                                    "{0} failed with exit code {1}. See Output: ESP Native.",
                                    step.label,
                                    result.exitCode
                                ));
                            }
                        }

                        if (!c3TargetInstalled) {
                            const targetCheck = await this.rustCommand(
                                paths.rustup,
                                ["target", "list", "--installed", "--toolchain", "stable"],
                                cwd,
                                env
                            );
                            const targetReady = targetCheck?.stdout
                                .split(/\r?\n/)
                                .some(line => line.trim() === "riscv32imc-unknown-none-elf");

                            if (!targetReady) {
                                const targetResult = await this.runner.run({
                                    command: paths.rustup,
                                    args: ["target", "add", "--toolchain", "stable", "riscv32imc-unknown-none-elf"],
                                    cwd,
                                    env,
                                    cancellationToken: tokenSource.token,
                                    maxOutputCharacters: 500_000,
                                    onOutput: (_stream, data) => this.output.append(data)
                                });
                                if (targetResult.exitCode !== 0) {
                                    throw new Error(vscode.l10n.t(
                                        "Installing the ESP32-C3 Rust target failed. See Output: ESP Native."
                                    ));
                                }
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

        await this.setRustReadyStatus();

        const restart = await vscode.window.showInformationMessage(
            vscode.l10n.t("Missing Rust components have been installed. Reload VS Code to activate the toolchain environment."),
            vscode.l10n.t("Reload Window")
        );

        if (restart === vscode.l10n.t("Reload Window")) {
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
                title: vscode.l10n.t("Select ESP target")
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
            vscode.l10n.t("Target set to {0}.", target)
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
            vscode.l10n.t("Serial port selected: {0}", port)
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
                vscode.l10n.t("ESP-IDF environment is not ready. Run Setup ESP-IDF first.")
            );
        }

        return state;
    }

    // ---------------------------------------------------------
    // BUILD ENGINE
    // ---------------------------------------------------------

    private async runBuild(
        token?: vscode.CancellationToken,
        onOutput?: (stream: "stdout" | "stderr", data: string) => void,
        onMetadata?: (metadata: BuildExecutionMetadata) => void
    ): Promise<void> {
        const root = this.workspaceRoot();

        if (await this.rustProjects.isEspHalProject(root)) {
            const project = await this.rustProjects.readProjectMetadata(root);
            if (project?.framework !== "esphal") {
                throw new Error("ESP-HAL project metadata changed while preparing the build.");
            }
            const allocation = await this.getBuildJobs("esphal", project.target);
            this.logBuildAllocation(allocation.mode, allocation.jobs, allocation.plan);
            onMetadata?.({
                framework: "esphal",
                target: project.target,
                engine: "cargo",
                mode: allocation.mode,
                jobs: allocation.jobs
            });

            this.status.setActivity("Building Rust");
            try {
                await this.rustProjects.build(
                    root,
                    allocation.jobs,
                    token,
                    (stream, data) => this.forwardBuildOutput(onOutput, stream, data)
                );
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
        const cachePath = path.join(buildDir, "CMakeCache.txt");
        const ninjaBuildPath = path.join(buildDir, "build.ninja");
        let ninjaPath: string | undefined;

        try {
            await Promise.all([access(cachePath), access(ninjaBuildPath)]);
            const cache = await readFile(cachePath, "utf8");
            const getCacheValue = (key: string): string | undefined => {
                const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                const match = cache.match(new RegExp(`^${escapedKey}:[^=]*=(.*)$`, "m"));
                return match?.[1]?.trim();
            };
            const generator = getCacheValue("CMAKE_GENERATOR");
            const cachedTarget = getCacheValue("IDF_TARGET");
            const makeProgram = getCacheValue("CMAKE_MAKE_PROGRAM");

            if (generator === "Ninja" && cachedTarget === target && makeProgram) {
                const selectedNinja = this.config().get<Record<string, string>>("toolVersions", {}).ninja;
                if (selectedNinja) {
                    const selectedExecutable = path.join(
                        state.paths!.toolsPath,
                        "tools",
                        "ninja",
                        selectedNinja,
                        process.platform === "win32" ? "ninja.exe" : "ninja"
                    );
                    await access(selectedExecutable);
                    ninjaPath = selectedExecutable;
                } else {
                    await access(makeProgram);
                    ninjaPath = makeProgram;
                }
            }
        } catch {
            // Invalid or incomplete build cache: use the standard ESP-IDF build path.
        }

        const allocation = await this.getBuildJobs("espidf", target);
        this.logBuildAllocation(allocation.mode, allocation.jobs, allocation.plan);
        const engine = ninjaPath ? "ninja" : "idf.py";
        onMetadata?.({
            framework: "espidf",
            target,
            engine,
            mode: allocation.mode,
            jobs: allocation.jobs
        });

        if (!ninjaPath) {
            this.output.appendLine("[BUILD] Ninja cache unavailable or incompatible. Using idf.py.");
            await this.runIdf(
                ["build"],
                "Building",
                token,
                { IDF_PY_BUILD_JOBS: String(allocation.jobs) },
                onOutput
            );
            return;
        }

        if (token?.isCancellationRequested) {
            throw new Error(vscode.l10n.t("Build cancelled before launch."));
        }

        this.status.setActivity("Building");
        this.output.appendLine("\n[BUILD] Using direct Ninja execution.");
        this.output.appendLine(
            `> "${ninjaPath}" -j ${allocation.jobs} -C "${buildDir}" all`
        );

        try {
            const result = await this.runner.run({
                command: ninjaPath,
                args: ["-j", String(allocation.jobs), "-C", buildDir, "all"],
                cwd: root,
                env: { ...state.variables, IDF_TARGET: target },
                cancellationToken: token,
                maxOutputCharacters: 1_000_000,
                onOutput: (stream, data) => this.forwardBuildOutput(onOutput, stream, data)
            });
            if (result.exitCode !== 0) {
                throw new Error(
                    vscode.l10n.t("Ninja build failed with exit code {0}. See Output: ESP Native.", result.exitCode)
                );
            }
        } finally {
            this.status.setActivity("Idle");
        }
    }

    // ESP-IDF COMMAND EXECUTION
    // ---------------------------------------------------------

    private async runIdf(
        args: string[],
        label: string,
        token?: vscode.CancellationToken,
        extraEnv: NodeJS.ProcessEnv = {},
        buildOutput?: (stream: "stdout" | "stderr", data: string) => void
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
                onOutput: (stream, data) =>
                    this.forwardBuildOutput(buildOutput, stream, data)
            });

            if (result.exitCode !== 0) {
                throw new Error(
                    vscode.l10n.t("{0} failed with exit code {1}. See Output: ESP Native.", label, result.exitCode)
                );
            }
        } finally {
            this.status.setActivity("Idle");
        }
    }

    private async showBuildInsights(): Promise<void> {
        const report = await this.buildIntelligence.createReport();
        this.output.appendLine("\n" + report);
        this.output.show(true);
    }

    private async clearBuildHistory(): Promise<void> {
        const answer = await vscode.window.showWarningMessage(
            vscode.l10n.t("Delete the locally stored build history for this workspace?"),
            { modal: true },
            vscode.l10n.t("Clear Build History")
        );
        if (answer !== vscode.l10n.t("Clear Build History")) return;
        await this.buildIntelligence.clearHistory();
        void vscode.window.showInformationMessage(
            vscode.l10n.t("Build history was cleared.")
        );
    }

    private async analyzeBuildCache(): Promise<void> {
        const root = this.workspaceRoot();
        const isEspHal = await this.rustProjects.isEspHalProject(root);
        const directory = isEspHal
            ? path.join(root, "target")
            : this.getBuildDirectory();
        const report = await this.buildCacheAnalyzer.analyze(directory);
        const formatBytes = (value: number): string => {
            if (value >= 1024 ** 3) return (value / 1024 ** 3).toFixed(2) + " GiB";
            if (value >= 1024 ** 2) return (value / 1024 ** 2).toFixed(1) + " MiB";
            return (value / 1024).toFixed(1) + " KiB";
        };

        const lines = [
            "ESP NATIVE BUILD CACHE ANALYSIS",
            "===============================",
            "Directory: " + report.directory,
            "Files: " + report.fileCount.toLocaleString(),
            "Total size: " + formatBytes(report.totalBytes),
            "CMake cache: " + (report.hasCMakeCache ? "present" : "not found at cache root"),
            "Ninja build graph: " + (report.hasNinjaGraph ? "present" : "not found at cache root"),
            "",
            "LARGEST FILES",
            "-------------",
            ...(report.largestFiles.length
                ? report.largestFiles.map(file => formatBytes(file.sizeBytes) + "  " + file.path)
                : ["No files larger than 1 MiB were found."]),
            "",
            "FILE TYPES",
            "----------",
            ...Object.entries(report.extensionCounts)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 12)
                .map(([extension, count]) => extension + ": " + count),
            "",
            "This analysis is read-only. No build files were changed or deleted."
        ];
        this.output.appendLine("\n" + lines.join("\n"));
        this.output.show(true);
    }

    // ---------------------------------------------------------
    // BUILD COMMAND
    // ---------------------------------------------------------

    private async build(): Promise<void> {
        const result = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("ESP Native: Building"),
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
            vscode.l10n.t("Build completed in {0} seconds.", duration)
        );
    }

    // ---------------------------------------------------------
    // FLASH
    // ---------------------------------------------------------

    private async flash(): Promise<void> {
        const port = this.serial.getSelectedPort() ||
            this.config().get<string>("port", "");

        if (!port) {
            throw new Error(vscode.l10n.t("Select a serial port first."));
        }

        SecurityValidator.validateSerialPort(port);

        const root = this.workspaceRoot();
        const baudRate = this.config().get<number>("baudRate", 115200);

        if (await this.rustProjects.isEspHalProject(root)) {
            await this.rustProjects.flash(root, port, baudRate);
            void vscode.window.showInformationMessage(
                vscode.l10n.t("ESP-HAL firmware flashed successfully.")
            );
            return;
        }

        await this.serial.prepareForFlash();

        await this.runIdf(
            ["-p", port, "flash"],
            "Flashing"
        );

        void vscode.window.showInformationMessage(
            vscode.l10n.t("ESP-IDF firmware flashed successfully.")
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
            throw new Error(vscode.l10n.t("Select a serial port first."));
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
            vscode.l10n.t("Remove generated build files for this workspace?"),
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
            vscode.l10n.t("Build artifacts cleaned.")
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
                    vscode.l10n.t("ESP Native Rust Doctor: all required checks passed.")
                );
            } else {
                void vscode.window.showWarningMessage(
                    vscode.l10n.t("ESP Native Rust Doctor found missing tools. See Output: ESP Native.")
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
                vscode.l10n.t("ESP Native Doctor: all required checks passed.")
            );
        } else {
            void vscode.window.showWarningMessage(
                vscode.l10n.t("ESP Native Doctor found environment problems. See Output: ESP Native.")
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
