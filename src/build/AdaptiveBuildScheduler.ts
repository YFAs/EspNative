import * as os from "node:os";
import type { BuildAdaptiveProfile } from "./BuildTypes";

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
        this.memoryPerJobBytes = 1536 * 1024 * 1024;
        this.reserveRatio = 0.12;
        this.minimumReserveBytes = 3 * 1024 ** 3;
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
            availableMemoryBytes: Math.max(0, freeMemoryBytes - reservedMemoryBytes)
        };
    }

    public calculate(profile?: BuildAdaptiveProfile): BuildSchedule {
        return this.calculateWithPolicy(
            this.reserveRatio,
            this.minimumReserveBytes,
            this.memoryPerJobBytes,
            "Automatic",
            profile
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
        mode: "Automatic" | "Turbo",
        profile?: BuildAdaptiveProfile
    ): BuildSchedule {
        const snapshot = this.getSnapshot(reserveRatio, minimumReserveBytes);
        const cpuLimit = Math.min(snapshot.logicalCpus, this.maxJobs);
        const memoryJobLimit = Math.floor(snapshot.availableMemoryBytes / memoryPerJobBytes);
        const safeMemoryJobLimit = Math.max(this.minJobs, memoryJobLimit);
        const initialJobs = Math.min(cpuLimit, safeMemoryJobLimit);
        let jobs = initialJobs;
        let reason = memoryJobLimit < this.minJobs
            ? "Minimum one job fallback"
            : jobs === cpuLimit
                ? "CPU capacity limit"
                : "Available RAM limit";

        if (mode === "Automatic") {
            if (profile && profile.sampleCount >= 3) {
                if (profile.memoryFailureCount > 0 || profile.minimumAvailableMemoryRatio < 0.12) {
                    const reduced = Math.max(this.minJobs, Math.floor(jobs * 0.75));
                    if (reduced < jobs) {
                        jobs = reduced;
                        reason = "Adaptive safety reduction from previous memory pressure";
                    } else {
                        reason = "Adaptive profile retained the one-job safety floor";
                    }
                } else if (
                    profile.averageCpuPercent < 55 &&
                    profile.minimumAvailableMemoryRatio > 0.30 &&
                    snapshot.freeMemoryBytes / Math.max(1, snapshot.totalMemoryBytes) > 0.30 &&
                    jobs < cpuLimit
                ) {
                    jobs = Math.min(cpuLimit, safeMemoryJobLimit + 1, jobs + 1);
                    reason = jobs > initialJobs
                        ? "Adaptive increase by one from sustained CPU and RAM headroom"
                        : "Adaptive profile retained the resource-based allocation";
                } else {
                    reason = "Adaptive profile retained the resource-based allocation";
                }
            } else {
                reason = "Adaptive history is warming up; " + reason.toLowerCase();
            }
        }

        return {
            jobs,
            logicalProcessors: snapshot.logicalCpus,
            totalMemoryGB: Number((snapshot.totalMemoryBytes / 1024 ** 3).toFixed(2)),
            availableMemoryGB: Number((snapshot.availableMemoryBytes / 1024 ** 3).toFixed(2)),
            reservedMemoryGB: Number((snapshot.reservedMemoryBytes / 1024 ** 3).toFixed(2)),
            memoryJobLimit,
            reason: mode + ": " + reason
        };
    }
}
