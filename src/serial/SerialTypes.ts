
export interface SerialPortInfo {
    readonly port: string;
    readonly description: string;
    readonly manufacturer?: string;
    readonly hardwareId?: string;
}

export interface SerialMonitorOptions {
    readonly idfPath: string;
    readonly pythonEnvPath: string;
    readonly toolsPath: string;
    readonly projectDirectory: string;
    readonly buildDirectory: string;
    readonly port: string;
    readonly baudRate: number;
    readonly environment: NodeJS.ProcessEnv;
}

export type MonitorState =
    | "idle" | "starting" | "running" | "stopping"
    | "stopped" | "failed";
