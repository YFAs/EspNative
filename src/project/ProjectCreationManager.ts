import * as path from "node:path";
import {
    access,
    mkdir,
    readFile,
    writeFile
} from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";

type ProjectFramework = "esphal" | "espidf";
type ProjectTarget = "esp32s3" | "esp32c3";
type EspHalRuntime = "bare-metal" | "embassy";

interface ProjectSelection {
    readonly framework: ProjectFramework;
    readonly target: ProjectTarget;
    readonly runtime?: EspHalRuntime;
    readonly name: string;
    readonly parentDirectory: string;
}

export class ProjectCreationManager implements vscode.Disposable {
    private readonly disposables: vscode.Disposable[] = [];

    public constructor(
        private readonly runner: ProcessRunner,
        private readonly output: vscode.OutputChannel
    ) {
        this.disposables.push(
            vscode.commands.registerCommand(
                "espNative.createProject",
                async () => {
                    try {
                        await this.createProject();
                    } catch (error) {
                        const message = error instanceof Error
                            ? error.message
                            : String(error);
                        this.output.appendLine(`[PROJECT ERROR] ${message}`);
                        void vscode.window.showErrorMessage(message);
                    }
                }
            )
        );
    }

    private async createProject(): Promise<void> {
        const selection = await this.collectSelection();
        if (!selection) {
            return;
        }

        const destination = path.join(
            selection.parentDirectory,
            selection.name
        );

        let destinationExists = false;
        try {
            await access(destination);
            destinationExists = true;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                throw error;
            }
        }

        if (destinationExists) {
            throw new Error(
                vscode.l10n.t("The destination already exists: {0}", destination)
            );
        }

        if (selection.framework === "esphal") {
            await this.createEspHalProject(selection, destination);
        } else {
            await this.createEspIdfProject(selection, destination);
        }

        await this.writeProjectMetadata(selection, destination);
        await this.writeWorkspaceSettings(selection, destination);

        const open = await vscode.window.showInformationMessage(
            vscode.l10n.t("Project created: {0}", destination),
            vscode.l10n.t("Open Project")
        );

        if (open === vscode.l10n.t("Open Project")) {
            await vscode.commands.executeCommand(
                "vscode.openFolder",
                vscode.Uri.file(destination),
                true
            );
        }
    }

    private async collectSelection(): Promise<ProjectSelection | undefined> {
        const framework = await vscode.window.showQuickPick(
            [
                {
                    label: "ESP-HAL",
                    description: vscode.l10n.t("Rust / no_std"),
                    value: "esphal" as const
                },
                {
                    label: "ESP-IDF",
                    description: vscode.l10n.t("C / C++"),
                    value: "espidf" as const
                }
            ],
            {
                title: vscode.l10n.t("Create ESP Native Project"),
                placeHolder: vscode.l10n.t("Select project framework")
            }
        );

        if (!framework) {
            return undefined;
        }

        const target = await vscode.window.showQuickPick(
            [
                { label: "ESP32-S3", value: "esp32s3" as const },
                { label: "ESP32-C3", value: "esp32c3" as const }
            ],
            {
                title: vscode.l10n.t("Target Chip"),
                placeHolder: vscode.l10n.t("Select the ESP32 target")
            }
        );

        if (!target) {
            return undefined;
        }

        let runtime: EspHalRuntime | undefined;

        if (framework.value === "esphal") {
            const selectedRuntime = await vscode.window.showQuickPick(
                [
                    {
                        label: "Bare-metal",
                        description: vscode.l10n.t("No Embassy executor or RTOS layer"),
                        value: "bare-metal" as const
                    },
                    {
                        label: "Embassy async",
                        description: vscode.l10n.t("Async runtime using esp-rtos Embassy support"),
                        value: "embassy" as const
                    }
                ],
                {
                    title: vscode.l10n.t("ESP-HAL Runtime"),
                    placeHolder: vscode.l10n.t("Select runtime model")
                }
            );

            if (!selectedRuntime) {
                return undefined;
            }

            runtime = selectedRuntime.value;
        } else {
            const confirmed = await vscode.window.showQuickPick(
                [
                    {
                        label: "FreeRTOS",
                        description: vscode.l10n.t("Standard ESP-IDF runtime"),
                        value: true
                    }
                ],
                {
                    title: vscode.l10n.t("ESP-IDF Runtime"),
                    placeHolder: vscode.l10n.t("ESP-IDF uses FreeRTOS")
                }
            );

            if (!confirmed) {
                return undefined;
            }
        }

        const name = await vscode.window.showInputBox({
            title: vscode.l10n.t("Project Name"),
            prompt: vscode.l10n.t("Use letters, numbers, underscores or hyphens; start with a letter."),
            placeHolder: "my_esp_project",
            validateInput: value => {
                const trimmed = value.trim();
                return /^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(trimmed)
                    ? undefined
                    : vscode.l10n.t("Enter 1–48 characters, starting with a letter.");
            }
        });

        if (name === undefined) {
            return undefined;
        }

        const folders = await vscode.window.showOpenDialog({
            title: vscode.l10n.t("Select Parent Directory"),
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            openLabel: vscode.l10n.t("Create Project Here")
        });

        if (!folders?.[0]) {
            return undefined;
        }

        return {
            framework: framework.value,
            target: target.value,
            runtime,
            name: name.trim(),
            parentDirectory: folders[0].fsPath
        };
    }

    private async writeProjectMetadata(
        selection: ProjectSelection,
        destination: string
    ): Promise<void> {
        const metadataDirectory = path.join(destination, ".esp-native");
        await mkdir(metadataDirectory, { recursive: true });
        await writeFile(
            path.join(metadataDirectory, "project.json"),
            JSON.stringify({
                schemaVersion: 1,
                framework: selection.framework,
                target: selection.target,
                runtime: selection.runtime ??
                    (selection.framework === "espidf" ? "freertos" : undefined)
            }, null, 2) + "\n",
            "utf8"
        );
    }

    private async writeWorkspaceSettings(
        selection: ProjectSelection,
        destination: string
    ): Promise<void> {
        const vscodeDirectory = path.join(destination, ".vscode");
        await mkdir(vscodeDirectory, { recursive: true });
        const settingsPath = path.join(vscodeDirectory, "settings.json");
        let settings: Record<string, unknown> = {};
        try {
            settings = JSON.parse(await readFile(settingsPath, "utf8")) as Record<string, unknown>;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                throw new Error(vscode.l10n.t("Existing .vscode/settings.json is invalid JSON; refusing to overwrite it."));
            }
        }

        settings["espNative.framework"] = selection.framework;
        settings["espNative.target"] = selection.target;

        if (selection.framework === "esphal") {
            const target = selection.target === "esp32s3"
                ? "xtensa-esp32s3-none-elf"
                : "riscv32imc-unknown-none-elf";
            const toolchain = selection.target === "esp32s3" ? "esp" : "stable";
            settings["rust-analyzer.cargo.target"] = target;
            settings["rust-analyzer.cargo.targetDir"] =
                settings["rust-analyzer.cargo.targetDir"] || "target/rust-analyzer";

            const currentExtraEnv = settings["rust-analyzer.cargo.extraEnv"];
            const extraEnv = currentExtraEnv &&
                typeof currentExtraEnv === "object" &&
                !Array.isArray(currentExtraEnv)
                ? { ...(currentExtraEnv as Record<string, unknown>) }
                : {};
            extraEnv["RUSTUP_TOOLCHAIN"] = toolchain;
            settings["rust-analyzer.cargo.extraEnv"] = extraEnv;
        }

        await writeFile(
            settingsPath,
            JSON.stringify(settings, null, 2) + "\n",
            "utf8"
        );
    }

    private async resolveEspGenerate(): Promise<string> {
        const cargoHome = process.env.CARGO_HOME ||
            path.join(process.env.USERPROFILE || process.cwd(), ".cargo");
        const executable = path.join(
            cargoHome,
            "bin",
            process.platform === "win32" ? "esp-generate.exe" : "esp-generate"
        );

        try {
            await access(executable);
            return executable;
        } catch {
            // Install the project generator on first ESP-HAL project creation.
        }

        const install = await vscode.window.showWarningMessage(
            vscode.l10n.t("ESP-HAL project generation requires esp-generate. Install it now with Cargo?"),
            { modal: true },
            vscode.l10n.t("Install and Continue")
        );

        if (install !== vscode.l10n.t("Install and Continue")) {
            throw new Error(vscode.l10n.t("ESP-HAL project creation cancelled: esp-generate is not installed."));
        }

        this.output.appendLine("[RUST SETUP] Installing esp-generate with Cargo.");
        const cargo = process.platform === "win32" ? "cargo.exe" : "cargo";
        const result = await this.runner.run({
            command: cargo,
            args: ["install", "esp-generate", "--locked"],
            cwd: process.env.USERPROFILE || process.cwd(),
            env: process.env,
            maxOutputCharacters: 1_000_000,
            onOutput: (_stream, data) => this.output.append(data)
        });

        if (result.exitCode !== 0) {
            throw new Error(vscode.l10n.t("Installing esp-generate failed. See Output: ESP Native."));
        }

        try {
            await access(executable);
        } catch {
            throw new Error(
                vscode.l10n.t("Cargo reported success, but esp-generate was not found at: {0}", executable)
            );
        }

        return executable;
    }

    private async createEspHalProject(
        selection: ProjectSelection,
        destination: string
    ): Promise<void> {
        const generator = await this.resolveEspGenerate();
        const args = [
            "--headless",
            "--option",
            selection.target
        ];

        if (selection.runtime === "embassy") {
            args.push("--option", "embassy");
        }

        args.push(selection.name);

        this.output.appendLine(
            `[PROJECT] Generating ESP-HAL project (${selection.target}, ${selection.runtime}).`
        );
        this.output.appendLine(
            `> ${generator} ${args.join(" ")}`
        );

        const result = await this.runner.run({
            command: generator,
            args,
            cwd: selection.parentDirectory,
            env: process.env,
            maxOutputCharacters: 500_000,
            onOutput: (_stream, data) => this.output.append(data)
        });

        if (result.exitCode !== 0) {
            throw new Error(
                vscode.l10n.t("ESP-HAL project generation failed. Check Output: ESP Native.")
            );
        }

        try {
            await access(path.join(destination, "Cargo.toml"));
        } catch {
            throw new Error(
                vscode.l10n.t("esp-generate completed but the expected Cargo.toml was not found.")
            );
        }
    }

    private async createEspIdfProject(
        selection: ProjectSelection,
        destination: string
    ): Promise<void> {
        this.output.appendLine(
            `[PROJECT] Creating ESP-IDF project (${selection.target}, FreeRTOS).`
        );

        await mkdir(path.join(destination, "main"), {
            recursive: true
        });

        await writeFile(
            path.join(destination, "CMakeLists.txt"),
            [
                "cmake_minimum_required(VERSION 3.16)",
                "",
                "include($ENV{IDF_PATH}/tools/cmake/project.cmake)",
                `project(${selection.name})`,
                ""
            ].join("\n"),
            "utf8"
        );

        await writeFile(
            path.join(destination, "main", "CMakeLists.txt"),
            [
                'idf_component_register(SRCS "main.c"',
                '                       INCLUDE_DIRS ".")',
                ""
            ].join("\n"),
            "utf8"
        );

        await writeFile(
            path.join(destination, "main", "main.c"),
            [
                '#include "freertos/FreeRTOS.h"',
                '#include "freertos/task.h"',
                '#include "esp_log.h"',
                "",
                'static const char *TAG = "app";',
                "",
                "void app_main(void)",
                "{",
                '    ESP_LOGI(TAG, "ESP Native ESP-IDF project is running.");',
                "    while (1) {",
                "        vTaskDelay(pdMS_TO_TICKS(1000));",
                "    }",
                "}",
                ""
            ].join("\n"),
            "utf8"
        );

        await writeFile(
            path.join(destination, "README.md"),
            [
                `# ${selection.name}`,
                "",
                `- Framework: ESP-IDF`,
                `- Target: ${selection.target}`,
                "- Runtime: FreeRTOS",
                "",
                "## Build",
                "",
                "Open this folder in ESP Native, select the target if needed, then run Build.",
                ""
            ].join("\n"),
            "utf8"
        );

        await mkdir(path.join(destination, ".vscode"), {
            recursive: true
        });

        await writeFile(
            path.join(destination, ".vscode", "settings.json"),
            JSON.stringify({
                "espNative.target": selection.target
            }, null, 2) + "\n",
            "utf8"
        );

        await writeFile(
            path.join(destination, ".gitignore"),
            [
                "build/",
                "sdkconfig",
                "sdkconfig.old",
                ".esp-native/",
                ""
            ].join("\n"),
            "utf8"
        );
    }

    public dispose(): void {
        for (const disposable of this.disposables) {
            disposable.dispose();
        }
        this.disposables.length = 0;
    }
}
