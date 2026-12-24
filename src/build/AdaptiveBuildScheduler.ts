
import * as os from "node:os";

export interface BuildResourceSnapshot {
    readonly logicalCpus: number;
    readonly totalMemoryBytes: number;
    readonly freeMemoryBytes: number;
    readonly availableMemoryBytes: number;
}

export interface BuildSchedule {
    readonly jobs: number;
    readonly logicalProcessors: number;
    readonly totalMemoryGB: number;
    readonly availableMemoryGB: number;
    readonly reservedMemoryGB: number;
    readonly memoryJobLimit: number;
    readonly reason: string;
}

export class AdaptiveBuildScheduler {
    private readonly maxJobs: number;
    private readonly minJobs: number;
    private readonly memoryPerJobBytes: number;
    private readonly systemReserveBytes: number;

    public constructor() {
        this.maxJobs = Math.max(1, os.cpus().length);
        this.minJobs = 1;

        // Conservative initial estimate.
        // Actual usage will be measured during real builds.
        this.memoryPerJobBytes = 1536 * 1024 * 1024;

        // Leave memory for Windows and other applications.
        this.systemReserveBytes = 6 * 1024 * 1024 * 1024;
    }

    public getSnapshot(): BuildResourceSnapshot {
        const totalMemoryBytes = os.totalmem();
        const freeMemoryBytes = os.freemem();

        return {
            logicalCpus: os.cpus().length,
            totalMemoryBytes,
            freeMemoryBytes,
            availableMemoryBytes: Math.max(
                0,
                freeMemoryBytes - this.systemReserveBytes
            )
        };
    }

    public calculate(): BuildSchedule {
        const snapshot = this.getSnapshot();

        const cpuLimit = Math.min(
            snapshot.logicalCpus,
            this.maxJobs
        );

        const memoryJobLimit = Math.floor(
            snapshot.availableMemoryBytes /
            this.memoryPerJobBytes
        );

        const jobs = Math.max(
            this.minJobs,
            Math.min(cpuLimit, memoryJobLimit)
        );

        return {
            jobs,
            logicalProcessors: snapshot.logicalCpus,
            totalMemoryGB: Number(
                (snapshot.totalMemoryBytes / 1024 ** 3).toFixed(2)
            ),
            availableMemoryGB: Number(
                (snapshot.availableMemoryBytes / 1024 ** 3).toFixed(2)
            ),
            reservedMemoryGB: Number(
                (this.systemReserveBytes / 1024 ** 3).toFixed(2)
            ),
            memoryJobLimit,
            reason: jobs === cpuLimit
                ? "CPU capacity limit"
                : "Available RAM limit"
        };
    }
}
