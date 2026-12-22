
import * as path from "node:path";
import { access, readFile, readdir } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import { SecurityValidator } from "../core/SecurityValidator";
import type { EspIdfInfo } from "../types/environment";

export class EspIdfManager {
    public constructor(private readonly runner: ProcessRunner) {}

    public async validateInstallation(
        idfPath: string,
        toolsPath: string
    ): Promise<EspIdfInfo> {
        const root = path.resolve(idfPath);
        const tools = path.join(root, "tools", "idf_tools.py");
        const metadata = path.join(root, "tools", "tools.json");
        const versionFile = path.join(
            root,
            "tools",
            "cmake",
            "version.cmake"
        );

        await Promise.all([
            access(tools),
            access(metadata),
            access(versionFile)
        ]);

        const versionText = await readFile(versionFile, "utf8");

        const major = versionText.match(
            /set\s*\(\s*IDF_VERSION_MAJOR\s+(\d+)\s*\)/i
        )?.[1];

        const minor = versionText.match(
            /set\s*\(\s*IDF_VERSION_MINOR\s+(\d+)\s*\)/i
        )?.[1];

        const patch = versionText.match(
            /set\s*\(\s*IDF_VERSION_PATCH\s+(\d+)\s*\)/i
        )?.[1];

        if (!major || !minor || !patch) {
            throw new Error(
                "Could not read ESP-IDF version from tools/cmake/version.cmake."
            );
        }

        const version = `${major}.${minor}.${patch}`;

        if (version !== "6.1.1") {
            throw new Error(
                `Expected ESP-IDF 6.1.1; found ${version}.`
            );
        }

        const constraintsPath = path.join(
            path.resolve(toolsPath),
            "espidf.constraints.v6.1.txt"
        );

        return {
            path: root,
            version,
            toolsScript: tools,
            constraintsPath
        };
    }

    public async validateConstraints(idf: EspIdfInfo): Promise<void> {
        const content = await readFile(idf.constraintsPath, "utf8")
            .catch(() => "");

        if (!content.trim()) {
            throw new Error(
                `ESP-IDF constraints file is missing or empty: ${idf.constraintsPath}`
            );
        }
    }

    public async installPythonEnvironment(
        idf: EspIdfInfo,
        basePython: string,
        toolsPath: string,
        pythonEnvPath: string,
        token?: vscode.CancellationToken
    ): Promise<void> {
        const pypi = SecurityValidator.validateOfficialHttpsUrl(
            "https://dl.espressif.com/pypi"
        ).toString();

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
            args: [
                idf.toolsScript,
                "--non-interactive",
                "install-python-env",
                "--features=core",
                `--extra-wheels-url=${pypi}`
            ],
            cwd: idf.path,
            env,
            cancellationToken: token,
            maxOutputCharacters: 500_000
        });

        if (result.exitCode !== 0) {
            throw new Error(
                `ESP-IDF Python environment setup failed:\n${result.stderr}\n${result.stdout}`
            );
        }
    }

    public async installTools(
        idf: EspIdfInfo,
        python: string,
        toolsPath: string,
        token?: vscode.CancellationToken
    ): Promise<void> {
        const result = await this.runner.run({
            command: python,
            args: [
                idf.toolsScript,
                "--non-interactive",
                "install",
                "--targets=esp32s3,esp32c3",
                "xtensa-esp-elf",
                "riscv32-esp-elf",
                "cmake",
                "ninja",
                "esp-rom-elfs",
                "idf-exe"
            ],
            cwd: idf.path,
            env: {
                ...process.env,
                IDF_PATH: idf.path,
                IDF_TOOLS_PATH: toolsPath
            },
            cancellationToken: token,
            maxOutputCharacters: 500_000
        });

        if (result.exitCode !== 0) {
            throw new Error(
                `ESP-IDF tool installation failed:\n${result.stderr}\n${result.stdout}`
            );
        }
    }

    private async findToolDirectory(
        toolsPath: string,
        toolName: string,
        binDirectory: string
    ): Promise<string> {
        const parent = path.join(toolsPath, "tools", toolName);

        const entries = await readdir(parent, {
            withFileTypes: true
        });

        const versions = entries
            .filter(entry => entry.isDirectory())
            .map(entry => entry.name)
            .sort()
            .reverse();

        for (const version of versions) {
            const candidate = path.join(
                parent,
                version,
                binDirectory
            );

            try {
                await access(candidate);
                return candidate;
            } catch {
                continue;
            }
        }

        throw new Error(
            `Installed tool directory not found: ${toolName}`
        );
    }


public async createExportEnvironment(
    idf: EspIdfInfo,
    toolsPath: string,
    pythonEnvPath: string,
    token?: vscode.CancellationToken
): Promise<NodeJS.ProcessEnv> {
    if (token?.isCancellationRequested) {
        throw new Error("Environment setup cancelled.");
    }

    const isWindows = process.platform === "win32";

    const pythonDirectory = path.join(
        pythonEnvPath,
        isWindows ? "Scripts" : "bin"
    );

    const [
        xtensaDirectory,
        riscvDirectory,
        cmakeDirectory,
        ninjaDirectory,
        idfExeDirectory,
        espRomElfDirectory
    ] = await Promise.all([
        this.findToolDirectory(
            toolsPath,
            "xtensa-esp-elf",
            path.join("xtensa-esp-elf", "bin")
        ),
        this.findToolDirectory(
            toolsPath,
            "riscv32-esp-elf",
            path.join("riscv32-esp-elf", "bin")
        ),
        this.findToolDirectory(
            toolsPath,
            "cmake",
            "bin"
        ),
        this.findToolDirectory(
            toolsPath,
            "ninja",
            ""
        ),
        this.findToolDirectory(
            toolsPath,
            "idf-exe",
            ""
        ),
        this.findToolDirectory(
            toolsPath,
            "esp-rom-elfs",
            ""
        )
    ]);

    // ESP32-S3 ROM ELF dosyasının varlığını doğrula.
    const esp32s3RomElf = path.join(
        espRomElfDirectory,
        "esp32s3_rev0_rom.elf"
    );

    try {
        await access(esp32s3RomElf);
    } catch {
        throw new Error(
            `ESP32-S3 ROM ELF file not found: ${esp32s3RomElf}`
        );
    }

    const existingPath = process.env.PATH ?? "";

    const pathEntries = [
        pythonDirectory,
        xtensaDirectory,
        riscvDirectory,
        cmakeDirectory,
        ninjaDirectory,
        idfExeDirectory,
        existingPath
    ];

    const exported: NodeJS.ProcessEnv = {
        ...process.env,
        IDF_PATH: idf.path,
        IDF_TOOLS_PATH: toolsPath,
        IDF_PYTHON_ENV_PATH: pythonEnvPath,
        ESP_ROM_ELF_DIR: espRomElfDirectory,
        PATH: pathEntries.join(path.delimiter),
        ESP_IDF_VERSION: idf.version
    };

    return exported;
}

}
