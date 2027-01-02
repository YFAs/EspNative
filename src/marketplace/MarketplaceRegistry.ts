import { logGitHubDiagnostic, requestGitHubApi } from "./GitHubAuthentication";

export interface MarketplaceVersionPolicy {
    readonly allowedVersions: readonly string[];
    readonly deniedVersions: readonly string[];
}

export interface MarketplaceRegistry {
    readonly schemaVersion: 1;
    readonly repository: "YFAs/EspNative";
    readonly components: {
        readonly registry: string;
        readonly integrity: "git-blob-sha1+sha256";
    };
    readonly environment: {
        readonly espIdf: MarketplaceVersionPolicy & {
            readonly provider: "github-releases";
            readonly upstreamRepository: "espressif/esp-idf";
            readonly verification: "official-git-commit";
            readonly stableOnly: true;
        };
        readonly python: MarketplaceVersionPolicy & {
            readonly provider: "python-install-manager";
            readonly upstream: "CPython";
            readonly verification: "official-install-manager-feed";
            readonly stableOnly: true;
        };
        readonly idfTools: {
            readonly provider: "esp-idf-tools-json";
            readonly upstreamRepository: "espressif/esp-idf";
            readonly upstreamPath: "tools/tools.json";
            readonly checksum: "sha256";
            readonly allowedTools: readonly string[];
            readonly deniedTools: readonly string[];
            readonly allowedVersions: Readonly<Record<string, readonly string[]>>;
            readonly deniedVersions: Readonly<Record<string, readonly string[]>>;
        };
    };
}

export interface MarketplaceRegistrySnapshot {
    readonly commit: string;
    readonly registry: MarketplaceRegistry;
}

const REPOSITORY = "YFAs/EspNative";
const API_ROOT = "https://api.github.com";
const REGISTRY_CACHE_TTL_MS = 60_000;

let cachedSnapshot: MarketplaceRegistrySnapshot | undefined;
let cachedAt = 0;
let registryLoad: Promise<MarketplaceRegistrySnapshot> | undefined;

function asRecord(value: unknown): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Marketplace catalog contains an invalid object.");
    }
    return value as Record<string, unknown>;
}

function stringArray(value: unknown, label: string): string[] {
    if (!Array.isArray(value) || !value.every(item => typeof item === "string")) {
        throw new Error("Marketplace catalog has an invalid " + label + " list.");
    }
    return value as string[];
}

function validateVersionPolicy(value: unknown, label: string): MarketplaceVersionPolicy {
    const item = asRecord(value);
    return {
        allowedVersions: stringArray(item.allowedVersions, label + ".allowedVersions"),
        deniedVersions: stringArray(item.deniedVersions, label + ".deniedVersions")
    };
}

function validateRegistry(value: unknown): MarketplaceRegistry {
    const root = asRecord(value);
    if (
        root.schemaVersion !== 1 ||
        root.repository !== REPOSITORY
    ) {
        throw new Error("Unsupported or untrusted Marketplace catalog.");
    }

    const components = asRecord(root.components);
    if (
        typeof components.registry !== "string" ||
        !/^components\/[A-Za-z0-9._/-]+\.json$/.test(components.registry) ||
        components.registry.split("/").some(part => part === "." || part === "..") ||
        components.integrity !== "git-blob-sha1+sha256"
    ) {
        throw new Error("Marketplace component catalog configuration is invalid.");
    }

    const environment = asRecord(root.environment);
    const espIdf = asRecord(environment.espIdf);
    const python = asRecord(environment.python);
    const idfTools = asRecord(environment.idfTools);
    const espIdfPolicy = validateVersionPolicy(espIdf, "environment.espIdf");
    const pythonPolicy = validateVersionPolicy(python, "environment.python");

    if (
        espIdf.provider !== "github-releases" ||
        espIdf.upstreamRepository !== "espressif/esp-idf" ||
        espIdf.verification !== "official-git-commit" ||
        espIdf.stableOnly !== true
    ) {
        throw new Error("ESP-IDF Marketplace source policy is not trusted.");
    }
    if (
        python.provider !== "python-install-manager" ||
        python.upstream !== "CPython" ||
        python.verification !== "official-install-manager-feed" ||
        python.stableOnly !== true
    ) {
        throw new Error("Python Marketplace source policy is not trusted.");
    }
    if (
        idfTools.provider !== "esp-idf-tools-json" ||
        idfTools.upstreamRepository !== "espressif/esp-idf" ||
        idfTools.upstreamPath !== "tools/tools.json" ||
        idfTools.checksum !== "sha256"
    ) {
        throw new Error("ESP-IDF tool checksum policy is not trusted.");
    }

    const allowedTools = stringArray(idfTools.allowedTools, "environment.idfTools.allowedTools");
    const deniedTools = stringArray(idfTools.deniedTools, "environment.idfTools.deniedTools");
    const versionMap = (value: unknown, label: string): Record<string, string[]> => {
        const result: Record<string, string[]> = {};
        for (const [key, versions] of Object.entries(asRecord(value))) {
            if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(key)) {
                throw new Error("Marketplace catalog contains an invalid tool name.");
            }
            result[key] = stringArray(versions, label + "." + key);
        }
        return result;
    };

    return {
        schemaVersion: 1,
        repository: REPOSITORY,
        components: {
            registry: components.registry,
            integrity: "git-blob-sha1+sha256"
        },
        environment: {
            espIdf: {
                provider: "github-releases",
                upstreamRepository: "espressif/esp-idf",
                verification: "official-git-commit",
                stableOnly: true,
                ...espIdfPolicy
            },
            python: {
                provider: "python-install-manager",
                upstream: "CPython",
                verification: "official-install-manager-feed",
                stableOnly: true,
                ...pythonPolicy
            },
            idfTools: {
                provider: "esp-idf-tools-json",
                upstreamRepository: "espressif/esp-idf",
                upstreamPath: "tools/tools.json",
                checksum: "sha256",
                allowedTools,
                deniedTools,
                allowedVersions: versionMap(idfTools.allowedVersions, "environment.idfTools.allowedVersions"),
                deniedVersions: versionMap(idfTools.deniedVersions, "environment.idfTools.deniedVersions")
            }
        }
    };
}

async function fetchRegistryAtRef(ref: string): Promise<MarketplaceRegistrySnapshot> {
    const commitBytes = await requestGitHubApi(
        API_ROOT + "/repos/" + REPOSITORY + "/commits/" + encodeURIComponent(ref),
        "application/vnd.github+json"
    );
    const commitData = asRecord(JSON.parse(commitBytes.toString("utf8")));
    if (typeof commitData.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commitData.sha)) {
        throw new Error("GitHub returned an invalid Marketplace commit SHA for ref " + ref + ".");
    }

    // Pin the catalog read to the exact commit resolved above.
    const catalogUrl = API_ROOT + "/repos/" + REPOSITORY +
        "/contents/marketplace/catalog.json?ref=" + encodeURIComponent(commitData.sha);
    const catalogBytes = await requestGitHubApi(
        catalogUrl,
        "application/vnd.github.raw"
    );
    const content = catalogBytes.toString("utf8");
    if (!content.trim().startsWith("{")) {
        throw new Error("GitHub did not return the raw Marketplace catalog JSON.");
    }

    return {
        commit: commitData.sha,
        registry: validateRegistry(JSON.parse(content))
    };
}

async function fetchMarketplaceRegistry(): Promise<MarketplaceRegistrySnapshot> {
    try {
        return await fetchRegistryAtRef("main");
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        // PR #6 is intentionally kept unmerged while the user validates the
        // extension. Its catalog therefore exists on the feature branch but
        // not yet on main. Fall back only for a missing catalog path; never
        // hide authentication, network, or other API failures.
        if (!detail.includes("HTTP 404") ||
            !detail.includes("/contents/marketplace/catalog.json")) {
            throw error;
        }

        const previewRef = "feature/unified-marketplace-integrity";
        logMarketplaceFallback(previewRef);
        return fetchRegistryAtRef(previewRef);
    }
}

function logMarketplaceFallback(ref: string): void {
    // The logger is registered by GitHubAuthentication; use its diagnostic
    // surface through the exported request helper's adjacent module logger.
    logGitHubDiagnostic("Main does not contain marketplace/catalog.json yet; retrying catalog on " + ref + ".");
}

/**
 * Shares one in-flight catalog load across Component and Environment views.
 * The short TTL prevents repeated clicks from generating duplicate GitHub
 * authentication/API requests while keeping policy updates reasonably fresh.
 */
export function loadMarketplaceRegistry(): Promise<MarketplaceRegistrySnapshot> {
    if (cachedSnapshot && Date.now() - cachedAt < REGISTRY_CACHE_TTL_MS) {
        return Promise.resolve(cachedSnapshot);
    }
    if (registryLoad) {
        return registryLoad;
    }

    const pending = fetchMarketplaceRegistry();
    registryLoad = pending;
    pending.then(
        snapshot => {
            cachedSnapshot = snapshot;
            cachedAt = Date.now();
            if (registryLoad === pending) registryLoad = undefined;
        },
        () => {
            if (registryLoad === pending) registryLoad = undefined;
        }
    );
    return pending;
}

export function isVersionAllowed(
    version: string,
    policy: MarketplaceVersionPolicy
): boolean {
    return (policy.allowedVersions.length === 0 || policy.allowedVersions.includes(version)) &&
        !policy.deniedVersions.includes(version);
}

export function isToolAllowed(
    name: string,
    version: string,
    policy: MarketplaceRegistry["environment"]["idfTools"]
): boolean {
    const toolAllowed = (policy.allowedTools.includes("*") || policy.allowedTools.includes(name)) &&
        !policy.deniedTools.includes(name);
    const allowedVersions = policy.allowedVersions[name] ?? [];
    const deniedVersions = policy.deniedVersions[name] ?? [];
    return toolAllowed &&
        (allowedVersions.length === 0 || allowedVersions.includes(version)) &&
        !deniedVersions.includes(version);
}
