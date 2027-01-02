import * as path from "node:path";
import { access, mkdir, readFile, readdir, rename, rm } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { ProcessRunner } from "../core/ProcessRunner";
import { PythonManager } from "./PythonManager";
import { EnvironmentManager } from "./EnvironmentManager";
import { StatusBarManager } from "../statusbar/StatusBarManager";
import { loadMarketplaceRegistry, isToolAllowed, isVersionAllowed, type MarketplaceRegistry } from "../marketplace/MarketplaceRegistry";
import { requestGitHubApi, requestPublicGitHubRaw } from "../marketplace/GitHubAuthentication";

interface EspIdfRelease {
    readonly tag_name: string;
    readonly published_at?: string;
    readonly prerelease?: boolean;
    readonly draft?: boolean;
}

interface ToolVersion {
    readonly name: string;
    readonly status?: string;
    readonly [platform: string]: unknown;
}

interface ToolDefinition {
    readonly name: string;
    readonly description?: string;
    readonly install?: string;
    readonly supported_targets?: readonly string[];
    readonly export_paths?: readonly (readonly string[])[];
    readonly versions?: readonly ToolVersion[];
}

interface ToolManifest {
    readonly tools?: readonly ToolDefinition[];
}

interface PythonVersionChoice {
    readonly id: string;
    readonly tag: string;
    readonly version: string;
    readonly sha256: string;
}

// Cache the large official release feed and share concurrent requests across marketplace views.
const ESP_IDF_RELEASE_CACHE_TTL_MS = 5 * 60_000;
let cachedEspIdfReleases: { readonly expiresAt: number; readonly releases: EspIdfRelease[] } | undefined;
let espIdfReleaseRequest: Promise<EspIdfRelease[]> | undefined;

export interface InstalledEnvironmentItem {
    readonly category: "ESP-IDF SDK" | "Python Runtime" | "ESP-IDF Tool";
    readonly name: string;
    readonly version: string;
    readonly path: string;
    readonly active: boolean;
}

export class EnvironmentToolsMarketplace implements vscode.Disposable {
    private readonly pythonManager: PythonManager;
    private readonly command: vscode.Disposable;
    private readonly manageVersionsCommand: vscode.Disposable;

    public constructor(
        private readonly runner: ProcessRunner,
        private readonly environment: EnvironmentManager,
        private readonly status: StatusBarManager,
        private readonly output: vscode.OutputChannel
    ) {
        this.pythonManager = new PythonManager(runner);
        const runBrowse = (category?: string, toolName?: string): Promise<void> => {
            this.output.appendLine(
                "[ENVIRONMENT MARKETPLACE] Requested category=" +
                (category ?? "picker") + ", tool=" + (toolName ?? "all") + "."
            );
            return this.browse(category, toolName).catch(error => {
                this.showError(error);
            });
        };
        this.command = vscode.commands.registerCommand(
            "espNative.browseEnvironmentTools",
            (category?: string, toolName?: string) => runBrowse(category, toolName)
        );
        this.manageVersionsCommand = vscode.commands.registerCommand(
            "espNative.manageEnvironmentVersions",
            (category?: string, toolName?: string) => runBrowse(category, toolName)
        );
    }

    private showError(error: unknown): void {
        const message = error instanceof Error ? error.message : String(error);
        this.output.appendLine("[ENVIRONMENT MARKETPLACE] " + message);
        void vscode.window.showErrorMessage(message);
    }

    private config(): vscode.WorkspaceConfiguration {
        return vscode.workspace.getConfiguration("espNative");
    }

    private getPaths(): { idfPath: string; toolsPath: string; pythonEnvPath: string; pythonPath: string } {
        const config = this.config();
        const idfPath = config.get<string>("idfPath", "");
        const toolsPath = config.get<string>("toolsPath", "");
        const pythonPath = config.get<string>("pythonPath", "");
        const configuredPythonEnvPath = config.get<string>("pythonEnvPath", "");
        const pythonEnvPath = configuredPythonEnvPath.trim() ||
            path.join(toolsPath, "python_env", "idf");
        if (!idfPath || !toolsPath) {
            throw new Error(vscode.l10n.t(
                "Configure espNative.idfPath and espNative.toolsPath before using the Environment Tools Marketplace."
            ));
        }
        return { idfPath: path.resolve(idfPath), toolsPath: path.resolve(toolsPath), pythonEnvPath: path.resolve(pythonEnvPath), pythonPath };
    }

    private async fetchJson(url: string): Promise<unknown> {
        const target = new URL(url);
        if (target.protocol !== "https:" || target.hostname !== "api.github.com") {
            throw new Error("Environment Marketplace rejected an untrusted metadata URL.");
        }
        const content = await requestGitHubApi(
            target.toString(),
            "application/vnd.github+json"
        );
        return JSON.parse(content.toString("utf8")) as unknown;
    }

    private async fetchUpstreamText(url: string): Promise<string> {
        const target = new URL(url);
        if (
            target.protocol !== "https:" ||
            target.hostname !== "raw.githubusercontent.com" ||
            !target.pathname.startsWith("/espressif/esp-idf/")
        ) {
            throw new Error("Environment Marketplace rejected an untrusted upstream checksum URL.");
        }
        const content = await requestPublicGitHubRaw(target.toString());
        return content.toString("utf8");
    }

    private async verifyOfficialToolChecksumMetadata(
        idfPath: string,
        toolName: string,
        versionName: string,
        platform: string
    ): Promise<{ readonly sha256: string; readonly size: number; readonly url: string; readonly commit: string; readonly toolsJsonSha256: string }> {
        const idfVersion = await this.readIdfVersion(idfPath);
        const tag = "v" + idfVersion;
        const commitData = await this.fetchJson(
            "https://api.github.com/repos/espressif/esp-idf/commits/" + encodeURIComponent(tag)
        ) as { sha?: unknown };

        if (typeof commitData.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commitData.sha)) {
            throw new Error("Official Espressif metadata did not return a valid commit for " + tag + ".");
        }

        const upstreamText = await this.fetchUpstreamText(
            "https://raw.githubusercontent.com/espressif/esp-idf/" +
            commitData.sha + "/tools/tools.json"
        );
        const localText = await readFile(path.join(idfPath, "tools", "tools.json"), "utf8");
        // Git may normalize LF to CRLF on Windows. Normalize line endings only;
        // the JSON content, values, and property order remain fully checksum-bound.
        const normalizedUpstream = upstreamText.replace(/\r\n/g, "\n");
        const normalizedLocal = localText.replace(/\r\n/g, "\n");
        const upstreamDigest = createHash("sha256").update(normalizedUpstream, "utf8").digest("hex");
        const localDigest = createHash("sha256").update(normalizedLocal, "utf8").digest("hex");

        if (localDigest !== upstreamDigest) {
            throw new Error(
                "Local tools/tools.json does not match the original Espressif ESP-IDF " + tag +
                " metadata. Local SHA-256: " + localDigest +
                "; official SHA-256: " + upstreamDigest +
                ". Tool installation was blocked."
            );
        }

        const manifest = JSON.parse(upstreamText) as ToolManifest;
        if (!Array.isArray(manifest.tools)) {
            throw new Error("Official Espressif tools.json has an invalid schema.");
        }
        const definition = manifest.tools.find((item: ToolDefinition) => item.name === toolName);
        const version = definition?.versions?.find((item: ToolVersion) => item.name === versionName);
        const platformData = version?.[platform];
        if (typeof platformData !== "object" || platformData === null) {
            throw new Error(
                "Official Espressif tools.json has no " + platform + " download for " +
                toolName + "@" + versionName + "."
            );
        }

        const download = platformData as Record<string, unknown>;
        if (
            typeof download.sha256 !== "string" ||
            !/^[a-f0-9]{64}$/i.test(download.sha256) ||
            typeof download.size !== "number" ||
            !Number.isSafeInteger(download.size) ||
            download.size <= 0 ||
            typeof download.url !== "string"
        ) {
            throw new Error("Official Espressif metadata has an invalid SHA-256 download record.");
        }
        const downloadUrl = new URL(download.url);
        if (downloadUrl.protocol !== "https:") {
            throw new Error("Official Espressif tool metadata contains a non-HTTPS download URL.");
        }

        return {
            sha256: download.sha256.toLowerCase(),
            size: download.size,
            url: downloadUrl.toString(),
            commit: commitData.sha,
            toolsJsonSha256: upstreamDigest
        };
    }

    private async runProgress<T>(
        title: string,
        operation: (token: vscode.CancellationToken) => Promise<T>
    ): Promise<T> {
        return vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title, cancellable: true },
            async (_progress, token) => operation(token)
        );
    }

    private async browse(category?: string, toolName?: string): Promise<void> {
        const snapshot = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Loading unified ESP Native Marketplace catalog"),
                cancellable: false
            },
            () => loadMarketplaceRegistry()
        );
        this.output.appendLine(
            "[ENVIRONMENT MARKETPLACE] Loaded catalog commit " + snapshot.commit + "."
        );
        const availableCategories = [
            { label: "ESP-IDF SDK", description: vscode.l10n.t("Install another official ESP-IDF release side by side."), value: "idf" },
            { label: "Python Runtime", description: vscode.l10n.t("Install and select a Python version for ESP-IDF."), value: "python" },
            { label: vscode.l10n.t("ESP-IDF Tools"), description: vscode.l10n.t("Manage Ninja, CMake, compiler toolchains and other IDF tools."), value: "tools" }
        ];
        const selectedCategory = category
            ? availableCategories.find(item => item.value === category)
            : await vscode.window.showQuickPick(
                availableCategories,
                { title: vscode.l10n.t("Unified ESP Native Marketplace"), placeHolder: vscode.l10n.t("Choose a development tool category"), matchOnDescription: true }
            );
        if (!selectedCategory) return;

        if (selectedCategory.value === "idf") {
            await this.browseIdf(snapshot.registry);
        } else if (selectedCategory.value === "python") {
            await this.browsePython(snapshot.registry);
        } else {
            await this.browseIdfTools(snapshot.registry, toolName);
        }
    }

    private async browseIdf(registry: MarketplaceRegistry): Promise<void> {
        const paths = this.getPaths();
        const releases = await this.runProgress(
            vscode.l10n.t("Loading official ESP-IDF releases"),
            async () => {
                const now = Date.now();
                if (cachedEspIdfReleases && cachedEspIdfReleases.expiresAt > now) {
                    this.output.appendLine("[ENVIRONMENT MARKETPLACE] Reusing cached ESP-IDF release metadata.");
                    return cachedEspIdfReleases.releases.filter(item =>
                        isVersionAllowed(item.tag_name.replace(/^v/, ""), registry.environment.espIdf)
                    );
                }
                if (!espIdfReleaseRequest) {
                    const pending = (async () => {
                        const data = await this.fetchJson("https://api.github.com/repos/espressif/esp-idf/releases?per_page=100");
                        if (!Array.isArray(data)) throw new Error("Unexpected ESP-IDF release metadata.");
                        return (data as EspIdfRelease[]).filter(item =>
                            item && typeof item.tag_name === "string" &&
                            /^v\d+\.\d+\.\d+$/.test(item.tag_name) &&
                            item.draft !== true && item.prerelease !== true
                        );
                    })();
                    espIdfReleaseRequest = pending;
                    pending.then(
                        value => {
                            cachedEspIdfReleases = { releases: value, expiresAt: Date.now() + ESP_IDF_RELEASE_CACHE_TTL_MS };
                            if (espIdfReleaseRequest === pending) espIdfReleaseRequest = undefined;
                        },
                        () => { if (espIdfReleaseRequest === pending) espIdfReleaseRequest = undefined; }
                    );
                }
                const allReleases = await espIdfReleaseRequest;
                return allReleases.filter(item =>
                    isVersionAllowed(item.tag_name.replace(/^v/, ""), registry.environment.espIdf)
                );
            }
        );
        if (releases.length === 0) throw new Error(vscode.l10n.t("No stable ESP-IDF releases were returned."));
        const current = await this.readIdfVersion(paths.idfPath).catch(() => "");
        const selected = await vscode.window.showQuickPick(
            releases.map(release => ({
                label: release.tag_name.replace(/^v/, ""),
                description: release.tag_name === "v" + current ? vscode.l10n.t("Currently selected") : release.published_at?.slice(0, 10) ?? "",
                detail: release.tag_name === "v" + current ? vscode.l10n.t("This SDK is currently configured for this workspace.") : vscode.l10n.t("Official Espressif stable release"),
                tag: release.tag_name
            })),
            { title: vscode.l10n.t("Select ESP-IDF version"), placeHolder: vscode.l10n.t("Choose a stable ESP-IDF release"), matchOnDescription: true }
        );
        if (!selected) return;

        const version = selected.tag.replace(/^v/, "");
        if (current === version) {
            await this.activateIdf(paths.idfPath, paths);
            return;
        }
        const parent = path.dirname(paths.idfPath);
        const destination = path.join(parent, "esp-idf-" + version);
        const existing = await access(destination).then(() => true, () => false);
        if (existing) {
            const existingVersion = await this.readIdfVersion(destination).catch(() => "");
            if (existingVersion !== version) {
                throw new Error(vscode.l10n.t("The destination already exists and is not a valid ESP-IDF {0} installation: {1}", version, destination));
            }
            await this.activateIdf(destination, paths);
            return;
        }

        const answer = await vscode.window.showWarningMessage(
            vscode.l10n.t("Install ESP-IDF {0} into a separate directory? Existing SDKs will not be removed. Git and network access are required.", version),
            { modal: true },
            vscode.l10n.t("Install Version")
        );
        if (answer !== vscode.l10n.t("Install Version")) return;

        await this.runProgress(vscode.l10n.t("Installing ESP-IDF {0}", version), async token => {
            const metadata = await this.fetchJson("https://api.github.com/repos/espressif/esp-idf/commits/" + encodeURIComponent(selected.tag)) as { sha?: unknown };
            if (typeof metadata.sha !== "string" || !/^[a-f0-9]{40}$/i.test(metadata.sha)) {
                throw new Error("GitHub returned an invalid ESP-IDF release commit.");
            }
            await mkdir(parent, { recursive: true });
            const staging = path.join(parent, ".esp-native-idf-" + randomUUID());
            try {
                const clone = await this.runner.run({
                    command: "git",
                    args: ["clone", "--quiet", "--branch", selected.tag, "--depth", "1", "--recursive", "https://github.com/espressif/esp-idf.git", staging],
                    cwd: parent,
                    env: { ...process.env },
                    cancellationToken: token,
                    maxOutputCharacters: 500_000,
                    onOutput: (_stream, data) => this.output.append(data)
                });
                if (clone.exitCode !== 0) throw new Error("ESP-IDF clone failed:\n" + clone.stderr + "\n" + clone.stdout);
                const head = await this.runner.run({
                    command: "git",
                    args: ["-C", staging, "rev-parse", "HEAD"],
                    cwd: parent,
                    env: { ...process.env },
                    cancellationToken: token,
                    maxOutputCharacters: 4096
                });
                if (head.exitCode !== 0 || head.stdout.trim().toLowerCase() !== metadata.sha.toLowerCase()) {
                    throw new Error("ESP-IDF checkout commit does not match the official GitHub release commit. Installation was rejected.");
                }
                const actualVersion = await this.readIdfVersion(staging);
                if (actualVersion !== version) throw new Error("ESP-IDF version in the downloaded source does not match the selected release.");
                await rename(staging, destination);
            } finally {
                await rm(staging, { recursive: true, force: true }).catch(() => undefined);
            }
        });
        await this.activateIdf(destination, paths);
    }

    private async activateIdf(
        idfPath: string,
        previous: { toolsPath: string; pythonEnvPath: string; pythonPath: string }
    ): Promise<void> {
        await this.config().update("idfPath", idfPath, vscode.ConfigurationTarget.Workspace);
        const idfVersion = await this.readIdfVersion(idfPath);
        const pythonInfo = await this.pythonManager.discover(previous.pythonPath || undefined);
        const pythonEnvPath = path.join(
            path.dirname(previous.pythonEnvPath),
            "idf" + idfVersion + "_py" + pythonInfo.major + "." + pythonInfo.minor
        );
        await this.config().update("pythonEnvPath", pythonEnvPath, vscode.ConfigurationTarget.Workspace);
        await this.applyEnvironment();
    }

    private async readIdfVersion(idfPath: string): Promise<string> {
        const file = path.join(idfPath, "tools", "cmake", "version.cmake");
        const content = await readFile(file, "utf8");
        const get = (key: string): string | undefined =>
            content.match(new RegExp("set\\s*\\(\\s*IDF_VERSION_" + key + "\\s+(\\d+)\\s*\\)", "i"))?.[1];
        const major = get("MAJOR"), minor = get("MINOR"), patch = get("PATCH");
        if (!major || !minor || !patch) throw new Error("Could not determine the ESP-IDF version from " + file);
        return major + "." + minor + "." + patch;
    }

    private async browsePython(registry: MarketplaceRegistry): Promise<void> {
        if (process.platform !== "win32") {
            throw new Error(vscode.l10n.t("Python runtime installation through the official Python Install Manager is currently supported on Windows only."));
        }
        const paths = this.getPaths();
        const manager = await this.findPythonManager();
        const versions = manager.versions.filter(item =>
            isVersionAllowed(item.version, registry.environment.python)
        );
        if (versions.length === 0) throw new Error(vscode.l10n.t("The Python Install Manager did not return any installable Python versions."));
        const current = paths.pythonPath
            ? await this.pythonManager.discover(paths.pythonPath).catch(() => undefined)
            : undefined;
        const selected = await vscode.window.showQuickPick(
            versions.map(item => ({
                label: item.version,
                description: current?.version === item.version ? vscode.l10n.t("Currently selected") : item.tag,
                detail: "SHA-256: " + item.sha256,
                id: item.id,
                tag: item.tag,
                version: item.version,
                sha256: item.sha256
            })),
            { title: vscode.l10n.t("Select Python version"), placeHolder: vscode.l10n.t("Choose an official Python 3 runtime"), matchOnDescription: true }
        );
        if (!selected) return;

        if (current?.version === selected.version) {
            await this.applyEnvironment();
            return;
        }
        const parent = path.dirname(paths.pythonEnvPath);
        const target = path.join(parent, "runtimes", selected.tag.replace(/[^A-Za-z0-9._-]/g, "_"));
        const executable = path.join(target, "python.exe");
        const installed = await access(executable).then(() => true, () => false);
        if (!installed) {
            this.output.appendLine(
                "[CHECKSUM] Python package " + selected.id +
                " from the official python.org index has SHA-256 " + selected.sha256 +
                ". The official Python Install Manager will validate the package archive."
            );
            const answer = await vscode.window.showWarningMessage(
                vscode.l10n.t("Install Python {0} in the ESP Native runtimes folder? The existing Python installations will not be changed.", selected.version),
                { modal: true },
                vscode.l10n.t("Install Version")
            );
            if (answer !== vscode.l10n.t("Install Version")) return;
            await this.runProgress(vscode.l10n.t("Installing Python {0}", selected.version), async token => {
                await mkdir(path.dirname(target), { recursive: true });
                const result = await this.runner.run({
                    command: manager.command,
                    args: ["install", "--by-id", "--source=https://www.python.org/ftp/python/index-windows.json", "--target=" + target, selected.id],
                    cwd: parent,
                    env: { ...process.env },
                    cancellationToken: token,
                    maxOutputCharacters: 300_000,
                    onOutput: (_stream, data) => this.output.append(data)
                });
                if (result.exitCode !== 0) throw new Error("Python installation failed:\n" + result.stderr + "\n" + result.stdout);
                await access(executable).catch(() => {
                    throw new Error("Python Install Manager completed, but python.exe was not found in the selected target directory.");
                });
            });
        }
        const installedInfo = await this.pythonManager.discover(executable);
        const idfVersion = await this.readIdfVersion(paths.idfPath);
        const pythonEnvPath = path.join(
            parent,
            "idf" + idfVersion + "_py" + installedInfo.major + "." + installedInfo.minor
        );
        await this.config().update("pythonPath", executable, vscode.ConfigurationTarget.Workspace);
        await this.config().update("pythonEnvPath", pythonEnvPath, vscode.ConfigurationTarget.Workspace);
        await this.applyEnvironment();
    }

    private async findPythonManager(): Promise<{ command: string; versions: PythonVersionChoice[] }> {
        const commands = process.platform === "win32" ? ["pymanager", "py"] : [];
        const diagnostics: string[] = [];
        for (const command of commands) {
            const result = await this.runner.run({
                command,
                args: ["list", "--online", "--one", "--source=https://www.python.org/ftp/python/index-windows.json", "--format=json"],
                cwd: process.env.USERPROFILE ?? process.cwd(),
                env: { ...process.env },
                maxOutputCharacters: 200_000
            }).catch(error => {
                diagnostics.push(command + ": " + (error instanceof Error ? error.message : String(error)));
                return undefined;
            });
            if (!result) continue;
            if (result.exitCode !== 0) {
                diagnostics.push(command + " exited " + result.exitCode + (result.stderr.trim() ? ": " + result.stderr.trim().slice(0, 500) : ""));
                continue;
            }
            const versions = this.parsePythonVersions(result.stdout);
            if (versions.length > 0) {
                this.output.appendLine("[ENVIRONMENT MARKETPLACE] Python Install Manager resolved as '" + command + "'; " + versions.length + " verified feed entries found.");
                return { command, versions };
            }
            diagnostics.push(command + " returned JSON with no supported version/SHA-256 entries (" + result.stdout.slice(0, 700).replace(/\s+/g, " ") + ")");
        }
        const detail = diagnostics.length ? " Diagnostics: " + diagnostics.join(" | ") : "";
        throw new Error(vscode.l10n.t("Python Install Manager was not found or did not provide a compatible online version list. Install/update the official Python Install Manager, then restart VS Code.") + detail);
    }

    private parsePythonVersions(text: string): PythonVersionChoice[] {
        let parsed: unknown;
        try { parsed = JSON.parse(text); } catch { return []; }
        const root = typeof parsed === "object" && parsed !== null
            ? parsed as Record<string, unknown>
            : undefined;
        const versions = Array.isArray(parsed)
            ? parsed
            : Array.isArray(root?.versions)
                ? root.versions
                : Array.isArray(root?.results)
                    ? root.results
                    : Array.isArray(root?.installations)
                        ? root.installations
                        : [];
        const found = new Map<string, PythonVersionChoice>();

        for (const value of versions) {
            if (typeof value !== "object" || value === null) continue;
            const record = value as Record<string, unknown>;
            if (
                record.prerelease === true ||
                record.isPrerelease === true ||
                record.prerelease === "true"
            ) continue;

            const id = typeof record.id === "string" ? record.id : "";
            const tag = typeof record.tag === "string" ? record.tag : "";
            const sortVersion = typeof record["sort-version"] === "string"
                ? record["sort-version"]
                : "";
            const version = [sortVersion, tag, record.version]
                .find(item => typeof item === "string" && /^3\.\d+(?:\.\d+){0,2}$/.test(item));
            const hash = typeof record.hash === "object" && record.hash !== null
                ? record.hash as Record<string, unknown>
                : {};
            const sha256Value = typeof hash.sha256 === "string"
                ? hash.sha256
                : typeof record.sha256 === "string"
                    ? record.sha256
                    : typeof record["sha-256"] === "string"
                        ? record["sha-256"]
                        : "";
            const sha256 = sha256Value.toLowerCase();

            // Only publish packages with an upstream SHA-256 digest. PyManager
            // will resolve this exact feed entry by ID and verify the archive.
            if (
                !id ||
                typeof version !== "string" ||
                !/^3\.\d+(?:\.\d+){0,2}$/.test(version) ||
                !/^[a-f0-9]{64}$/.test(sha256)
            ) continue;

            found.set(id, { id, tag: tag || version, version, sha256 });
        }

        return [...found.values()].sort((a, b) => {
            const left = a.version.split(".").map(Number);
            const right = b.version.split(".").map(Number);
            for (let i = 0; i < Math.max(left.length, right.length); i++) {
                const delta = (right[i] ?? 0) - (left[i] ?? 0);
                if (delta !== 0) return delta;
            }
            return a.id.localeCompare(b.id);
        });
    }

    private platformKey(): string {
        if (process.platform === "win32") return process.arch === "arm64" ? "win-arm64" : process.arch === "ia32" ? "win32" : "win64";
        if (process.platform === "darwin") return process.arch === "arm64" ? "macos-arm64" : "macos";
        if (process.platform === "linux") return process.arch === "arm64" ? "linux-arm64" : process.arch === "ia32" ? "linux-i686" : "linux-amd64";
        throw new Error("This operating system is not supported by the ESP-IDF tool catalog.");
    }

    private async browseIdfTools(registry: MarketplaceRegistry, preferredToolName?: string): Promise<void> {
        const paths = this.getPaths();
        const manifestPath = path.join(paths.idfPath, "tools", "tools.json");
        const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ToolManifest;
        if (!Array.isArray(manifest.tools)) throw new Error("ESP-IDF tools.json is invalid.");
        const manifestTools = manifest.tools as readonly ToolDefinition[];
        const platform = this.platformKey();
        const target = this.config().get<string>("target", "esp32s3");
        const tools: ToolDefinition[] = manifestTools.filter(tool =>
            tool.install !== "never" &&
            (!preferredToolName || tool.name === preferredToolName) &&
            (!tool.supported_targets?.length || tool.supported_targets.includes("all") || tool.supported_targets.includes(target)) &&
            Array.isArray(tool.versions) &&
            tool.versions.some(version =>
                version.name &&
                isToolAllowed(tool.name, version.name, registry.environment.idfTools) &&
                typeof version[platform] === "object"
            )
        );
        const selectedVersions = this.config().get<Record<string, string>>("toolVersions", {});
        const selectedTool = await vscode.window.showQuickPick(
            await Promise.all(tools.map(async tool => {
                const installed = (await Promise.all((tool.versions ?? []).map(async version =>
                    access(path.join(paths.toolsPath, "tools", tool.name, version.name)).then(() => version.name, () => undefined)
                ))).filter((value): value is string => !!value);
                const active = selectedVersions[tool.name];
                return {
                    label: tool.name,
                    description: active ? vscode.l10n.t("Selected: {0}", active) : installed.length ? vscode.l10n.t("Installed: {0}", installed.join(", ")) : vscode.l10n.t("Not installed"),
                    detail: tool.description ?? "",
                    tool,
                    installed
                };
            })),
            { title: vscode.l10n.t("Select ESP-IDF tool"), placeHolder: vscode.l10n.t("Search Ninja, CMake, compiler toolchains and more"), matchOnDescription: true, matchOnDetail: true }
        );
        if (!selectedTool) return;
        const versions: ToolVersion[] = [...(selectedTool.tool.versions ?? [])]
            .filter((version: ToolVersion) =>
                isToolAllowed(selectedTool.tool.name, version.name, registry.environment.idfTools) &&
                typeof version[platform] === "object"
            )
            .sort((a, b) => {
                if (a.status === "recommended" && b.status !== "recommended") return -1;
                if (b.status === "recommended" && a.status !== "recommended") return 1;
                return b.name.localeCompare(a.name, undefined, { numeric: true });
            });
        const active = selectedVersions[selectedTool.tool.name];
        const selected = await vscode.window.showQuickPick(
            versions.map(version => ({
                label: version.name,
                description: version.name === active ? vscode.l10n.t("Currently selected") : selectedTool.installed.includes(version.name) ? vscode.l10n.t("Installed") : "",
                detail: version.status ?? "",
                version: version.name
            })),
            { title: vscode.l10n.t("Select {0} version", selectedTool.tool.name), placeHolder: vscode.l10n.t("Choose the version to install or activate") }
        );
        if (!selected) return;

        const officialChecksum = await this.verifyOfficialToolChecksumMetadata(
            paths.idfPath,
            selectedTool.tool.name,
            selected.version,
            platform
        );
        this.output.appendLine(
            "[CHECKSUM] Verified official Espressif tools.json for ESP-IDF " +
            await this.readIdfVersion(paths.idfPath) +
            " (SHA-256 " + officialChecksum.toolsJsonSha256 + ")."
        );
        this.output.appendLine(
            "[CHECKSUM] " + selectedTool.tool.name + "@" + selected.version +
            " original download SHA-256: " + officialChecksum.sha256 +
            "; expected size: " + officialChecksum.size +
            " bytes; source: " + officialChecksum.url
        );

        const versionPath = path.join(paths.toolsPath, "tools", selectedTool.tool.name, selected.version);
        const isInstalled = await access(versionPath).then(() => true, () => false);
        if (!isInstalled) {
            const answer = await vscode.window.showWarningMessage(
                vscode.l10n.t("Install {0} version {1} using the official ESP-IDF installer? The installer verifies the download checksum.", selectedTool.tool.name, selected.version),
                { modal: true },
                vscode.l10n.t("Install Version")
            );
            if (answer !== vscode.l10n.t("Install Version")) return;

            const python = await this.pythonManager.discover(paths.pythonPath || undefined);
            const idfTools = path.join(paths.idfPath, "tools", "idf_tools.py");
            const target = this.config().get<string>("target", "esp32s3");
            await this.runProgress(vscode.l10n.t("Installing {0} {1}", selectedTool.tool.name, selected.version), async token => {
                const result = await this.runner.run({
                    command: python.executable,
                    args: [idfTools, "--non-interactive", "install", "--targets=" + target, selectedTool.tool.name + "@" + selected.version],
                    cwd: paths.idfPath,
                    env: { ...process.env, IDF_PATH: paths.idfPath, IDF_TOOLS_PATH: paths.toolsPath },
                    cancellationToken: token,
                    maxOutputCharacters: 500_000,
                    onOutput: (_stream, data) => this.output.append(data)
                });
                if (result.exitCode !== 0) throw new Error("ESP-IDF tool installation failed:\n" + result.stderr + "\n" + result.stdout);
            });
        }

        const updated = { ...selectedVersions, [selectedTool.tool.name]: selected.version };
        await this.config().update("toolVersions", updated, vscode.ConfigurationTarget.Workspace);
        await this.applyEnvironment();
    }

    private async validateToolSelectionsForSdk(idfPath: string): Promise<void> {
        const config = this.config();
        const selected = config.get<Record<string, string>>("toolVersions", {});
        const manifest = JSON.parse(await readFile(path.join(idfPath, "tools", "tools.json"), "utf8")) as ToolManifest;
        if (!Array.isArray(manifest.tools)) throw new Error("ESP-IDF tools.json is invalid.");
        const platform = this.platformKey();
        const target = config.get<string>("target", "esp32s3");
        const manifestTools = manifest.tools as readonly ToolDefinition[];
        const definitions = new Map(manifestTools.map((tool: ToolDefinition) => [tool.name, tool]));
        const compatible: Record<string, string> = {};
        const removed: string[] = [];
        for (const [name, version] of Object.entries(selected)) {
            const definition = definitions.get(name);
            const supportsTarget = !definition?.supported_targets?.length ||
                definition.supported_targets.includes("all") ||
                definition.supported_targets.includes(target);
            const supportsVersion = definition?.versions?.some((item: ToolVersion) =>
                item.name === version && typeof item[platform] === "object"
            ) === true;
            if (supportsTarget && supportsVersion) compatible[name] = version;
            else removed.push(name + "@" + version);
        }
        if (removed.length > 0) {
            await config.update("toolVersions", compatible, vscode.ConfigurationTarget.Workspace);
            this.output.appendLine("[ENVIRONMENT MARKETPLACE] Removed versions not supported by the selected SDK/platform/target: " + removed.join(", "));
            void vscode.window.showWarningMessage(
                vscode.l10n.t("Some selected tool versions are unavailable in the chosen ESP-IDF SDK and were cleared: {0}", removed.join(", "))
            );
        }
    }

    private async applyEnvironment(): Promise<void> {
        const paths = this.getPaths();
        await this.validateToolSelectionsForSdk(paths.idfPath);
        const config = this.config();
        const state = await this.runProgress(
            vscode.l10n.t("Activating selected environment versions"),
            async token => this.environment.setup({
                idfPath: paths.idfPath,
                toolsPath: paths.toolsPath,
                pythonPath: config.get<string>("pythonPath", "") || undefined,
                pythonEnvPath: paths.pythonEnvPath,
                installTools: config.get<boolean>("installTools", true),
                toolVersions: config.get<Record<string, string>>("toolVersions", {}),
                targets: [config.get<string>("target", "esp32s3")]
            }, token)
        );
        this.status.setEnvironment(state.ready, "espidf");
        this.output.appendLine("[ENVIRONMENT MARKETPLACE] Activated ESP-IDF " + state.idf?.version + " with Python " + state.python?.version + ".");
        void vscode.window.showInformationMessage(vscode.l10n.t("Environment versions were installed and activated."));
    }

    public async getInstalledInventory(): Promise<InstalledEnvironmentItem[]> {
        const config = this.config();
        const idfPath = config.get<string>("idfPath", "");
        const toolsPath = config.get<string>("toolsPath", "");
        const pythonPath = config.get<string>("pythonPath", "");
        const configuredPythonEnv = config.get<string>("pythonEnvPath", "");
        const pythonEnvPath = configuredPythonEnv ||
            path.join(toolsPath, "python_env", "idf");
        const items: InstalledEnvironmentItem[] = [];
        if (!idfPath && !toolsPath) return items;

        const selectedTools = config.get<Record<string, string>>("toolVersions", {});

        if (idfPath) {
            const sdkCandidates = new Set<string>([path.resolve(idfPath)]);
            const sdkParent = path.dirname(path.resolve(idfPath));
            const entries = await readdir(sdkParent, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
                if (entry.isDirectory() && /^esp-idf(?:-\d+\.\d+\.\d+)?$/i.test(entry.name)) {
                    sdkCandidates.add(path.join(sdkParent, entry.name));
                }
            }
            for (const candidate of sdkCandidates) {
                const version = await this.readIdfVersion(candidate).catch(() => undefined);
                if (version) {
                    items.push({
                        category: "ESP-IDF SDK",
                        name: "ESP-IDF",
                        version,
                        path: candidate,
                        active: path.resolve(candidate).toLowerCase() === path.resolve(idfPath).toLowerCase()
                    });
                }
            }
        }

        const pythonCandidates = new Set<string>();
        if (pythonPath) pythonCandidates.add(path.resolve(pythonPath));
        const runtimeRoot = path.join(path.dirname(path.resolve(pythonEnvPath)), "runtimes");
        const runtimeDirectories = await readdir(runtimeRoot, { withFileTypes: true }).catch(() => []);
        for (const entry of runtimeDirectories) {
            if (entry.isDirectory()) {
                pythonCandidates.add(path.join(runtimeRoot, entry.name, "python.exe"));
                pythonCandidates.add(path.join(runtimeRoot, entry.name, "bin", "python3"));
            }
        }
        for (const executable of pythonCandidates) {
            const info = await this.pythonManager.discover(executable).catch(() => undefined);
            if (info) {
                items.push({
                    category: "Python Runtime",
                    name: "Python",
                    version: info.version,
                    path: executable,
                    active: !!pythonPath && path.resolve(executable).toLowerCase() === path.resolve(pythonPath).toLowerCase()
                });
            }
        }

        if (toolsPath) {
            // Enumerate the actual tool storage, not only the currently active
            // SDK's tools.json. This preserves visibility of older tool names
            // and versions that were installed for another SDK release.
            const managedToolsRoot = path.join(toolsPath, "tools");
            const toolDirectories = await readdir(managedToolsRoot, { withFileTypes: true }).catch(() => []);
            for (const toolDirectory of toolDirectories) {
                if (!toolDirectory.isDirectory()) continue;
                const toolRoot = path.join(managedToolsRoot, toolDirectory.name);
                const versions = await readdir(toolRoot, { withFileTypes: true }).catch(() => []);
                for (const entry of versions) {
                    if (!entry.isDirectory()) continue;
                    items.push({
                        category: "ESP-IDF Tool",
                        name: toolDirectory.name,
                        version: entry.name,
                        path: path.join(toolRoot, entry.name),
                        active: selectedTools[toolDirectory.name] === entry.name
                    });
                }
            }
        }

        return items.sort((a, b) =>
            a.category.localeCompare(b.category) ||
            a.name.localeCompare(b.name) ||
            a.version.localeCompare(b.version, undefined, { numeric: true })
        );
    }

    public dispose(): void {
        this.command.dispose();
        this.manageVersionsCommand.dispose();
    }
}