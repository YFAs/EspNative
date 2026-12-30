
export type BuildStatus =
    | "idle"
    | "building"
    | "succeeded"
    | "failed"
    | "cancelled";

export interface BuildResult {
    readonly status: Exclude<BuildStatus, "idle" | "building">;
    readonly startedAt: string;
    readonly finishedAt: string;
    readonly durationMs: number;
    readonly error?: string;
}
