
import * as path from "node:path";
import { SecurityValidator } from "../../core/SecurityValidator";

import type {
    BuildStorageOptions,
    BuildStorageResolution
} from "./StorageTypes";

export class BuildStorageManager {

    public resolve(
        options: BuildStorageOptions
    ): BuildStorageResolution {

        const { workspaceRoot, mode, ssdDirectory } = options;

        if (!workspaceRoot || !path.isAbsolute(workspaceRoot)) {
            throw new Error("Invalid workspace root.");
        }

        const directory = SecurityValidator.resolveInside(
            workspaceRoot,
            ssdDirectory
        );

        return {
            requestedMode: mode,
            backend: "ssd",
            directory,
            persistent: true,
            description: mode === "automatic"
                ? "Automatic mode: using persistent SSD storage. Windows manages file caching automatically."
                : "SSD mode: using persistent workspace storage."
        };
    }
}
