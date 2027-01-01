import * as path from "node:path";
import { mkdir, access } from "node:fs/promises";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import { PythonManager } from "./PythonManager";
import { EspIdfManager } from "./EspIdfManager";
import { DoctorManager } from "./DoctorManager";
import type {
    EnvironmentSetupOptions, EnvironmentState, EnvironmentPaths, DoctorReport
} from "../types/environment";

export class EnvironmentManager {
    private readonly pythonManager: PythonManager;
    private readonly idfManager: EspIdfManager;
    private readonly doctorManager: DoctorManager;
    private state?: EnvironmentState;

    public constructor(runner: ProcessRunner) {
        this.pythonManager = new PythonManager(runner);
        this.idfManager = new EspIdfManager(runner);
        this.doctorManager = new DoctorManager(runner);
    }

    public getState(): EnvironmentState | undefined {
        return this.state;
    }

    public async setup(
        options: EnvironmentSetupOptions,
        token?: vscode.CancellationToken
    ): Promise<EnvironmentState> {
        const idfPath = path.resolve(options.idfPath);
        const toolsPath = path.resolve(options.toolsPath);
        const pythonEnvPath = path.resolve(options.pythonEnvPath);
        await Promise.all([
            mkdir(toolsPath, { recursive: true }),
            mkdir(path.dirname(pythonEnvPath), { recursive: true })
        ]);

        const basePython = await this.pythonManager.discover(
            options.pythonPath, token
        );
        const idf = await this.idfManager.validateInstallation(
            idfPath, toolsPath
        );

        let venvValid = await this.pythonManager.validateVenv(
            pythonEnvPath, token
        );

        if (!venvValid) {
            let exists = false;
            try { await access(pythonEnvPath); exists = true; } catch { /* absent */ }
            if (exists) {
                const confirmed = await this.pythonManager.confirmVenvRecreation();
                if (!confirmed) throw new Error(vscode.l10n.t("Environment setup cancelled."));
            }
            await this.pythonManager.createVenv(
                basePython.executable, pythonEnvPath, token
            );
            venvValid = true;
        }

        if (!venvValid) {
            throw new Error(vscode.l10n.t("ESP-IDF Python virtual environment is invalid."));
        }

        await this.idfManager.installPythonEnvironment(
            idf, basePython.executable, toolsPath, pythonEnvPath, token
        );
        await this.idfManager.validateConstraints(idf);

        if (options.installTools !== false) {
            const venvPython = this.pythonManager.getVenvPythonPath(pythonEnvPath);
            await this.idfManager.installTools(
                idf, venvPython, toolsPath, token
            );
        }

        const variables = await this.idfManager.createExportEnvironment(
            idf, toolsPath, pythonEnvPath, token
        );

        const paths: EnvironmentPaths = {
            idfPath, toolsPath,
            pythonPath: basePython.executable,
            pythonEnvPath
        };

        const report: DoctorReport = await this.doctorManager.run(
            idf, paths, variables, token
        );

        const errors = report.checks
            .filter(check => !check.passed && check.severity === "error")
            .map(check => `${check.name}: ${check.detail}`);

        const state: EnvironmentState = {
            ready: report.healthy,
            idf,
            python: basePython,
            paths,
            variables,
            errors,
            warnings: report.checks
                .filter(check => !check.passed && check.severity === "warning")
                .map(check => `${check.name}: ${check.detail}`)
        };
        this.state = state;

        if (!report.healthy) {
            throw new Error(vscode.l10n.t("Environment setup completed with errors:\n{0}", errors.join("\n")));
        }
        return state;
    }

    public async doctor(token?: vscode.CancellationToken): Promise<DoctorReport> {
        if (!this.state?.idf || !this.state.paths || !this.state.variables) {
            throw new Error(vscode.l10n.t("Environment is not configured. Run Setup ESP-IDF first."));
        }
        return this.doctorManager.run(
            this.state.idf, this.state.paths, this.state.variables, token
        );
    }
}