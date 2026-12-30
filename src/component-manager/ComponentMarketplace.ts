import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { connect as tlsConnect } from "node:tls";
import { lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";

export interface ComponentManifest {
    schemaVersion: number;
    id: string;
    name: string;
    version: string;
    description: string;
    category: string;
    maintainer: string;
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
    dependencies: Array<{ name: string; visibility: "public" | "private" }>;
    files: Array<{ path: string; gitBlobSha1: string }>;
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
const API_ROOT = "https://api.github.com";
const RAW_ROOT = "https://raw.githubusercontent.com";
const LOCK_NAME = "esp-native.lock.json";

export class ComponentMarketplace {

public async getCatalog(): Promise<CatalogComponent[]> {
    const commitData = this.asRecord(await this.requestJson(
        API_ROOT + "/repos/" + REPOSITORY + "/commits/main"
    ));

    const commit = commitData.sha;

    if (typeof commit !== "string" || !/^[a-f0-9]{40}$/i.test(commit)) {
        throw new Error("GitHub returned an invalid marketplace commit SHA.");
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


    public async getInstalled(workspaceRoot: string): Promise<InstalledComponent[]> {
        const lock = await this.readLock(workspaceRoot);
        return Object.values(lock.components).sort((a, b) => a.name.localeCompare(b.name));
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

        try {
            await mkdir(stagingDirectory, { recursive: true });

            for (const file of manifest.files) {
                const relative = this.validateRelativeFile(file.path);
                const bytes = await this.requestBuffer(
                    RAW_ROOT + "/" + REPOSITORY + "/" + component.commit + "/" +
                    this.urlPath("components/" + component.repositoryPath + "/" + relative)
                );

                if (this.gitBlobSha1(bytes).toLowerCase() !== file.gitBlobSha1.toLowerCase()) {
                    throw new Error("Integrity verification failed for " + manifest.id + "/" + relative);
                }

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
                files: manifest.files.map(file => file.path)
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
        const actualFiles = await this.collectFiles(targetDirectory);
        const expectedFiles = installed.files.map(file => this.validateRelativeFile(file)).sort();

        if (
            actualFiles.length !== expectedFiles.length ||
            actualFiles.some((file, index) => file !== expectedFiles[index])
        ) {
            throw new Error(
                "Cannot safely uninstall " + installed.name +
                ": its directory contains missing or user-added files. No files were removed."
            );
        }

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
                !/^[a-f0-9]{40}$/i.test(file.gitBlobSha1)
            ) {
                throw new Error(entry.id + ": invalid file integrity entry.");
            }
            return {
                path: this.validateRelativeFile(file.path),
                gitBlobSha1: file.gitBlobSha1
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

        const dependencies = Array.isArray(item.dependencies)
            ? item.dependencies.map((value: unknown) => {
                const dep = this.asRecord(value);
                if (
                    typeof dep.name !== "string" ||
                    (dep.visibility !== "public" && dep.visibility !== "private")
                ) {
                    throw new Error(entry.id + ": invalid dependency declaration.");
                }
                return { name: dep.name, visibility: dep.visibility };
            })
            : [];

        return {
            schemaVersion: 1,
            id: entry.id,
            name: item.name,
            version: item.version,
            description: item.description,
            category: typeof item.category === "string" ? item.category : "other",
            maintainer: typeof item.maintainer === "string" ? item.maintainer : "Unknown",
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

    private async requestJson(url: string): Promise<unknown> {
        return JSON.parse(await this.requestText(url));
    }

    private async requestText(url: string): Promise<string> {
        return (await this.requestBuffer(url)).toString("utf8");
    }

private requestBuffer(url: string, redirects = 0): Promise<Buffer> {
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
        return Promise.reject(
            new Error("Only HTTPS marketplace URLs are permitted.")
        );
    }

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
                        `Accept: application/vnd.github+json\r\n` +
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

                        const redirectUrl = new URL(location, target).toString();

                        settled = true;
                        cleanup();

                        this.requestBuffer(redirectUrl, redirects + 1)
                            .then(resolve, reject);

                        return;
                    }

                    if (status !== 200) {
                        throw new Error(
                            `Marketplace HTTP error ${status}: ${target.href}`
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
