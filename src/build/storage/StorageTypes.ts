
export type BuildStorageMode =
    | "automatic"
    | "ssd";

export type BuildStorageBackend = "ssd";

export interface BuildStorageOptions {
    readonly workspaceRoot: string;
    readonly mode: BuildStorageMode;
    readonly ssdDirectory: string;
}

export interface BuildStorageResolution {
    readonly requestedMode: BuildStorageMode;
    readonly backend: BuildStorageBackend;
    readonly directory: string;
    readonly persistent: boolean;
    readonly description: string;
}
