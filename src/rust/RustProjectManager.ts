import * as path from "node:path";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";

interface EspNativeProjectMetadata {
    readonly schemaVersion: number;
    readonly framework: "esphal" | "espidf";
    readonly target: "esp32s3" | "esp32c3";
    readonly runtime?: "bare-metal" | "embassy" | "freertos";
}

interface CargoMetadata {
    readonly target_directory: string;
    readonly packages: Array<{
        readonly manifest_path: string;
        readonly targets: Array<{
            readonly name: string;
            readonly kind: string[];
        }>;
    }>;
}

export class RustProjectManager implements vscode.Disposable {
    private monitorTerminal?: vscode.Terminal;
    private closeListener?: vscode.Disposable;

    public constructor(
        private readonly runner: ProcessRunner,
        private readonly output: vscode.OutputChannel
    ) {}

    public async readProjectMetadata(
        root: string
    ): Promise<EspNativeProjectMetadata | undefined> {
        const metadataPath = path.join(root, ".esp-native", "project.json");
        try {
            const raw = await readFile(metadataPath, "utf8");
            const parsed = JSON.parse(raw) as Partial<EspNativeProjectMetadata>;

            if (parsed.schemaVersion !== 1 ||
                (parsed.framework !== "esphal" && parsed.framework !== "espidf") ||
                (parsed.target !== "esp32s3" && parsed.target !== "esp32c3")) {
                throw new Error("Invalid .esp-native/project.json metadata.");
            }

            return parsed as EspNativeProjectMetadata;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                return undefined;
            }
            throw error;
        }
    }

    public async isEspHalProject(root: string): Promise<boolean> {
        return (await this.readProjectMetadata(root))?.framework === "esphal";
    }

    public async configureWorkspace(root: string): Promise<boolean> {
        const metadata = await this.readProjectMetadata(root);
        if (metadata?.framework !== "esphal") return false;

        const vscodeDirectory = path.join(root, ".vscode");
        const settingsPath = path.join(vscodeDirectory, "settings.json");
        let settings: Record<string, unknown> = {};

        try {
            settings = JSON.parse(await readFile(settingsPath, "utf8")) as Record<string, unknown>;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                this.output.appendLine(
                    "[RUST ANALYZER] Existing .vscode/settings.json is invalid JSON; IntelliSense settings were not changed."
                );
                return false;
            }
        }

        const target = this.targetTriple(metadata.target);
        const toolchain = metadata.target === "esp32s3" ? "esp" : "stable";
        let changed = false;

        if (settings["rust-analyzer.cargo.target"] !== target) {
            settings["rust-analyzer.cargo.target"] = target;
            changed = true;
        }

        if (!settings["rust-analyzer.cargo.targetDir"]) {
            settings["rust-analyzer.cargo.targetDir"] = "target/rust-analyzer";
            changed = true;
        }

        const currentExtraEnv = settings["rust-analyzer.cargo.extraEnv"];
        const extraEnv = currentExtraEnv &&
            typeof currentExtraEnv === "object" &&
            !Array.isArray(currentExtraEnv)
            ? { ...(currentExtraEnv as Record<string, unknown>) }
            : {};

        if (extraEnv["RUSTUP_TOOLCHAIN"] !== toolchain) {
            extraEnv["RUSTUP_TOOLCHAIN"] = toolchain;
            settings["rust-analyzer.cargo.extraEnv"] = extraEnv;
            changed = true;
        }

        if (!changed) return false;

        await mkdir(vscodeDirectory, { recursive: true });
        await writeFile(settingsPath, JSON.stringify(settings, null, 2) + "\n", "utf8");
        this.output.appendLine(
            `[RUST ANALYZER] Configured ${target} with Rust toolchain ${toolchain}.`
        );
        return true;
    }

    private targetTriple(target: EspNativeProjectMetadata["target"]): string {
        return target === "esp32s3"
            ? "xtensa-esp32s3-none-elf"
            : "riscv32imc-unknown-none-elf";
    }

    private rustEnvironment(target: EspNativeProjectMetadata["target"]): NodeJS.ProcessEnv {
        const env: NodeJS.ProcessEnv = { ...process.env };
        if (process.platform !== "win32") return env;

        const cargoHome = env.CARGO_HOME || path.join(env.USERPROFILE || process.cwd(), ".cargo");
        const cargoBin = path.join(cargoHome, "bin");
        const additions = [cargoBin];

        if (target === "esp32s3") {
            const rustupHome = env.RUSTUP_HOME || path.join(env.USERPROFILE || process.cwd(), ".rustup");
            additions.unshift(path.join(
                rustupHome,
                "toolchains",
                "esp",
                "xtensa-esp-elf",
                "bin"
            ));
        }

        env.RUSTUP_TOOLCHAIN = target === "esp32s3" ? "esp" : "stable";
        const currentPath = env.PATH || env.Path || "";
        const normalized = new Set(currentPath.split(path.delimiter).map(value => value.toLowerCase()));
        const missing = additions.filter(value => !normalized.has(value.toLowerCase()));
        env.PATH = [...missing, currentPath].filter(Boolean).join(path.delimiter);
        return env;
    }

    private async cargoMetadata(root: string, target: EspNativeProjectMetadata["target"]): Promise<CargoMetadata> {
        const result = await this.runner.run({
            command: process.platform === "win32" ? "cargo.exe" : "cargo",
            args: ["metadata", "--no-deps", "--format-version", "1"],
            cwd: root,
            env: this.rustEnvironment(target),
            maxOutputCharacters: 2_000_000
        });

        if (result.exitCode !== 0) {
            throw new Error("Cargo metadata failed. Check that Rust and Cargo are installed.");
        }

        try {
            return JSON.parse(result.stdout) as CargoMetadata;
        } catch {
            throw new Error("Cargo returned invalid metadata for this project.");
        }
    }

    private async resolveElf(
        root: string,
        metadata: EspNativeProjectMetadata
    ): Promise<string> {
        const cargo = await this.cargoMetadata(root, metadata.target);
        const manifestPath = path.join(root, "Cargo.toml");
        const rootPackage = cargo.packages.find(item =>
            path.resolve(item.manifest_path) === path.resolve(manifestPath)
        );

        if (!rootPackage) {
            throw new Error("Cargo workspace root package was not found.");
        }

        const binaries = rootPackage.targets.filter(target =>
            target.kind.includes("bin")
        );

        if (binaries.length === 0) {
            throw new Error("No binary target was found in Cargo.toml.");
        }

        if (binaries.length > 1) {
            throw new Error("This first ESP-HAL backend supports one binary target per project.");
        }

        return path.join(
            cargo.target_directory,
            this.targetTriple(metadata.target),
            "release",
            binaries[0].name
        );
    }

    public async build(
        root: string,
        jobs: number,
        token?: vscode.CancellationToken,
        onOutput?: (stream: "stdout" | "stderr", data: string) => void
    ): Promise<void> {
        const metadata = await this.readProjectMetadata(root);
        if (metadata?.framework !== "esphal") {
            throw new Error("The open workspace is not an ESP-HAL project.");
        }

        this.output.appendLine(
            `\n[RUST BUILD] Target: ${metadata.target} (${this.targetTriple(metadata.target)})`
        );
        this.output.appendLine(
            `> cargo build --release --jobs ${jobs}`
        );

        const result = await this.runner.run({
            command: process.platform === "win32" ? "cargo.exe" : "cargo",
            args: ["build", "--release", "--jobs", String(jobs)],
            cwd: root,
            env: this.rustEnvironment(metadata.target),
            cancellationToken: token,
            maxOutputCharacters: 1_000_000,
            onOutput: (stream, data) => {
                this.output.append(data);
                onOutput?.(stream, data);
            }
        });

        if (result.exitCode !== 0) {
            throw new Error(
                `ESP-HAL Cargo build failed with exit code ${result.exitCode}. See ESP Native output.`
            );
        }

        const elf = await this.resolveElf(root, metadata);
        await access(elf);
        this.output.appendLine(`[RUST BUILD] ELF: ${elf}`);
    }

    public async flash(
        root: string,
        port: string,
        baudRate: number
    ): Promise<void> {
        const metadata = await this.readProjectMetadata(root);
        if (metadata?.framework !== "esphal") {
            throw new Error("The open workspace is not an ESP-HAL project.");
        }

        await this.stopMonitorBeforeFlash();

        const elf = await this.resolveElf(root, metadata);
        await access(elf);

        this.output.appendLine(
            `\n[RUST FLASH] ${metadata.target} -> ${port} @ ${baudRate}`
        );
        const result = await this.runner.run({
            command: process.platform === "win32" ? "espflash.exe" : "espflash",
            args: ["flash", "--port", port, "--baud", String(baudRate), elf],
            cwd: root,
            env: this.rustEnvironment(metadata.target),
            maxOutputCharacters: 1_000_000,
            onOutput: (_stream, data) => this.output.append(data)
        });

        if (result.exitCode !== 0) {
            throw new Error(
                `ESP-HAL flash failed with exit code ${result.exitCode}. See ESP Native output.`
            );
        }
    }

    public async monitor(
        root: string,
        port: string,
        baudRate: number
    ): Promise<void> {
        if (this.monitorTerminal) {
            throw new Error("An ESP-HAL monitor is already active.");
        }

        const metadata = await this.readProjectMetadata(root);
        if (metadata?.framework !== "esphal") {
            throw new Error("The open workspace is not an ESP-HAL project.");
        }

        const terminal = vscode.window.createTerminal({
            name: `ESP Native Rust Monitor: ${port}`,
            cwd: root,
            env: this.rustEnvironment(metadata.target),
            shellPath: process.platform === "win32"
                ? path.join(process.env.CARGO_HOME || path.join(process.env.USERPROFILE || process.cwd(), ".cargo"), "bin", "espflash.exe")
                : "espflash",
            shellArgs: ["monitor", "--port", port, "--baud", String(baudRate)]
        });

        this.monitorTerminal = terminal;
        this.closeListener = vscode.window.onDidCloseTerminal(closed => {
            if (closed !== terminal) return;
            this.monitorTerminal = undefined;
            this.closeListener?.dispose();
            this.closeListener = undefined;
        });
        terminal.show(true);
    }

    private async stopMonitorBeforeFlash(): Promise<void> {
        const terminal = this.monitorTerminal;
        if (!terminal) return;

        const answer = await vscode.window.showWarningMessage(
            "The ESP-HAL serial monitor is using the selected port. Stop it before flashing?",
            { modal: true },
            "Stop Monitor"
        );

        if (answer !== "Stop Monitor") {
            throw new Error("Flash cancelled; ESP-HAL monitor remains active.");
        }

        terminal.dispose();
        this.monitorTerminal = undefined;
        this.closeListener?.dispose();
        this.closeListener = undefined;
    }

    public async doctor(root: string): Promise<{
        healthy: boolean;
        checks: Array<{ name: string; passed: boolean; detail: string }>;
    }> {
        const metadata = await this.readProjectMetadata(root);
        if (metadata?.framework !== "esphal") {
            throw new Error("The open workspace is not an ESP-HAL project.");
        }

        const compiler = metadata.target === "esp32s3"
            ? ["rustc", "+esp", "--version"]
            : ["rustc", "+stable", "--version"];

        const checks: Array<{ name: string; passed: boolean; detail: string }> = [];
        const commands = [
            { name: "Rust compiler", command: compiler[0], args: compiler.slice(1) },
            { name: "Cargo", command: process.platform === "win32" ? "cargo.exe" : "cargo", args: ["--version"] },
            { name: "esp-generate", command: process.platform === "win32" ? "esp-generate.exe" : "esp-generate", args: ["--version"] },
            { name: "espflash", command: process.platform === "win32" ? "espflash.exe" : "espflash", args: ["--version"] }
        ];

        for (const item of commands) {
            try {
                const result = await this.runner.run({
                    command: item.command,
                    args: item.args,
                    cwd: root,
                    env: this.rustEnvironment(metadata.target),
                    maxOutputCharacters: 20_000
                });
                const detail = (result.stdout || result.stderr).trim();
                checks.push({
                    name: item.name,
                    passed: result.exitCode === 0,
                    detail: result.exitCode === 0
                        ? detail
                        : detail || `Exited with code ${result.exitCode}`
                });
            } catch (error) {
                checks.push({
                    name: item.name,
                    passed: false,
                    detail: error instanceof Error ? error.message : String(error)
                });
            }
        }

        return {
            healthy: checks.every(check => check.passed),
            checks
        };
    }

    public async clean(root: string): Promise<void> {
        const result = await this.runner.run({
            command: process.platform === "win32" ? "cargo.exe" : "cargo",
            args: ["clean"],
            cwd: root,
            env: process.env,
            maxOutputCharacters: 500_000,
            onOutput: (_stream, data) => this.output.append(data)
        });

        if (result.exitCode !== 0) {
            throw new Error(`Cargo clean failed with exit code ${result.exitCode}.`);
        }
    }

    public dispose(): void {
        this.monitorTerminal?.dispose();
        this.monitorTerminal = undefined;
        this.closeListener?.dispose();
        this.closeListener = undefined;
    }
}
