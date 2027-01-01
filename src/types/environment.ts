export interface PythonInfo {
    readonly executable: string;
    readonly major: number;
    readonly minor: number;
    readonly patch: number;
    readonly version: string;
}

export interface EspIdfInfo {
    readonly path: string;
    readonly version: string;
    readonly toolsScript: string;
    readonly constraintsPath: string;
}

export interface EnvironmentPaths {
    readonly idfPath: string;
    readonly toolsPath: string;
    readonly pythonPath: string;
    readonly pythonEnvPath: string;
}

export interface EnvironmentState {
    readonly ready: boolean;
    readonly idf?: EspIdfInfo;
    readonly python?: PythonInfo;
    readonly paths?: EnvironmentPaths;
    readonly variables?: NodeJS.ProcessEnv;
    readonly errors: readonly string[];
    readonly warnings: readonly string[];
}

export interface DoctorCheck {
    readonly name: string;
    readonly passed: boolean;
    readonly detail: string;
    readonly severity: "error" | "warning" | "info";
}

export interface DoctorReport {
    readonly checks: readonly DoctorCheck[];
    readonly healthy: boolean;
    readonly timestamp: string;
}

export interface EnvironmentSetupOptions {
    readonly idfPath: string;
    readonly toolsPath: string;
    readonly pythonPath?: string;
    readonly pythonEnvPath: string;
    readonly installTools?: boolean;
    readonly toolVersions?: Readonly<Record<string, string>>;
    readonly targets?: readonly string[];
}