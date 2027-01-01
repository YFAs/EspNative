import * as path from "node:path";
import { access, readFile, readdir } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import { SecurityValidator } from "../core/SecurityValidator";
import type { EspIdfInfo } from "../types/environment";

interface IdfToolDefinition {
    readonly name: string;
    readonly export_paths?: readonly (readonly string[])[];
    readonly export_vars?: Readonly<Record<string, string>>;
    readonly versions?: readonly {
        readonly name: string;
        readonly [platform: string]: unknown;
    }[];
}

export class EspIdfManager {
    public constructor(private readonly runner: ProcessRunner) {}

    public async validateInstallation(
        idfPath: string,
        toolsPath: string
    ): Promise<EspIdfInfo> {
        const root = path.resolve(idfPath);
        const tools = path.join(root, "tools", "idf_tools.py");
        const metadata = path.join(root, "tools", "tools.json");
        const versionFile = path.join(root, "tools", "cmake", "version.cmake");

        await Promise.all([access(tools), access(metadata), access(versionFile)]);
        const versionText = await readFile(versionFile, "utf8");
        const major = versionText.match(/set\s*\(\s*IDF_VERSION_MAJOR\s+(\d+)\s*\)/i)?.[1];
        const minor = versionText.match(/set\s*\(\s*IDF_VERSION_MINOR\s+(\d+)\s*\)/i)?.[1];
        const patch = versionText.match(/set\s*\(\s*IDF_VERSION_PATCH\s+(\d+)\s*\)/i)?.[1];

        if (!major || !minor || !patch) {
            throw new Error("Could not read ESP-IDF version from tools/cmake/version.cmake.");
        }

        const version = major + "." + minor + "." + patch;
        return {
            path: root,
            version,
            toolsScript: tools,
            constraintsPath: path.join(
                path.resolve(toolsPath),
                "espidf.constraints.v" + major + "." + minor + ".txt"
            )
        };
    }

    public async validateConstraints(idf: EspIdfInfo): Promise<void> {
        const content = await readFile(idf.constraintsPath, "utf8").catch(() => "");
        if (!content.trim()) {
            throw new Error("ESP-IDF constraints file is missing or empty: " + idf.constraintsPath);
        }
    }

    public async installPythonEnvironment(
        idf: EspIdfInfo,
        basePython: string,
        toolsPath: string,
        pythonEnvPath: string,
        token?: vscode.CancellationToken
    ): Promise<void> {
        const pypi = SecurityValidator.validateOfficialHttpsUrl("https://dl.espressif.com/pypi").toString();
        const env: NodeJS.ProcessEnv = {
            ...process.env,
            IDF_PATH: idf.path,
            IDF_TOOLS_PATH: toolsPath,
            IDF_PYTHON_ENV_PATH: pythonEnvPath,
            IDF_PYTHON_CHECK_CONSTRAINTS: "1",
            PIP_USER: "no",
            PIP_INDEX_URL: "https://pypi.org/simple"
        };
        const result = await this.runner.run({
            command: basePython,
            args: [idf.toolsScript, "--non-interactive", "install-python-env", "--features=core", "--extra-wheels-url=" + pypi],
            cwd: idf.path,
            env,
            cancellationToken: token,
            maxOutputCharacters: 500_000
        });
        if (result.exitCode !== 0) {
            throw new Error("ESP-IDF Python environment setup failed:\n" + result.stderr + "\n" + result.stdout);
        }
    }

    public async installTools(
        idf: EspIdfInfo,
        python: string,
        toolsPath: string,
        token?: vscode.CancellationToken,
        selectedVersions: Readonly<Record<string, string>> = {},
        targets: readonly string[] = ["esp32s3", "esp32c3"]
    ): Promise<void> {
        const required = [
            "xtensa-esp-elf", "riscv32-esp-elf", "cmake", "ninja",
            "esp-rom-elfs", "idf-exe"
        ];
        const requested = new Set(required);
        for (const name of Object.keys(selectedVersions)) requested.add(name);
        const toolArguments = [...requested].map(name =>
            selectedVersions[name] ? name + "@" + selectedVersions[name] : name
        );
        const result = await this.runner.run({
            command: python,
            args: [idf.toolsScript, "--non-interactive", "install", "--targets=" + targets.join(","), ...toolArguments],
            cwd: idf.path,
            env: { ...process.env, IDF_PATH: idf.path, IDF_TOOLS_PATH: toolsPath },
            cancellationToken: token,
            maxOutputCharacters: 500_000
        });
        if (result.exitCode !== 0) {
            throw new Error("ESP-IDF tool installation failed:\n" + result.stderr + "\n" + result.stdout);
        }
    }

    private async findToolDirectory(
        toolsPath: string,
        toolName: string,
        binDirectory: string
    ): Promise<string> {
        const parent = path.join(toolsPath, "tools", toolName);
        const entries = await readdir(parent, { withFileTypes: true });
        const versions = entries
            .filter(entry => entry.isDirectory())
            .map(entry => entry.name)
            .sort()
            .reverse();
        for (const version of versions) {
            const candidate = path.join(parent, version, binDirectory);
            try { await access(candidate); return candidate; } catch { /* next version */ }
        }
        throw new Error("Installed tool directory not found: " + toolName);
    }

    private async getSelectedToolExports(
        idf: EspIdfInfo,
        toolsPath: string,
        selectedVersions: Readonly<Record<string, string>>
    ): Promise<{ paths: string[]; variables: NodeJS.ProcessEnv }> {
        const manifestPath = path.join(idf.path, "tools", "tools.json");
        const parsed = JSON.parse(await readFile(manifestPath, "utf8")) as { tools?: IdfToolDefinition[] };
        if (!Array.isArray(parsed.tools)) throw new Error("ESP-IDF tools.json is invalid.");
        const byName = new Map(parsed.tools.map(tool => [tool.name, tool]));
        const paths: string[] = [];
        const variables: NodeJS.ProcessEnv = {};

        for (const [name, version] of Object.entries(selectedVersions)) {
            const tool = byName.get(name);
            if (!tool || !Array.isArray(tool.versions) ||
                !tool.versions.some(candidate => candidate.name === version)) {
                throw new Error("Selected tool version is not defined by this ESP-IDF release: " + name + "@" + version);
            }
            const root = path.resolve(toolsPath, "tools", name, version);
            const relativeRoot = path.relative(path.resolve(toolsPath, "tools"), root);
            if (relativeRoot.startsWith("..") || path.isAbsolute(relativeRoot)) {
                throw new Error("Invalid ESP-IDF tool installation path.");
            }

            for (const exportPath of tool.export_paths ?? []) {
                const candidate = path.resolve(root, ...exportPath);
                const relative = path.relative(root, candidate);
                if (relative.startsWith("..") || path.isAbsolute(relative)) {
                    throw new Error("ESP-IDF tool export path escapes its installation directory: " + name);
                }
                await access(candidate);
                paths.push(candidate);
            }

            for (const [key, value] of Object.entries(tool.export_vars ?? {})) {
                variables[key] = value.replace(/\\$\\{TOOL_PATH\\}/g, root);
            }
        }
        return { paths, variables };
    }

    public async createExportEnvironment(
        idf: EspIdfInfo,
        toolsPath: string,
        pythonEnvPath: string,
        token?: vscode.CancellationToken,
        selectedVersions: Readonly<Record<string, string>> = {}
    ): Promise<NodeJS.ProcessEnv> {
        if (token?.isCancellationRequested) throw new Error("Environment setup cancelled.");
        const isWindows = process.platform === "win32";
        const pythonDirectory = path.join(pythonEnvPath, isWindows ? "Scripts" : "bin");
        const [
            xtensaDirectory, riscvDirectory, cmakeDirectory,
            ninjaDirectory, idfExeDirectory, espRomElfDirectory
        ] = await Promise.all([
            this.findToolDirectory(toolsPath, "xtensa-esp-elf", path.join("xtensa-esp-elf", "bin")),
            this.findToolDirectory(toolsPath, "riscv32-esp-elf", path.join("riscv32-esp-elf", "bin")),
            this.findToolDirectory(toolsPath, "cmake", "bin"),
            this.findToolDirectory(toolsPath, "ninja", ""),
            this.findToolDirectory(toolsPath, "idf-exe", ""),
            this.findToolDirectory(toolsPath, "esp-rom-elfs", "")
        ]);

        const esp32s3RomElf = path.join(espRomElfDirectory, "esp32s3_rev0_rom.elf");
        await access(esp32s3RomElf).catch(() => {
            throw new Error("ESP32-S3 ROM ELF file not found: " + esp32s3RomElf);
        });

        const selectedExports = await this.getSelectedToolExports(idf, toolsPath, selectedVersions);
        const pathEntries = [
            pythonDirectory,
            ...selectedExports.paths,
            xtensaDirectory,
            riscvDirectory,
            cmakeDirectory,
            ninjaDirectory,
            idfExeDirectory,
            path.join(idf.path, "tools"),
            process.env.PATH ?? ""
        ];
        return {
            ...process.env,
            ...selectedExports.variables,
            IDF_PATH: idf.path,
            IDF_TOOLS_PATH: toolsPath,
            IDF_PYTHON_ENV_PATH: pythonEnvPath,
            ESP_ROM_ELF_DIR: espRomElfDirectory,
            PATH: [...new Set(pathEntries)].filter(Boolean).join(path.delimiter),
            ESP_IDF_VERSION: idf.version
        };
    }
}