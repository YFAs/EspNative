#!/usr/bin/env node
import { spawn } from "node:child_process";
import * as path from "node:path";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

type Framework = "esphal" | "espidf";
type Target = "esp32s3" | "esp32c3";
type Runtime = "bare-metal" | "embassy" | "freertos";

interface Options {
    framework?: Framework;
    target?: Target;
    runtime?: Runtime;
    name?: string;
    output?: string;
}

function parseArguments(args: string[]): Options {
    if (args[0] !== "create" || !args[1]) {
        throw new Error(
            "Usage: espnative create <esphal|espidf> [--target esp32s3|esp32c3] [--runtime bare-metal|embassy] [--name NAME] [--output DIRECTORY]"
        );
    }

    if (args[1] !== "esphal" && args[1] !== "espidf") {
        throw new Error("Framework must be 'esphal' or 'espidf'.");
    }

    const options: Options = { framework: args[1] };
    for (let index = 2; index < args.length; index++) {
        const key = args[index];
        const value = args[index + 1];
        if (!value || value.startsWith("--")) {
            throw new Error(`Missing value for ${key}.`);
        }

        switch (key) {
            case "--target":
                if (value !== "esp32s3" && value !== "esp32c3") {
                    throw new Error("Target must be esp32s3 or esp32c3.");
                }
                options.target = value;
                break;
            case "--runtime":
                if (value !== "bare-metal" && value !== "embassy" && value !== "freertos") {
                    throw new Error("Runtime must be bare-metal, embassy or freertos.");
                }
                options.runtime = value;
                break;
            case "--name":
                options.name = value;
                break;
            case "--output":
                options.output = value;
                break;
            default:
                throw new Error(`Unknown option: ${key}`);
        }
        index++;
    }

    return options;
}

async function ask(question: string, fallback?: string): Promise<string> {
    if (!stdin.isTTY) {
        if (fallback) return fallback;
        throw new Error(`Missing required value: ${question}`);
    }
    const terminal = createInterface({ input: stdin, output: stdout });
    try {
        const answer = (await terminal.question(
            fallback ? `${question} [${fallback}]: ` : `${question}: `
        )).trim();
        return answer || fallback || "";
    } finally {
        terminal.close();
    }
}

function run(command: string, args: string[], cwd: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            cwd,
            env: process.env,
            shell: false,
            stdio: "inherit",
            windowsHide: false
        });
        child.once("error", reject);
        child.once("close", code => {
            if (code === 0) resolve();
            else reject(new Error(`${command} exited with code ${code ?? 1}.`));
        });
    });
}

function validateName(name: string): string {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(name)) {
        throw new Error("Project name must be 1–48 characters, start with a letter, and contain only letters, numbers, '_' or '-'.");
    }
    return name;
}

async function writeMetadata(
    destination: string,
    framework: Framework,
    target: Target,
    runtime: Runtime
): Promise<void> {
    const directory = path.join(destination, ".esp-native");
    await mkdir(directory, { recursive: true });
    await writeFile(
        path.join(directory, "project.json"),
        JSON.stringify({
            schemaVersion: 1,
            framework,
            target,
            runtime
        }, null, 2) + "\n",
        "utf8"
    );

    const vscodeDirectory = path.join(destination, ".vscode");
    await mkdir(vscodeDirectory, { recursive: true });
    const settingsPath = path.join(vscodeDirectory, "settings.json");
    let settings: Record<string, unknown> = {};
    try {
        settings = JSON.parse(await readFile(settingsPath, "utf8")) as Record<string, unknown>;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw new Error("Existing .vscode/settings.json is invalid JSON; refusing to overwrite it.");
        }
    }
    settings["espNative.framework"] = framework;
    settings["espNative.target"] = target;
    await writeFile(
        settingsPath,
        JSON.stringify(settings, null, 2) + "\n",
        "utf8"
    );
}

async function createEspIdfProject(
    destination: string,
    name: string,
    target: Target
): Promise<void> {
    await mkdir(path.join(destination, "main"), { recursive: true });
    await mkdir(path.join(destination, ".vscode"), { recursive: true });

    await writeFile(
        path.join(destination, "CMakeLists.txt"),
        [
            "cmake_minimum_required(VERSION 3.16)",
            "",
            "include($ENV{IDF_PATH}/tools/cmake/project.cmake)",
            `project(${name})`,
            ""
        ].join("\n"),
        "utf8"
    );

    await writeFile(
        path.join(destination, "main", "CMakeLists.txt"),
        'idf_component_register(SRCS "main.c" INCLUDE_DIRS ".")\n',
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

    const settingsPath = path.join(destination, ".vscode", "settings.json");
    let settings: Record<string, unknown> = {};
    try {
        settings = JSON.parse(await readFile(settingsPath, "utf8")) as Record<string, unknown>;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw new Error("Existing .vscode/settings.json is invalid JSON; refusing to overwrite it.");
        }
    }
    settings["espNative.framework"] = "espidf";
    settings["espNative.target"] = target;
    await writeFile(
        settingsPath,
        JSON.stringify(settings, null, 2) + "\n",
        "utf8"
    );

    await writeFile(
        path.join(destination, ".gitignore"),
        "build/\nsdkconfig\nsdkconfig.old\n.esp-native/\n",
        "utf8"
    );
    await writeMetadata(destination, "espidf", target, "freertos");
}

async function main(): Promise<void> {
    const options = parseArguments(process.argv.slice(2));
    const framework = options.framework!;
    const target = options.target ??
        (await ask("Target (esp32s3/esp32c3)", "esp32s3")) as Target;

    if (target !== "esp32s3" && target !== "esp32c3") {
        throw new Error("Target must be esp32s3 or esp32c3.");
    }

    let runtime: Runtime;
    if (framework === "esphal") {
        runtime = options.runtime ??
            (await ask("Runtime (bare-metal/embassy)", "bare-metal")) as Runtime;
        if (runtime !== "bare-metal" && runtime !== "embassy") {
            throw new Error("ESP-HAL supports bare-metal or embassy runtime selection.");
        }
    } else {
        if (options.runtime && options.runtime !== "freertos") {
            throw new Error("ESP-IDF uses FreeRTOS; Embassy is not an ESP-IDF runtime option.");
        }
        runtime = "freertos";
    }

    const name = validateName(
        options.name ?? await ask("Project name")
    );
    const parent = path.resolve(
        options.output ?? await ask("Parent directory", process.cwd())
    );
    await access(parent);

    const destination = path.join(parent, name);
    try {
        await access(destination);
        throw new Error(`Destination already exists: ${destination}`);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    if (framework === "esphal") {
        const args = ["--headless", "--option", target];
        if (runtime === "embassy") args.push("--option", "embassy");
        args.push(name);

        console.log(`Creating ESP-HAL ${target} project (${runtime})...`);
        await run(
            process.platform === "win32" ? "esp-generate.exe" : "esp-generate",
            args,
            parent
        );
        await access(path.join(destination, "Cargo.toml"));
        await writeMetadata(destination, framework, target, runtime);
    } else {
        console.log(`Creating ESP-IDF ${target} project (FreeRTOS)...`);
        await createEspIdfProject(destination, name, target);
    }

    console.log(`Project created: ${destination}`);
}

main().catch(error => {
    console.error(`[espnative] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
});
