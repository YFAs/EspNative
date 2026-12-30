
import * as os from "node:os";

export interface BuildResourceSnapshot {
    readonly logicalCpus: number;
    readonly totalMemoryBytes: number;
    readonly freeMemoryBytes: number;
    readonly availableMemoryBytes: number;
    readonly reservedMemoryBytes: number;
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
    private readonly reserveRatio: number;
    private readonly minimumReserveBytes: number;

    private readonly turboMemoryPerJobBytes: number;
    private readonly turboReserveRatio: number;
    private readonly turboMinimumReserveBytes: number;

    public constructor() {
        this.maxJobs = Math.min(64, Math.max(1, os.cpus().length));
        this.minJobs = 1;

        // Automatic mode
        this.memoryPerJobBytes = 1536 * 1024 * 1024;
        this.reserveRatio = 0.12;
        this.minimumReserveBytes = 3 * 1024 ** 3;

        // Turbo mode: aggressive initial estimates.
        this.turboMemoryPerJobBytes = 1024 * 1024 * 1024;
        this.turboReserveRatio = 0.05;
        this.turboMinimumReserveBytes = 1 * 1024 ** 3;
    }

    public getSnapshot(
        reserveRatio = this.reserveRatio,
        minimumReserveBytes = this.minimumReserveBytes
    ): BuildResourceSnapshot {
        const totalMemoryBytes = os.totalmem();
        const freeMemoryBytes = os.freemem();

        const reservedMemoryBytes = Math.max(
            minimumReserveBytes,
            totalMemoryBytes * reserveRatio
        );

        return {
            logicalCpus: Math.max(1, os.cpus().length),
            totalMemoryBytes,
            freeMemoryBytes,
            reservedMemoryBytes,
            availableMemoryBytes: Math.max(
                0,
                freeMemoryBytes - reservedMemoryBytes
            )
        };
    }

    public calculate(): BuildSchedule {
        return this.calculateWithPolicy(
            this.reserveRatio,
            this.minimumReserveBytes,
            this.memoryPerJobBytes,
            "Automatic"
        );
    }

    public calculateTurbo(): BuildSchedule {
        return this.calculateWithPolicy(
            this.turboReserveRatio,
            this.turboMinimumReserveBytes,
            this.turboMemoryPerJobBytes,
            "Turbo"
        );
    }

    private calculateWithPolicy(
        reserveRatio: number,
        minimumReserveBytes: number,
        memoryPerJobBytes: number,
        mode: "Automatic" | "Turbo"
    ): BuildSchedule {
        const snapshot = this.getSnapshot(
            reserveRatio,
            minimumReserveBytes
        );

        const cpuLimit = Math.min(
            snapshot.logicalCpus,
            this.maxJobs
        );

        const memoryJobLimit = Math.floor(
            snapshot.availableMemoryBytes / memoryPerJobBytes
        );

        const safeMemoryJobLimit = Math.max(
            this.minJobs,
            memoryJobLimit
        );

        const jobs = Math.min(
            cpuLimit,
            safeMemoryJobLimit
        );

        let reason: string;

        if (memoryJobLimit < this.minJobs) {
            reason = "Minimum one job fallback";
        } else if (jobs === cpuLimit) {
            reason = "CPU capacity limit";
        } else {
            reason = "Available RAM limit";
        }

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
                (snapshot.reservedMemoryBytes / 1024 ** 3).toFixed(2)
            ),
            memoryJobLimit,
            reason: `${mode}: ${reason}`
        };
    }
}
