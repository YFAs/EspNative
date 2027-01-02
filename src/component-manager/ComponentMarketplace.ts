import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { connect as tlsConnect } from "node:tls";
import { lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { loadMarketplaceRegistry } from "../marketplace/MarketplaceRegistry";
import { getGitHubAccessToken, githubPrivateRepositoryError } from "../marketplace/GitHubAuthentication";

export interface ComponentDependency {
    name: string;
    visibility: "public" | "private";
    kind: "idf" | "marketplace";
    version?: string;
}

export interface InstalledVersionSnapshot {
    id: string;
    name: string;
    version: string;
    sourceCommit: string;
    manifestSha256: string;
    installPath: string;
    files: string[];
    fileHashes: Record<string, string>;
}

export interface ComponentManifest {
    schemaVersion: number;
    id: string;
    name: string;
    version: string;
    description: string;
    category: string;
    maintainer: string;
    authors: string[];
    languages: string[];
    documentationLanguages: string[];
    readme?: string;
    license: string;
    targets: string[];
    espIdf: { minVersion?: string; maxVersion?: string };
    installDirectory: string;
    component: {
        cmake: string;
        includeDirectories: string[];
        publicHeaders: string[];
        sources: string[];
    };
    dependencies: ComponentDependency[];
    files: Array<{ path: string; gitBlobSha1: string; sha256?: string }>;
}

export interface CatalogComponent {
    readonly manifest: ComponentManifest;
    readonly repositoryPath: string;
    readonly commit: string;
    readonly manifestSha256: string;
}

export interface InstalledComponent {
    id: string;
    name: string;
    version: string;
    sourceCommit: string;
    manifestSha256: string;
    installPath: string;
    files: string[];
    fileHashes?: Record<string, string>;
    dependencies?: ComponentDependency[];
    history?: InstalledVersionSnapshot[];
}

interface LockFile {
    schemaVersion: 1;
    repository: string;
    components: Record<string, InstalledComponent>;
}

interface RegistryFile {
    schemaVersion: number;
    repository: string;
    components: unknown[];
}

const REPOSITORY = "YFAs/EspNative";
const RAW_ROOT = "https://raw.githubusercontent.com";
const LOCK_NAME = "esp-native.lock.json";

export class ComponentMarketplace {

public async getCatalog(): Promise<CatalogComponent[]> {
    const catalogSnapshot = await loadMarketplaceRegistry();
    const commit = catalogSnapshot.commit;
    const registryPath = catalogSnapshot.registry.components.registry;

    const registryText = await this.requestText(
        RAW_ROOT + "/" + REPOSITORY + "/" + commit + "/" +
        this.urlPath(registryPath)
    );

    const registry = this.asRecord(JSON.parse(registryText)) as unknown as RegistryFile;

    if (
        registry.schemaVersion !== 1 ||
        registry.repository !== REPOSITORY ||
        !Array.isArray(registry.components)
    ) {
        throw new Error("Marketplace registry schema is invalid or unsupported.");
    }

    const result: CatalogComponent[] = [];

    for (const value of registry.components) {
        const entry = this.validateRegistryEntry(value);

        if (entry.status === "quarantined") {
            continue;
        }

        if (!entry.manifest.startsWith(entry.path + "/")) {
            throw new Error("Manifest path escapes component directory: " + entry.id);
        }

        const manifestText = await this.requestText(
            RAW_ROOT + "/" + REPOSITORY + "/" + commit + "/" +
            this.urlPath("components/" + entry.manifest)
        );

        const manifest = this.validateManifest(JSON.parse(manifestText), entry);

        result.push({
            manifest,
            repositoryPath: entry.path,
            commit,
            manifestSha256: createHash("sha256")
                .update(manifestText, "utf8")
                .digest("hex")
        });
    }

    return result.sort((a, b) =>
        a.manifest.name.localeCompare(b.manifest.name)
    );
}


    public async getReadme(component: CatalogComponent): Promise<string | undefined> {
        const readmePath = component.manifest.readme;
        if (!readmePath) return undefined;

        const file = component.manifest.files.find(item => item.path === readmePath);
        if (!file) {
            throw new Error("README is not included in the verified package file list.");
        }

        const bytes = await this.requestBuffer(
            RAW_ROOT + "/" + REPOSITORY + "/" + component.commit + "/" +
            this.urlPath("components/" + component.repositoryPath + "/" + readmePath)
        );

        if (bytes.length > 2 * 1024 * 1024) {
            throw new Error("Component README exceeds the 2 MB preview limit.");
        }

        if (this.gitBlobSha1(bytes).toLowerCase() !== file.gitBlobSha1.toLowerCase()) {
            throw new Error("README Git blob integrity verification failed for " + component.manifest.id + ".");
        }
        if (file.sha256 && createHash("sha256").update(bytes).digest("hex") !== file.sha256.toLowerCase()) {
            throw new Error("README SHA-256 verification against the source manifest failed for " + component.manifest.id + ".");
        }

        return bytes.toString("utf8").replace(/^\uFEFF/, "");
    }

    public async getInstalled(workspaceRoot: string): Promise<InstalledComponent[]> {
        const lock = await this.readLock(workspaceRoot);
        return Object.values(lock.components).sort((a, b) => a.name.localeCompare(b.name));
    }

    public getInstallPlan(
        requested: CatalogComponent,
        catalog: CatalogComponent[],
        installed: InstalledComponent[],
        target: string
    ): CatalogComponent[] {
        const byId = new Map<string, CatalogComponent>(
            catalog.map(item => [item.manifest.id, item] as const)
        );
        const installedById = new Map<string, InstalledComponent>(
            installed.map(item => [item.id, item] as const)
        );
        const visiting = new Set<string>();
        const visited = new Set<string>();
        const ordered: CatalogComponent[] = [];

        const visit = (component: CatalogComponent): void => {
            const id = component.manifest.id;
            if (visiting.has(id)) {
                throw new Error("Marketplace dependency cycle detected at " + id + ".");
            }
            if (visited.has(id)) {
                return;
            }
            if (!component.manifest.targets.includes(target)) {
                throw new Error(component.manifest.name + " does not support target " + target + ".");
            }

            visiting.add(id);
            for (const dependency of component.manifest.dependencies) {
                if (dependency.kind !== "marketplace") {
                    continue;
                }

                const installedDependency = installedById.get(dependency.name);
                const catalogDependency = byId.get(dependency.name);

                if (installedDependency) {
                    if (!this.satisfiesVersion(installedDependency.version, dependency.version ?? "*")) {
                        throw new Error(
                            component.manifest.name + " requires " + dependency.name +
                            " " + (dependency.version ?? "*") + ", but " +
                            installedDependency.version + " is installed."
                        );
                    }
                    continue;
                }

                if (!catalogDependency) {
                    throw new Error(
                        "Missing Marketplace dependency " + dependency.name +
                        " required by " + component.manifest.name + "."
                    );
                }

                if (!this.satisfiesVersion(
                    catalogDependency.manifest.version,
                    dependency.version ?? "*"
                )) {
                    throw new Error(
                        component.manifest.name + " requires " + dependency.name +
                        " " + (dependency.version ?? "*") + ", but the catalog has " +
                        catalogDependency.manifest.version + "."
                    );
                }

                visit(catalogDependency);
            }

            visiting.delete(id);
            visited.add(id);
            ordered.push(component);
        };

        if (installedById.has(requested.manifest.id)) {
            throw new Error(requested.manifest.name + " is already installed.");
        }

        visit(requested);

        const destinations = new Map<string, string>();
        for (const item of installed) {
            destinations.set(path.basename(item.installPath).toLowerCase(), item.id);
        }
        for (const item of ordered) {
            const directory = item.manifest.installDirectory.toLowerCase();
            const owner = destinations.get(directory);
            if (owner && owner !== item.manifest.id) {
                throw new Error(
                    "Install directory conflict: " + directory +
                    " is already owned by " + owner + "."
                );
            }
            destinations.set(directory, item.manifest.id);
        }

        return ordered.filter(item => !installedById.has(item.manifest.id));
    }

    public async installWithDependencies(
        workspaceRoot: string,
        requested: CatalogComponent,
        catalog: CatalogComponent[],
        target: string
    ): Promise<string[]> {
        const initial = await this.getInstalled(workspaceRoot);
        const plan = this.getInstallPlan(requested, catalog, initial, target);
        const installedIds: string[] = [];

        try {
            for (const item of plan) {
                await this.install(workspaceRoot, item);
                installedIds.push(item.manifest.id);
            }
            return installedIds;
        } catch (error) {
            const rollbackErrors: string[] = [];
            for (const id of installedIds.reverse()) {
                try {
                    await this.uninstall(workspaceRoot, id);
                } catch (rollbackError) {
                    rollbackErrors.push(
                        id + ": " +
                        (rollbackError instanceof Error ? rollbackError.message : String(rollbackError))
                    );
                }
            }
            if (rollbackErrors.length > 0) {
                throw new Error(
                    (error instanceof Error ? error.message : String(error)) +
                    " Rollback was incomplete: " + rollbackErrors.join("; ")
                );
            }
            throw error;
        }
    }

    public getAvailableUpdates(
        installed: InstalledComponent[],
        catalog: CatalogComponent[]
    ): Array<{ installed: InstalledComponent; latest: CatalogComponent }> {
        const byId = new Map<string, CatalogComponent>(
            catalog.map(item => [item.manifest.id, item] as const)
        );
        return installed.flatMap(item => {
            const latest = byId.get(item.id);
            if (!latest || this.compareVersions(latest.manifest.version, item.version) <= 0) {
                return [];
            }
            return [{ installed: item, latest }];
        });
    }

    public async updateComponent(
        workspaceRoot: string,
        component: CatalogComponent
    ): Promise<void> {
        await this.replaceInstalledComponent(workspaceRoot, component);
    }

    public async rollbackComponent(workspaceRoot: string, componentId: string): Promise<void> {
        const root = path.resolve(workspaceRoot);
        const lock = await this.readLock(root);
        const installed = lock.components[componentId];
        const history = installed?.history ?? [];
        const previous = history[history.length - 1];

        if (!installed || !previous) {
            throw new Error("No previous version is available for " + componentId + ".");
        }

        const historical = await this.getComponentAtCommit(componentId, previous.sourceCommit);
        if (
            historical.manifest.version !== previous.version ||
            historical.manifestSha256 !== previous.manifestSha256
        ) {
            throw new Error("Historical package metadata does not match the saved version history.");
        }

        await this.replaceInstalledComponent(
            root,
            historical,
            history.slice(0, -1)
        );
    }

    public async install(workspaceRoot: string, component: CatalogComponent): Promise<void> {
        const root = path.resolve(workspaceRoot);
        const lock = await this.readLock(root);
        const manifest = component.manifest;

        if (lock.components[manifest.id]) {
            throw new Error(manifest.name + " is already recorded as installed.");
        }

        const installRelative = "components/" + this.validateInstallDirectory(manifest.installDirectory);
        const targetDirectory = this.resolveInside(root, installRelative);
        await this.assertNoSymlinkPath(root, "components");
        await this.assertNoSymlinkPath(root, ".esp-native");
        await this.assertNoSymlinkPath(root, ".esp-native/component-staging");

        try {
            await stat(targetDirectory);
            throw new Error(
                "Installation directory already exists: " + installRelative +
                ". Refusing to overwrite unmanaged files."
            );
        } catch (error) {
            if (this.errorCode(error) !== "ENOENT") {
                throw error;
            }
        }

        const stagingDirectory = this.resolveInside(
            root,
            ".esp-native/component-staging/" + randomUUID()
        );
        let targetCreated = false;
        const fileHashes: Record<string, string> = {};

        try {
            await mkdir(stagingDirectory, { recursive: true });

            for (const file of manifest.files) {
                const relative = this.validateRelativeFile(file.path);
                const bytes = await this.requestBuffer(
                    RAW_ROOT + "/" + REPOSITORY + "/" + component.commit + "/" +
                    this.urlPath("components/" + component.repositoryPath + "/" + relative)
                );

                if (this.gitBlobSha1(bytes).toLowerCase() !== file.gitBlobSha1.toLowerCase()) {
                    throw new Error("Git blob SHA-1 verification failed for " + manifest.id + "/" + relative);
                }

                const actualSha256 = createHash("sha256").update(bytes).digest("hex");
                if (file.sha256 && actualSha256 !== file.sha256.toLowerCase()) {
                    throw new Error("SHA-256 verification against the original repository manifest failed for " + manifest.id + "/" + relative);
                }
                fileHashes[relative] = actualSha256;
                const stagedFile = path.join(stagingDirectory, ...relative.split("/"));
                await mkdir(path.dirname(stagedFile), { recursive: true });
                await writeFile(stagedFile, bytes, { flag: "wx" });
            }

            await mkdir(path.dirname(targetDirectory), { recursive: true });
            await mkdir(targetDirectory, { recursive: false });
            targetCreated = true;

            for (const file of manifest.files) {
                const relative = this.validateRelativeFile(file.path);
                const stagedFile = path.join(stagingDirectory, ...relative.split("/"));
                const installedFile = path.join(targetDirectory, ...relative.split("/"));
                await mkdir(path.dirname(installedFile), { recursive: true });
                await rename(stagedFile, installedFile);
            }

            lock.components[manifest.id] = {
                id: manifest.id,
                name: manifest.name,
                version: manifest.version,
                sourceCommit: component.commit,
                manifestSha256: component.manifestSha256,
                installPath: installRelative,
                files: manifest.files.map(file => file.path),
                fileHashes,
                dependencies: manifest.dependencies,
                history: []
            };

            await this.writeLock(root, lock);
        } catch (error) {
            if (targetCreated) {
                await rm(targetDirectory, { recursive: true, force: true });
            }
            throw error;
        } finally {
            await rm(stagingDirectory, { recursive: true, force: true });
        }
    }

    public async uninstall(workspaceRoot: string, componentId: string): Promise<void> {
        const root = path.resolve(workspaceRoot);
        const lock = await this.readLock(root);
        const installed = lock.components[componentId];

        if (!installed) {
            throw new Error("Component is not installed: " + componentId);
        }

        const installRelative = this.validateInstallPath(installed.installPath);
        const targetDirectory = this.resolveInside(root, installRelative);
        await this.assertNoSymlinkPath(root, installRelative);
        await this.assertNoSymlinkPath(root, ".esp-native");
        await this.assertNoSymlinkPath(root, ".esp-native/component-staging");
        const dependents = Object.values(lock.components).filter(item =>
            item.id !== componentId &&
            (item.dependencies ?? []).some(dependency =>
                dependency.kind === "marketplace" && dependency.name === componentId
            )
        );
        if (dependents.length > 0) {
            throw new Error(
                "Cannot uninstall " + installed.name + "; required by: " +
                dependents.map(item => item.name).join(", ") + "."
            );
        }

        const hashes = await this.ensureFileHashes(root, installed);
        await this.verifyInstalledFiles(targetDirectory, installed, hashes);
        await this.writeLock(root, lock);

        const backupDirectory = this.resolveInside(
            root,
            ".esp-native/component-staging/remove-" + randomUUID()
        );
        await mkdir(path.dirname(backupDirectory), { recursive: true });
        await rename(targetDirectory, backupDirectory);
        delete lock.components[componentId];

        try {
            await this.writeLock(root, lock);
        } catch (error) {
            await mkdir(path.dirname(targetDirectory), { recursive: true });
            await rename(backupDirectory, targetDirectory);
            throw error;
        }

        await rm(backupDirectory, { recursive: true, force: true });
    }


    private compareVersions(left: string, right: string): number {
        const parse = (value: string): number[] | undefined => {
            const match = value.trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
            return match ? match.slice(1, 4).map(Number) : undefined;
        };
        const a = parse(left);
        const b = parse(right);
        if (!a || !b) {
            throw new Error("Unsupported semantic version: " + (!a ? left : right));
        }
        for (let index = 0; index < 3; index += 1) {
            if (a[index] !== b[index]) {
                return a[index] > b[index] ? 1 : -1;
            }
        }
        return 0;
    }

    private satisfiesVersion(version: string, range: string): boolean {
        const normalized = range.trim();
        if (!normalized || normalized === "*" || normalized.toLowerCase() === "latest") {
            return true;
        }
        const terms = normalized.split(/\s*,\s*|\s+/).filter(Boolean);
        return terms.every(term => {
            const match = term.match(/^(\^|~|>=|<=|>|<|=)?v?(\d+\.\d+\.\d+)$/);
            if (!match) {
                return term === version;
            }
            const operator = match[1] ?? "=";
            const required = match[2];
            const comparison = this.compareVersions(version, required);
            if (operator === "^") {
                const parts = required.split(".").map(Number);
                const upper = parts[0] > 0
                    ? (parts[0] + 1) + ".0.0"
                    : parts[1] > 0
                        ? "0." + (parts[1] + 1) + ".0"
                        : "0.0." + (parts[2] + 1);
                return comparison >= 0 && this.compareVersions(version, upper) < 0;
            }
            if (operator === "~") {
                const parts = required.split(".").map(Number);
                const upper = parts[0] + "." + (parts[1] + 1) + ".0";
                return comparison >= 0 && this.compareVersions(version, upper) < 0;
            }
            if (operator === ">=") return comparison >= 0;
            if (operator === "<=") return comparison <= 0;
            if (operator === ">") return comparison > 0;
            if (operator === "<") return comparison < 0;
            return comparison === 0;
        });
    }

    private async ensureFileHashes(
        root: string,
        installed: InstalledComponent
    ): Promise<Record<string, string>> {
        if (installed.fileHashes) {
            return installed.fileHashes;
        }

        // Migrate legacy lock entries only after verifying the installed files
        // against the exact manifest and Git blob hashes from their source commit.
        if (!/^[a-f0-9]{40}$/i.test(installed.sourceCommit)) {
            throw new Error("Legacy installation has no valid source commit; reinstall it to manage safely.");
        }

        const registryText = await this.requestText(
            RAW_ROOT + "/" + REPOSITORY + "/" + installed.sourceCommit + "/components/registry.json"
        );
        const registry = this.asRecord(JSON.parse(registryText)) as unknown as RegistryFile;
        if (
            registry.schemaVersion !== 1 ||
            registry.repository !== REPOSITORY ||
            !Array.isArray(registry.components)
        ) {
            throw new Error("Cannot migrate legacy installation: source registry is invalid.");
        }

        const entryValue = registry.components.find(value => {
            const item = this.asRecord(value);
            return item.id === installed.id && item.status !== "quarantined";
        });
        if (!entryValue) {
            throw new Error("Cannot migrate legacy installation: source package is no longer in its registry.");
        }

        const entry = this.validateRegistryEntry(entryValue);
        if (!entry.manifest.startsWith(entry.path + "/")) {
            throw new Error("Legacy package manifest path is invalid.");
        }

        const manifestText = await this.requestText(
            RAW_ROOT + "/" + REPOSITORY + "/" + installed.sourceCommit + "/" +
            this.urlPath("components/" + entry.manifest)
        );
        if (createHash("sha256").update(manifestText, "utf8").digest("hex") !== installed.manifestSha256) {
            throw new Error("Cannot migrate legacy installation: manifest hash does not match the lock file.");
        }

        const manifest = this.validateManifest(JSON.parse(manifestText), entry);
        const expected = installed.files.map(file => this.validateRelativeFile(file)).sort();
        const manifestFiles = manifest.files.map(file => file.path).sort();
        if (
            manifest.version !== installed.version ||
            expected.length !== manifestFiles.length ||
            expected.some((file, index) => file !== manifestFiles[index])
        ) {
            throw new Error("Cannot migrate legacy installation: package file list has changed.");
        }

        const directory = this.resolveInside(root, this.validateInstallPath(installed.installPath));
        const hashes: Record<string, string> = {};
        for (const file of manifest.files) {
            const bytes = await readFile(path.join(directory, ...file.path.split("/")));
            if (this.gitBlobSha1(bytes).toLowerCase() !== file.gitBlobSha1.toLowerCase()) {
                throw new Error(
                    "Legacy component file was modified: " + installed.id + "/" + file.path +
                    ". Restore the original package or back up and reinstall it."
                );
            }
            const actualSha256 = createHash("sha256").update(bytes).digest("hex");
            if (file.sha256 && actualSha256 !== file.sha256.toLowerCase()) {
                throw new Error("Legacy component SHA-256 verification failed for " + installed.id + "/" + file.path);
            }
            hashes[file.path] = actualSha256;
        }

        installed.fileHashes = hashes;
        installed.dependencies = manifest.dependencies;
        return hashes;
    }

    private async verifyInstalledFiles(
        directory: string,
        installed: InstalledComponent,
        hashes: Record<string, string>
    ): Promise<void> {
        const actualFiles = await this.collectFiles(directory);
        const expectedFiles = installed.files.map(file => this.validateRelativeFile(file)).sort();

        if (
            actualFiles.length !== expectedFiles.length ||
            actualFiles.some((file, index) => file !== expectedFiles[index])
        ) {
            throw new Error(
                "Cannot safely modify " + installed.name +
                ": its directory contains missing or user-added files. No files were removed."
            );
        }

        for (const relative of expectedFiles) {
            const expectedHash = hashes[relative];
            if (!expectedHash || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
                throw new Error("Lock file has no valid SHA-256 for " + installed.id + "/" + relative + ".");
            }
            const bytes = await readFile(path.join(directory, ...relative.split("/")));
            const actualHash = createHash("sha256").update(bytes).digest("hex");
            if (actualHash !== expectedHash.toLowerCase()) {
                throw new Error(
                    "Cannot safely modify " + installed.name + ": file was changed locally: " +
                    relative + ". No files were removed or overwritten."
                );
            }
        }
    }

    private snapshotInstalled(installed: InstalledComponent): InstalledVersionSnapshot {
        if (!installed.fileHashes) {
            throw new Error("Cannot create version history without verified file hashes.");
        }
        return {
            id: installed.id,
            name: installed.name,
            version: installed.version,
            sourceCommit: installed.sourceCommit,
            manifestSha256: installed.manifestSha256,
            installPath: installed.installPath,
            files: [...installed.files],
            fileHashes: { ...installed.fileHashes }
        };
    }

    private async replaceInstalledComponent(
        workspaceRoot: string,
        component: CatalogComponent,
        historyOverride?: InstalledVersionSnapshot[]
    ): Promise<void> {
        const root = path.resolve(workspaceRoot);
        const lock = await this.readLock(root);
        const installed = lock.components[component.manifest.id];
        if (!installed) {
            throw new Error(component.manifest.name + " is not installed.");
        }
        if (installed.installPath !== "components/" + component.manifest.installDirectory) {
            throw new Error(
                "The component install directory changed. Automatic update is refused; reinstall manually."
            );
        }
        for (const dependency of component.manifest.dependencies) {
            if (dependency.kind !== "marketplace") {
                continue;
            }
            const required = lock.components[dependency.name];
            if (!required || !this.satisfiesVersion(required.version, dependency.version ?? "*")) {
                throw new Error(
                    component.manifest.name + " requires installed Marketplace dependency " +
                    dependency.name + " " + (dependency.version ?? "*") + "."
                );
            }
        }
        const targetDirectory = this.resolveInside(root, this.validateInstallPath(installed.installPath));
        await this.assertNoSymlinkPath(root, installed.installPath);
        await this.assertNoSymlinkPath(root, ".esp-native");
        await this.assertNoSymlinkPath(root, ".esp-native/component-staging");

        const oldHashes = await this.ensureFileHashes(root, installed);
        await this.verifyInstalledFiles(targetDirectory, installed, oldHashes);
        await this.writeLock(root, lock);

        const stagingRoot = this.resolveInside(
            root,
            ".esp-native/component-staging/update-" + randomUUID()
        );
        const packageDirectory = path.join(stagingRoot, "package");
        const backupDirectory = path.join(stagingRoot, "previous");
        let oldMoved = false;
        let newMoved = false;
        const newHashes: Record<string, string> = {};

        try {
            await mkdir(packageDirectory, { recursive: true });
            for (const file of component.manifest.files) {
                const relative = this.validateRelativeFile(file.path);
                const bytes = await this.requestBuffer(
                    RAW_ROOT + "/" + REPOSITORY + "/" + component.commit + "/" +
                    this.urlPath("components/" + component.repositoryPath + "/" + relative)
                );
                if (this.gitBlobSha1(bytes).toLowerCase() !== file.gitBlobSha1.toLowerCase()) {
                    throw new Error("Git blob SHA-1 verification failed for " + component.manifest.id + "/" + relative);
                }
                const actualSha256 = createHash("sha256").update(bytes).digest("hex");
                if (file.sha256 && actualSha256 !== file.sha256.toLowerCase()) {
                    throw new Error("SHA-256 verification against the source manifest failed for " + component.manifest.id + "/" + relative);
                }
                newHashes[relative] = actualSha256;
                const stagedFile = path.join(packageDirectory, ...relative.split("/"));
                await mkdir(path.dirname(stagedFile), { recursive: true });
                await writeFile(stagedFile, bytes, { flag: "wx" });
            }

            await rename(targetDirectory, backupDirectory);
            oldMoved = true;
            await rename(packageDirectory, targetDirectory);
            newMoved = true;

            const history = historyOverride ?? [
                ...(installed.history ?? []),
                this.snapshotInstalled(installed)
            ].slice(-5);

            lock.components[component.manifest.id] = {
                id: component.manifest.id,
                name: component.manifest.name,
                version: component.manifest.version,
                sourceCommit: component.commit,
                manifestSha256: component.manifestSha256,
                installPath: installed.installPath,
                files: component.manifest.files.map(file => file.path),
                fileHashes: newHashes,
                dependencies: component.manifest.dependencies,
                history
            };
            await this.writeLock(root, lock);
        } catch (error) {
            if (newMoved) {
                await rm(targetDirectory, { recursive: true, force: true });
            }
            if (oldMoved) {
                await rename(backupDirectory, targetDirectory);
            }
            throw error;
        } finally {
            await rm(stagingRoot, { recursive: true, force: true });
        }
    }

    private async getComponentAtCommit(
        componentId: string,
        commit: string
    ): Promise<CatalogComponent> {
        if (!/^[a-f0-9]{40}$/i.test(commit)) {
            throw new Error("Invalid historical component commit.");
        }
        const registryText = await this.requestText(
            RAW_ROOT + "/" + REPOSITORY + "/" + commit + "/components/registry.json"
        );
        const registry = this.asRecord(JSON.parse(registryText)) as unknown as RegistryFile;
        if (
            registry.schemaVersion !== 1 ||
            registry.repository !== REPOSITORY ||
            !Array.isArray(registry.components)
        ) {
            throw new Error("Historical Marketplace registry is invalid.");
        }
        const value = registry.components.find(candidate => {
            const item = this.asRecord(candidate);
            return item.id === componentId && item.status !== "quarantined";
        });
        if (!value) {
            throw new Error("Historical component is no longer available in its source commit.");
        }
        const entry = this.validateRegistryEntry(value);
        if (!entry.manifest.startsWith(entry.path + "/")) {
            throw new Error("Historical manifest path escapes its package directory.");
        }
        const manifestText = await this.requestText(
            RAW_ROOT + "/" + REPOSITORY + "/" + commit + "/" +
            this.urlPath("components/" + entry.manifest)
        );
        return {
            manifest: this.validateManifest(JSON.parse(manifestText), entry),
            repositoryPath: entry.path,
            commit,
            manifestSha256: createHash("sha256").update(manifestText, "utf8").digest("hex")
        };
    }

    private async readLock(root: string): Promise<LockFile> {
        try {
            const parsed: unknown = JSON.parse(await readFile(path.join(root, LOCK_NAME), "utf8"));
            const record = this.asRecord(parsed);

            if (
                record.schemaVersion !== 1 ||
                record.repository !== REPOSITORY ||
                typeof record.components !== "object" ||
                record.components === null ||
                Array.isArray(record.components)
            ) {
                throw new Error(LOCK_NAME + " has an unsupported or invalid schema.");
            }

            for (const [id, value] of Object.entries(record.components as Record<string, unknown>)) {
                const component = this.asRecord(value);
                if (
                    component.id !== id ||
                    typeof component.name !== "string" ||
                    typeof component.version !== "string" ||
                    typeof component.sourceCommit !== "string" ||
                    typeof component.manifestSha256 !== "string" ||
                    typeof component.installPath !== "string" ||
                    !Array.isArray(component.files) ||
                    !component.files.every(file => typeof file === "string")
                ) {
                    throw new Error(LOCK_NAME + " contains an invalid installed component entry.");
                }
                this.validateInstallPath(component.installPath);

                if (component.fileHashes !== undefined) {
                    const hashes = this.asRecord(component.fileHashes);
                    for (const [file, hash] of Object.entries(hashes)) {
                        this.validateRelativeFile(file);
                        if (typeof hash !== "string" || !/^[a-f0-9]{64}$/i.test(hash)) {
                            throw new Error(LOCK_NAME + " contains an invalid file hash.");
                        }
                    }
                }
                if (component.dependencies !== undefined) {
                    if (!Array.isArray(component.dependencies)) {
                        throw new Error(LOCK_NAME + " contains invalid dependency metadata.");
                    }
                    for (const dependencyValue of component.dependencies) {
                        const dependency = this.asRecord(dependencyValue);
                        if (
                            typeof dependency.name !== "string" ||
                            (dependency.visibility !== "public" && dependency.visibility !== "private") ||
                            (dependency.kind !== "idf" && dependency.kind !== "marketplace") ||
                            (dependency.version !== undefined && typeof dependency.version !== "string")
                        ) {
                            throw new Error(LOCK_NAME + " contains an invalid dependency entry.");
                        }
                    }
                }
                if (component.history !== undefined) {
                    if (!Array.isArray(component.history)) {
                        throw new Error(LOCK_NAME + " contains invalid version history.");
                    }
                    for (const snapshotValue of component.history) {
                        const snapshot = this.asRecord(snapshotValue);
                        if (
                            snapshot.id !== id ||
                            typeof snapshot.name !== "string" ||
                            typeof snapshot.version !== "string" ||
                            typeof snapshot.sourceCommit !== "string" ||
                            typeof snapshot.manifestSha256 !== "string" ||
                            typeof snapshot.installPath !== "string" ||
                            !Array.isArray(snapshot.files) ||
                            !snapshot.files.every(file => typeof file === "string")
                        ) {
                            throw new Error(LOCK_NAME + " contains an invalid version snapshot.");
                        }
                        this.validateInstallPath(snapshot.installPath);
                        const snapshotHashes = this.asRecord(snapshot.fileHashes);
                        for (const [file, hash] of Object.entries(snapshotHashes)) {
                            this.validateRelativeFile(file);
                            if (typeof hash !== "string" || !/^[a-f0-9]{64}$/i.test(hash)) {
                                throw new Error(LOCK_NAME + " contains an invalid historical file hash.");
                            }
                        }
                    }
                }
            }

            return record as unknown as LockFile;
        } catch (error) {
            if (this.errorCode(error) === "ENOENT") {
                return { schemaVersion: 1, repository: REPOSITORY, components: {} };
            }
            throw error;
        }
    }

    private async writeLock(root: string, lock: LockFile): Promise<void> {
        const destination = path.join(root, LOCK_NAME);
        const temporary = destination + "." + randomUUID() + ".tmp";
        await writeFile(temporary, JSON.stringify(lock, null, 2) + "\n", {
            encoding: "utf8",
            flag: "wx"
        });

        try {
            await rename(temporary, destination);
        } catch (error) {
            await rm(temporary, { force: true });
            throw error;
        }
    }

    private validateRegistryEntry(value: unknown): {
        id: string; path: string; manifest: string; status?: string;
    } {
        const item = this.asRecord(value);
        if (
            typeof item.id !== "string" ||
            !/^[a-z0-9][a-z0-9._-]{1,80}$/.test(item.id) ||
            typeof item.path !== "string" ||
            typeof item.manifest !== "string"
        ) {
            throw new Error("Marketplace registry contains an invalid component entry.");
        }

        const componentPath = this.validateRepositoryPath("components/" + item.path);
        if (!componentPath.startsWith("components/")) {
            throw new Error("Component path is outside components/: " + componentPath);
        }
        if (item.status !== undefined &&
            item.status !== "active" && item.status !== "quarantined") {
            throw new Error("Invalid registry status for " + item.id);
        }

        return {
            id: item.id,
            path: componentPath.slice("components/".length),
            manifest: this.validateRepositoryPath(item.manifest),
            status: item.status
        };
    }

    private validateManifest(value: unknown, entry: {
        id: string; path: string; manifest: string; status?: string;
    }): ComponentManifest {
        const item = this.asRecord(value);
        if (
            item.schemaVersion !== 1 ||
            item.id !== entry.id ||
            typeof item.name !== "string" ||
            typeof item.version !== "string" ||
            typeof item.description !== "string" ||
            typeof item.installDirectory !== "string" ||
            !Array.isArray(item.targets) ||
            !Array.isArray(item.files) ||
            item.files.length === 0 ||
            typeof item.component !== "object" ||
            item.component === null
        ) {
            throw new Error("Invalid component manifest: " + entry.id);
        }

        const installDirectory = this.validateInstallDirectory(item.installDirectory);
        const component = this.asRecord(item.component);
        if (component.cmake !== "CMakeLists.txt") {
            throw new Error(entry.id + ": component must use CMakeLists.txt.");
        }

        const files = item.files.map((value: unknown) => {
            const file = this.asRecord(value);
            if (
                typeof file.path !== "string" ||
                typeof file.gitBlobSha1 !== "string" ||
                !/^[a-f0-9]{40}$/i.test(file.gitBlobSha1) ||
                (file.sha256 !== undefined &&
                    (typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(file.sha256)))
            ) {
                throw new Error(entry.id + ": invalid file integrity entry.");
            }
            return {
                path: this.validateRelativeFile(file.path),
                gitBlobSha1: file.gitBlobSha1,
                ...(typeof file.sha256 === "string" ? { sha256: file.sha256.toLowerCase() } : {})
            };
        });

        const unique = new Set(files.map(file => file.path));
        if (unique.size !== files.length || !unique.has("CMakeLists.txt")) {
            throw new Error(entry.id + ": duplicate files or missing CMakeLists.txt.");
        }

        const stringArray = (value: unknown, label: string): string[] => {
            if (!Array.isArray(value) || !value.every(item => typeof item === "string")) {
                throw new Error(entry.id + ": invalid " + label + ".");
            }
            return value;
        };

        const maintainer = typeof item.maintainer === "string" && item.maintainer.trim()
            ? item.maintainer.trim()
            : "Unknown";
        const authors = item.authors === undefined
            ? [maintainer]
            : stringArray(item.authors, "authors");
        const languages = item.languages === undefined
            ? []
            : stringArray(item.languages, "languages");
        const documentationLanguages = item.documentationLanguages === undefined
            ? []
            : stringArray(item.documentationLanguages, "documentationLanguages");
        const readmeValue = item.readme === undefined
            ? files.find(file => /^README\.md$/i.test(file.path))?.path
            : item.readme;
        if (readmeValue !== undefined && typeof readmeValue !== "string") {
            throw new Error(entry.id + ": invalid README path.");
        }
        const readme = typeof readmeValue === "string"
            ? this.validateRelativeFile(readmeValue)
            : undefined;
        if (readme && (!/\.md$/i.test(readme) || !files.some(file => file.path === readme))) {
            throw new Error(entry.id + ": README must be a Markdown file included in the package file list.");
        }

        const dependencies = Array.isArray(item.dependencies)
            ? item.dependencies.map((value: unknown) => {
                const dep = this.asRecord(value);
                const kind = dep.kind === undefined ? "idf" : dep.kind;
                if (
                    typeof dep.name !== "string" ||
                    (dep.visibility !== "public" && dep.visibility !== "private") ||
                    (kind !== "idf" && kind !== "marketplace") ||
                    (dep.version !== undefined && typeof dep.version !== "string")
                ) {
                    throw new Error(entry.id + ": invalid dependency declaration.");
                }
                if (kind === "marketplace" && !/^[a-z0-9][a-z0-9._-]{1,80}$/.test(dep.name)) {
                    throw new Error(entry.id + ": invalid Marketplace dependency ID.");
                }
                return {
                    name: dep.name,
                    visibility: dep.visibility,
                    kind,
                    ...(typeof dep.version === "string" ? { version: dep.version } : {})
                };
            })
            : [];

        return {
            schemaVersion: 1,
            id: entry.id,
            name: item.name,
            version: item.version,
            description: item.description,
            category: typeof item.category === "string" ? item.category : "other",
            maintainer,
            authors,
            languages,
            documentationLanguages,
            readme,
            license: typeof item.license === "string" ? item.license : "Unknown",
            targets: stringArray(item.targets, "targets"),
            espIdf: (item.espIdf ?? {}) as ComponentManifest["espIdf"],
            installDirectory,
            component: {
                cmake: "CMakeLists.txt",
                includeDirectories: stringArray(component.includeDirectories, "includeDirectories"),
                publicHeaders: stringArray(component.publicHeaders, "publicHeaders"),
                sources: stringArray(component.sources, "sources")
            },
            dependencies,
            files
        };
    }

    private validateRepositoryPath(value: string): string {
        if (
            value.includes("\\") ||
            value.startsWith("/") ||
            value.split("/").some(part => !part || part === "." || part === "..")
        ) {
            throw new Error("Unsafe repository path: " + value);
        }
        return value;
    }

    private validateRelativeFile(value: string): string {
        const normalized = this.validateRepositoryPath(value);
        if (normalized.length > 240) {
            throw new Error("Component file path is too long.");
        }
        return normalized;
    }

    private validateInstallDirectory(value: string): string {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value) ||
            value === "." || value === "..") {
            throw new Error("Unsafe component install directory: " + value);
        }
        return value;
    }

    private validateInstallPath(value: string): string {
        const normalized = this.validateRepositoryPath(value);
        if (!normalized.startsWith("components/")) {
            throw new Error("Lockfile contains an unsafe installation path.");
        }
        return normalized;
    }

    private resolveInside(root: string, relative: string): string {
        const destination = path.resolve(root, ...relative.split("/"));
        if (!destination.startsWith(root + path.sep)) {
            throw new Error("Resolved path escapes the project directory.");
        }
        return destination;
    }

    private async assertNoSymlinkPath(root: string, relative: string): Promise<void> {
        let current = root;
        const segments = relative.split("/");

        for (let index = 0; index < segments.length; index += 1) {
            current = path.join(current, segments[index]);
            try {
                const info = await lstat(current);
                if (info.isSymbolicLink()) {
                    throw new Error("Refusing to access a symbolic-link path: " + relative);
                }
                if (index < segments.length - 1 && !info.isDirectory()) {
                    throw new Error("Expected a directory in managed path: " + relative);
                }
            } catch (error) {
                if (this.errorCode(error) === "ENOENT") {
                    return;
                }
                throw error;
            }
        }
    }

    private async collectFiles(directory: string): Promise<string[]> {
        const result: string[] = [];

        const visit = async (current: string, prefix: string): Promise<void> => {
            const entries = await readdir(current, { withFileTypes: true });
            for (const entry of entries) {
                const relative = prefix ? prefix + "/" + entry.name : entry.name;
                const absolute = path.join(current, entry.name);

                if (entry.isSymbolicLink()) {
                    throw new Error("Cannot uninstall a component containing symbolic links.");
                }
                if (entry.isDirectory()) {
                    await visit(absolute, relative);
                } else if (entry.isFile()) {
                    result.push(relative);
                } else {
                    throw new Error("Component directory contains an unsupported filesystem entry.");
                }
            }
        };

        await visit(directory, "");
        return result.sort();
    }

    private gitBlobSha1(data: Buffer): string {
        const header = Buffer.from("blob " + data.length + "\0", "utf8");
        return createHash("sha1").update(Buffer.concat([header, data])).digest("hex");
    }

    private urlPath(value: string): string {
        return value.split("/").map(segment => encodeURIComponent(segment)).join("/");
    }

    private asRecord(value: unknown): Record<string, any> {
        if (typeof value !== "object" || value === null || Array.isArray(value)) {
            throw new Error("Unexpected JSON structure from the component marketplace.");
        }
        return value as Record<string, any>;
    }

    private errorCode(error: unknown): string | undefined {
        return typeof error === "object" && error !== null && "code" in error
            ? String((error as NodeJS.ErrnoException).code)
            : undefined;
    }


    private async requestText(url: string): Promise<string> {
        return (await this.requestBuffer(url)).toString("utf8");
    }

private async requestBuffer(url: string, redirects = 0): Promise<Buffer> {
    if (redirects > 5) {
        return Promise.reject(
            new Error("Marketplace exceeded the redirect limit.")
        );
    }

    let target: URL;

    try {
        target = new URL(url);
    } catch {
        return Promise.reject(
            new Error("Invalid marketplace URL: " + url)
        );
    }

    if (target.protocol !== "https:") {
        throw new Error("Marketplace request URL is not an approved GitHub HTTPS endpoint.");
    }

    // Convert pinned raw.githubusercontent.com URLs to the authenticated
    // GitHub Contents API. Anonymous raw URLs cannot read this private repo.
    if (target.hostname === "raw.githubusercontent.com") {
        let segments: string[];
        try {
            segments = target.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        } catch {
            throw new Error("Marketplace URL contains invalid path encoding.");
        }
        if (
            segments.length < 4 ||
            segments[0] !== "YFAs" ||
            segments[1] !== "EspNative" ||
            !/^[a-f0-9]{40}$/i.test(segments[2])
        ) {
            throw new Error("Marketplace raw URL is not a pinned YFAs/EspNative repository file.");
        }

        const commit = segments[2];
        const filePath = segments.slice(3).map(encodeURIComponent).join("/");
        target = new URL(
            "https://api.github.com/repos/" + REPOSITORY +
            "/contents/" + filePath + "?ref=" + encodeURIComponent(commit)
        );
    }

    if (target.hostname !== "api.github.com") {
        throw new Error("Marketplace request host is not an approved GitHub API endpoint.");
    }

    const accessToken = await getGitHubAccessToken();

    return new Promise((resolve, reject) => {
        let settled = false;
        let responseEnded = false;
        let timer: NodeJS.Timeout | undefined;
        let socket: ReturnType<typeof tlsConnect> | undefined;

        const received: Buffer[] = [];
        let receivedSize = 0;

        const cleanup = (): void => {
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
        };

        const fail = (error: Error): void => {
            if (settled) {
                return;
            }

            settled = true;
            cleanup();

            if (socket && !socket.destroyed) {
                socket.destroy();
            }

            reject(error);
        };

        try {
            socket = tlsConnect({
                host: target.hostname,
                port: target.port ? Number(target.port) : 443,
                servername: target.hostname,
                rejectUnauthorized: true,
                ALPNProtocols: ["http/1.1"]
            });

            timer = setTimeout(() => {
                fail(new Error(
                    "Marketplace TLS/HTTP request timed out: " +
                    target.hostname
                ));
            }, 20000);

            socket.on("secureConnect", () => {
                try {
                    const requestPath =
                        (target.pathname || "/") + target.search;

                    const request =
                        `GET ${requestPath} HTTP/1.1\r\n` +
                        `Host: ${target.host}\r\n` +
                        `User-Agent: ESP-Native-VSCode\r\n` +
                        `Authorization: Bearer ${accessToken}\r\n` +
                        `Accept: application/vnd.github.raw\r\n` +
                        `X-GitHub-Api-Version: 2022-11-28\r\n` +
                        `Accept-Encoding: identity\r\n` +
                        `Connection: close\r\n\r\n`;

                    socket!.write(request);
                } catch (error) {
                    fail(
                        error instanceof Error
                            ? error
                            : new Error(String(error))
                    );
                }
            });

            socket.on("data", (chunk: Buffer) => {
                if (settled) {
                    return;
                }

                receivedSize += chunk.length;

                if (receivedSize > 64 * 1024 * 1024) {
                    fail(new Error(
                        "Marketplace response exceeds 64 MB."
                    ));
                    return;
                }

                received.push(Buffer.from(chunk));
            });

            socket.on("end", () => {
                if (settled) {
                    return;
                }

                responseEnded = true;

                try {
                    const raw = Buffer.concat(received, receivedSize);
                    const separator = raw.indexOf(
                        Buffer.from("\r\n\r\n")
                    );

                    if (separator < 0 || separator > 65536) {
                        throw new Error(
                            "Invalid or incomplete HTTP response headers."
                        );
                    }

                    const headerText = raw
                        .subarray(0, separator)
                        .toString("latin1");

                    const lines = headerText.split("\r\n");
                    const statusLine = lines.shift() ?? "";

                    const statusMatch = statusLine.match(
                        /^HTTP\/1\.[01]\s+(\d{3})(?:\s|$)/
                    );

                    if (!statusMatch) {
                        throw new Error(
                            "Invalid HTTP response status: " + statusLine
                        );
                    }

                    const status = Number(statusMatch[1]);

                    const headers: Record<string, string> = {};

                    for (const line of lines) {
                        const colon = line.indexOf(":");

                        if (colon <= 0) {
                            continue;
                        }

                        const name = line
                            .slice(0, colon)
                            .trim()
                            .toLowerCase();

                        const value = line
                            .slice(colon + 1)
                            .trim();

                        headers[name] = headers[name]
                            ? headers[name] + ", " + value
                            : value;
                    }

                    const body = raw.subarray(separator + 4);

                    // Handle HTTP redirects.
                    if (status >= 300 && status < 400) {
                        const location = headers["location"];

                        if (!location) {
                            throw new Error(
                                "HTTP redirect has no Location header."
                            );
                        }

                        const redirect = new URL(location, target);
                        if (
                            redirect.protocol !== "https:" ||
                            !["api.github.com", "raw.githubusercontent.com"].includes(redirect.hostname)
                        ) {
                            throw new Error("Marketplace redirect target is not an approved GitHub HTTPS endpoint.");
                        }
                        const redirectUrl = redirect.toString();

                        settled = true;
                        cleanup();

                        this.requestBuffer(redirectUrl, redirects + 1)
                            .then(resolve, reject);

                        return;
                    }

                    if (status !== 200) {
                        if (status === 401 || status === 403 || status === 404) {
                            throw githubPrivateRepositoryError(
                                status,
                                target.pathname
                            );
                        }
                        throw new Error(
                            `Marketplace HTTP error ${status}: ${target.pathname}`
                        );
                    }

                    let responseBody: Buffer;

                    // Decode HTTP chunked transfer encoding.
                    if (
                        headers["transfer-encoding"]
                            ?.toLowerCase()
                            .includes("chunked")
                    ) {
                        const decoded: Buffer[] = [];
                        let offset = 0;
                        let decodedSize = 0;

                        while (true) {
                            const lineEnd = body.indexOf(
                                "\r\n",
                                offset,
                                "ascii"
                            );

                            if (lineEnd < 0) {
                                throw new Error(
                                    "Incomplete HTTP chunk header."
                                );
                            }

                            const sizeText = body
                                .toString("ascii", offset, lineEnd)
                                .split(";")[0]
                                .trim();

                            if (!/^[0-9a-f]+$/i.test(sizeText)) {
                                throw new Error(
                                    "Invalid HTTP chunk size."
                                );
                            }

                            const chunkSize = Number.parseInt(
                                sizeText,
                                16
                            );

                            offset = lineEnd + 2;

                            if (chunkSize === 0) {
                                if (
                                    body.length >= offset + 2 &&
                                    body[offset] === 13 &&
                                    body[offset + 1] === 10
                                ) {
                                    break;
                                }

                                const trailerEnd = body.indexOf(
                                    "\r\n\r\n",
                                    offset
                                );

                                if (trailerEnd < 0) {
                                    throw new Error(
                                        "Incomplete HTTP chunk trailers."
                                    );
                                }

                                break;
                            }

                            if (
                                !Number.isSafeInteger(chunkSize) ||
                                chunkSize < 0 ||
                                offset + chunkSize + 2 > body.length
                            ) {
                                throw new Error(
                                    "Incomplete HTTP response chunk."
                                );
                            }

                            decodedSize += chunkSize;

                            if (decodedSize > 64 * 1024 * 1024) {
                                throw new Error(
                                    "Decoded marketplace response exceeds 64 MB."
                                );
                            }

                            decoded.push(
                                body.subarray(offset, offset + chunkSize)
                            );

                            offset += chunkSize;

                            if (
                                body[offset] !== 13 ||
                                body[offset + 1] !== 10
                            ) {
                                throw new Error(
                                    "Invalid HTTP chunk terminator."
                                );
                            }

                            offset += 2;
                        }

                        responseBody = Buffer.concat(
                            decoded,
                            decodedSize
                        );
                    } else {
                        const lengthHeader = headers["content-length"];

                        if (lengthHeader !== undefined) {
                            const contentLength = Number(lengthHeader);

                            if (
                                !Number.isSafeInteger(contentLength) ||
                                contentLength < 0 ||
                                contentLength > 64 * 1024 * 1024
                            ) {
                                throw new Error(
                                    "Invalid HTTP Content-Length."
                                );
                            }

                            if (body.length < contentLength) {
                                throw new Error(
                                    "Marketplace response body is incomplete."
                                );
                            }

                            responseBody = body.subarray(
                                0,
                                contentLength
                            );
                        } else {
                            responseBody = body;
                        }
                    }

                    settled = true;
                    cleanup();
                    resolve(responseBody);

                } catch (error) {
                    fail(
                        error instanceof Error
                            ? error
                            : new Error(String(error))
                    );
                }
            });

            socket.on("error", (error) => {
                fail(new Error(
                    "Marketplace TLS connection failed: " + error.message
                ));
            });

            socket.on("close", () => {
                if (!responseEnded && !settled) {
                    fail(new Error(
                        "Marketplace connection closed before response completed."
                    ));
                }
            });

        } catch (error) {
            fail(
                error instanceof Error
                    ? error
                    : new Error(String(error))
            );
        }
    });
}

}
