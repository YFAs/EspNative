import * as path from "node:path";
import { access, readFile, readdir } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import type { PythonInfo } from "../types/environment";

export class PythonManager {
    public constructor(private readonly runner: ProcessRunner) {}

    private async exists(file: string): Promise<boolean> {
        try { await access(file); return true; } catch { return false; }
    }

    private async candidates(configured?: string): Promise<string[]> {
        const values: string[] = [];
        if (configured) {
            const resolved = path.resolve(configured);
            values.push(resolved);
            const cfg = path.join(path.dirname(resolved), "pyvenv.cfg");
            if (await this.exists(cfg)) {
                try {
                    const content = await readFile(cfg, "utf8");
                    const home = content.match(/^home\s*=\s*(.+)$/mi)?.[1]?.trim();
                    if (home) values.push(path.join(home, "python.exe"));
                } catch { /* best-effort candidate discovery */ }
            }
        }

        if (process.platform === "win32") {
            const local = process.env.LOCALAPPDATA ?? "";
            const roots = [
                path.join(local, "Programs", "Python"),
                path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Python"),
                "C:\\Python"
            ];
            for (const root of roots) {
                try {
                    const entries = await readdir(root, { withFileTypes: true });
                    for (const entry of entries) {
                        if (!entry.isDirectory() || !/^Python\d+/i.test(entry.name)) continue;
                        values.push(path.join(root, entry.name, "python.exe"));
                    }
                } catch { /* optional Python installation root */ }
            }

            const launcher = await this.runner.run({
                command: "py",
                args: ["-0p"],
                cwd: process.env.USERPROFILE ?? process.cwd(),
                env: { ...process.env },
                maxOutputCharacters: 20000
            }).catch(() => undefined);
            if (launcher?.exitCode === 0) {
                const matches = launcher.stdout.match(/[A-Za-z]:\\[^\r\n]*?python(?:w)?\.exe/gi) ?? [];
                values.push(...matches);
            }
        } else {
            values.push("/usr/bin/python3", "/usr/local/bin/python3", "/opt/homebrew/bin/python3");
        }
        return [...new Set(values.map(value => path.resolve(value)))];
    }

    public async discover(configured?: string,
        token?: vscode.CancellationToken): Promise<PythonInfo> {
        for (const candidate of await this.candidates(configured)) {
            if (!path.isAbsolute(candidate) ||
                (process.platform === "win32" && candidate.toLowerCase().includes("\\windowsapps\\"))) {
                continue;
            }
            if (!(await this.exists(candidate))) continue;

            const result = await this.runner.run({
                command: candidate,
                args: ["-c", "import sys,json; print(json.dumps(list(sys.version_info[:3])))"],
                cwd: path.dirname(candidate),
                env: { ...process.env },
                cancellationToken: token,
                maxOutputCharacters: 4096
            }).catch(() => undefined);

            if (!result || result.exitCode !== 0) continue;
            try {
                const version = JSON.parse(result.stdout.trim()) as number[];
                if (version[0] === 3 && Number.isInteger(version[1]) && version[1] >= 8) {
                    return {
                        executable: candidate,
                        major: version[0],
                        minor: version[1],
                        patch: version[2],
                        version: version.join(".")
                    };
                }
            } catch { /* try next candidate */ }
        }
        throw new Error("A supported Python 3 installation was not found. Choose one in the Environment Tools Marketplace or configure espNative.pythonPath.");
    }

    public getVenvPythonPath(venvPath: string): string {
        return process.platform === "win32"
            ? path.join(venvPath, "Scripts", "python.exe")
            : path.join(venvPath, "bin", "python");
    }

    public async validateVenv(venvPath: string,
        token?: vscode.CancellationToken): Promise<boolean> {
        const python = this.getVenvPythonPath(venvPath);
        if (!(await this.exists(python))) return false;
        const result = await this.runner.run({
            command: python,
            args: ["-m", "pip", "--version"],
            cwd: venvPath,
            env: { ...process.env },
            cancellationToken: token,
            maxOutputCharacters: 4096
        }).catch(() => undefined);
        return !!result && result.exitCode === 0;
    }

    public async createVenv(basePython: string, venvPath: string,
        token?: vscode.CancellationToken): Promise<void> {
        const result = await this.runner.run({
            command: basePython,
            args: ["-m", "venv", venvPath],
            cwd: path.dirname(venvPath),
            env: { ...process.env },
            cancellationToken: token,
            maxOutputCharacters: 100_000
        });
        if (result.exitCode !== 0) {
            throw new Error("Python virtual environment creation failed:\n" + result.stderr);
        }
        if (!(await this.validateVenv(venvPath, token))) {
            throw new Error("Created Python environment failed validation.");
        }
    }

    public async confirmVenvRecreation(): Promise<boolean> {
        const answer = await vscode.window.showWarningMessage(
            "The configured ESP-IDF Python environment is incomplete or broken. Recreate it?",
            { modal: true },
            "Recreate Environment"
        );
        return answer === "Recreate Environment";
    }
}