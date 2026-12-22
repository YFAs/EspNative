
import * as path from "node:path";
import { access } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import type {
    DoctorCheck,
    DoctorReport,
    EnvironmentPaths,
    EspIdfInfo
} from "../types/environment";

export class DoctorManager {
    public constructor(private readonly runner: ProcessRunner) {}

    private async findExecutable(
        executable: string,
        env: NodeJS.ProcessEnv
    ): Promise<string | undefined> {
        const pathValue = env.PATH ?? "";
        const directories = pathValue.split(path.delimiter);

        const extensions = process.platform === "win32"
            ? [".exe", ".cmd", ".bat", ""]
            : [""];

        for (const directory of directories) {
            if (!directory) continue;

            for (const extension of extensions) {
                const candidate = path.join(
                    directory,
                    `${executable}${extension}`
                );

                try {
                    await access(candidate);
                    return candidate;
                } catch {
                    continue;
                }
            }
        }

        return undefined;
    }

    public async run(
        idf: EspIdfInfo,
        paths: EnvironmentPaths,
        env: NodeJS.ProcessEnv,
        token?: vscode.CancellationToken
    ): Promise<DoctorReport> {
        const checks: DoctorCheck[] = [];

        const add = (
            name: string,
            passed: boolean,
            detail: string,
            severity: DoctorCheck["severity"] = "error"
        ): void => {
            checks.push({ name, passed, detail, severity });
        };

        const python = process.platform === "win32"
            ? path.join(paths.pythonEnvPath, "Scripts", "python.exe")
            : path.join(paths.pythonEnvPath, "bin", "python");

        const pythonCheck = await this.runner.run({
            command: python,
            args: ["--version"],
            cwd: idf.path,
            env,
            cancellationToken: token,
            maxOutputCharacters: 4096
        }).catch(error => ({
            exitCode: 1,
            stdout: "",
            stderr: String(error)
        }));

        add(
            "ESP-IDF Python",
            pythonCheck.exitCode === 0,
            pythonCheck.stdout.trim() || pythonCheck.stderr.trim()
        );

        const dependencies = await this.runner.run({
            command: python,
            args: [idf.toolsScript, "check-python-dependencies"],
            cwd: idf.path,
            env,
            cancellationToken: token,
            maxOutputCharacters: 100_000
        }).catch(error => ({
            exitCode: 1,
            stdout: "",
            stderr: String(error)
        }));

        add(
            "Python dependencies",
            dependencies.exitCode === 0,
            dependencies.exitCode === 0
                ? "ESP-IDF Python dependencies satisfied."
                : dependencies.stderr || dependencies.stdout
        );

        const requiredCompilers = [
            "xtensa-esp32s3-elf-gcc",
            "riscv32-esp-elf-gcc"
        ];

        for (const compiler of requiredCompilers) {
            const executable = await this.findExecutable(compiler, env);

            add(
                compiler,
                executable !== undefined,
                executable ?? `Executable not found in PATH: ${compiler}`
            );
        }

        for (const executable of ["cmake", "ninja"]) {
            const result = await this.runner.run({
                command: executable,
                args: ["--version"],
                cwd: idf.path,
                env,
                cancellationToken: token,
                maxOutputCharacters: 4096
            }).catch(error => ({
                exitCode: 1,
                stdout: "",
                stderr: String(error)
            }));

            add(
                executable,
                result.exitCode === 0,
                result.stdout.trim() || result.stderr.trim()
            );
        }

        const constraints = await access(idf.constraintsPath)
            .then(() => true, () => false);

        add(
            "ESP-IDF constraints",
            constraints,
            constraints
                ? idf.constraintsPath
                : `Missing: ${idf.constraintsPath}`
        );

        const errors = checks.some(check =>
            !check.passed && check.severity === "error"
        );

        return {
            checks,
            healthy: !errors,
            timestamp: new Date().toISOString()
        };
    }
}