import * as path from "node:path";
import { readdir, stat } from "node:fs/promises";

export interface BuildCacheFile {
    readonly path: string;
    readonly sizeBytes: number;
}

export interface BuildCacheReport {
    readonly directory: string;
    readonly fileCount: number;
    readonly totalBytes: number;
    readonly largestFiles: readonly BuildCacheFile[];
    readonly extensionCounts: Readonly<Record<string, number>>;
    readonly hasCMakeCache: boolean;
    readonly hasNinjaGraph: boolean;
}

const MAX_FILES = 100_000;
const MAX_DEPTH = 40;

export class BuildCacheAnalyzer {
    public async analyze(directory: string): Promise<BuildCacheReport> {
        const rootEntries = await readdir(directory, { withFileTypes: true });
        const extensionCounts: Record<string, number> = {};
        const largestFiles: BuildCacheFile[] = [];
        let fileCount = 0;
        let totalBytes = 0;

        const visit = async (current: string, depth: number): Promise<void> => {
            if (depth > MAX_DEPTH || fileCount >= MAX_FILES) return;
            const entries = await readdir(current, { withFileTypes: true }).catch(error => {
                if ((error as NodeJS.ErrnoException).code === "ENOENT" ||
                    (error as NodeJS.ErrnoException).code === "EACCES") return [];
                throw error;
            });

            for (const entry of entries) {
                if (fileCount >= MAX_FILES) break;
                const fullPath = path.join(current, entry.name);
                if (entry.isDirectory()) {
                    await visit(fullPath, depth + 1);
                } else if (entry.isFile()) {
                    const info = await stat(fullPath);
                    fileCount++;
                    totalBytes += info.size;
                    const extension = path.extname(entry.name).toLowerCase() || "[no extension]";
                    extensionCounts[extension] = (extensionCounts[extension] ?? 0) + 1;
                    if (info.size >= 1024 * 1024) {
                        largestFiles.push({ path: path.relative(directory, fullPath), sizeBytes: info.size });
                        largestFiles.sort((a, b) => b.sizeBytes - a.sizeBytes);
                        if (largestFiles.length > 10) largestFiles.pop();
                    }
                }
            }
        };

        await visit(directory, 0);
        const rootNames = new Set(rootEntries.map(entry => entry.name));
        return {
            directory,
            fileCount,
            totalBytes,
            largestFiles,
            extensionCounts,
            hasCMakeCache: rootNames.has("CMakeCache.txt"),
            hasNinjaGraph: rootNames.has("build.ninja")
        };
    }
}
