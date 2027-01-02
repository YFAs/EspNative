import * as https from "node:https";
import type { ClientRequest } from "node:http";
import type { TLSSocket } from "node:tls";
import * as vscode from "vscode";

const REQUEST_TIMEOUT_MS = 20000;
type DiagnosticLogger = (message: string) => void;
type ProxyAgentOptions = https.AgentOptions & { proxyEnv?: NodeJS.ProcessEnv };

let diagnosticLogger: DiagnosticLogger | undefined;
let authenticationRequest: Promise<string> | undefined;

export function setGitHubDiagnosticLogger(logger: DiagnosticLogger): void {
    diagnosticLogger = logger;
}

function logDiagnostic(message: string): void {
    try {
        diagnosticLogger?.(message);
    } catch {
        // Diagnostics must never interfere with Marketplace requests.
    }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(message)), Math.max(1, timeoutMs));
        promise.then(
            value => {
                clearTimeout(timeout);
                resolve(value);
            },
            error => {
                clearTimeout(timeout);
                reject(error);
            }
        );
    });
}

async function requestGitHubSession(deadline: number): Promise<string> {
    let pending = authenticationRequest;
    if (!pending) {
        logDiagnostic("GitHub authentication: requesting VS Code GitHub session.");
        const created: Promise<string> = Promise.resolve(
            vscode.authentication.getSession(
                "github",
                ["repo"],
                { createIfNone: true }
            )
        ).then(session => {
            if (!session?.accessToken) {
                throw new Error("VS Code did not return a GitHub access token.");
            }
            logDiagnostic("GitHub authentication: session acquired.");
            return session.accessToken;
        });

        authenticationRequest = created;
        pending = created;
        created.then(
            () => {
                if (authenticationRequest === created) authenticationRequest = undefined;
            },
            () => {
                if (authenticationRequest === created) authenticationRequest = undefined;
            }
        );
    }

    try {
        return await withTimeout(
            pending,
            deadline - Date.now(),
            "GitHub sign-in did not finish within 20 seconds. Check the VS Code GitHub sign-in prompt, then retry."
        );
    } catch (error) {
        if (authenticationRequest === pending &&
            error instanceof Error &&
            error.message.includes("did not finish within 20 seconds")) {
            authenticationRequest = undefined;
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(vscode.l10n.t(
            "ESP Native needs GitHub sign-in to read the private YFAs/EspNative Marketplace repository. Sign in to GitHub in VS Code and grant repository access, then try again. {0}",
            detail
        ));
    }
}

export async function getGitHubAccessToken(): Promise<string> {
    return requestGitHubSession(Date.now() + REQUEST_TIMEOUT_MS);
}

export function githubPrivateRepositoryError(status: number, resource: string): Error {
    if (status === 401 || status === 403 || status === 404) {
        return new Error(vscode.l10n.t(
            "GitHub could not read {0} (HTTP {1}). The ESP Native Marketplace repository is private. Check that VS Code is signed in with an account that has read access to YFAs/EspNative. For HTTP 403, also check organization SSO authorization and GitHub token permissions.",
            resource,
            status
        ));
    }

    return new Error("GitHub request failed for " + resource + " (HTTP " + status + ").");
}

function normalizeGitHubUrl(value: string): URL {
    let target: URL;
    try {
        target = new URL(value);
    } catch {
        throw new Error("Invalid GitHub Marketplace URL.");
    }

    if (target.protocol !== "https:") {
        throw new Error("Marketplace requests must use HTTPS.");
    }

    if (target.hostname === "raw.githubusercontent.com") {
        let segments: string[];
        try {
            segments = target.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        } catch {
            throw new Error("Marketplace URL contains invalid path encoding.");
        }

        if (
            segments[0] === "YFAs" &&
            segments[1] === "EspNative" &&
            segments.length >= 4 &&
            /^[a-f0-9]{40}$/i.test(segments[2])
        ) {
            const commit = segments[2];
            const filePath = segments.slice(3).map(encodeURIComponent).join("/");
            target = new URL(
                "https://api.github.com/repos/YFAs/EspNative/contents/" +
                filePath + "?ref=" + encodeURIComponent(commit)
            );
        } else if (
            segments[0] === "espressif" &&
            segments[1] === "esp-idf" &&
            segments.length >= 4 &&
            /^[a-f0-9]{40}$/i.test(segments[2])
        ) {
            return target;
        } else {
            throw new Error("Marketplace raw URL is not an approved pinned GitHub repository file.");
        }
    }

    if (target.hostname !== "api.github.com" &&
        target.hostname !== "raw.githubusercontent.com") {
        throw new Error("Marketplace request host is not an approved GitHub endpoint.");
    }

    return target;
}

function getProxyAgent(): https.Agent | undefined {
    const httpSettings = vscode.workspace.getConfiguration("http");
    const configuredProxy = httpSettings.get<string>("proxy")?.trim();
    const proxyEnv: NodeJS.ProcessEnv = { ...process.env };

    if (configuredProxy) {
        let proxyUrl: URL;
        try {
            proxyUrl = new URL(
                /^[a-z][a-z0-9+.-]*:\/\//i.test(configuredProxy)
                    ? configuredProxy
                    : "http://" + configuredProxy
            );
        } catch {
            throw new Error("VS Code http.proxy is not a valid proxy URL.");
        }
        if ((proxyUrl.protocol !== "http:" && proxyUrl.protocol !== "https:") ||
            !proxyUrl.hostname) {
            throw new Error("VS Code http.proxy must use an HTTP or HTTPS proxy URL.");
        }
        if (!proxyEnv.HTTPS_PROXY && !proxyEnv.https_proxy) {
            proxyEnv.HTTPS_PROXY = proxyUrl.toString();
        }
    }

    const proxyValue = proxyEnv.HTTPS_PROXY || proxyEnv.https_proxy;
    const hasProxy = Boolean(proxyValue);
    if (!hasProxy) {
        logDiagnostic("Network route: direct HTTPS (no HTTPS_PROXY or VS Code http.proxy configured).");
        return undefined;
    }

    // Node's built-in proxy-aware Agent is available in Node 22.21+, 24.5+,
    // and current releases. It keeps proxy credentials out of request headers.
    const [major, minor] = process.versions.node.split(".").map(Number);
    const supportsProxyAgent = major >= 25 ||
        (major === 24 && minor >= 5) ||
        (major === 22 && minor >= 21);
    if (!supportsProxyAgent) {
        throw new Error(
            "A proxy is configured, but this Extension Host Node.js version cannot use its native HTTPS proxy support. Update VS Code or remove the obsolete proxy setting."
        );
    }

    try {
        const proxyUrl = new URL(proxyValue);
        logDiagnostic("Network route: HTTPS through configured proxy " +
            proxyUrl.hostname + ":" + (proxyUrl.port || (proxyUrl.protocol === "https:" ? "443" : "80")) + ".");
    } catch {
        throw new Error("HTTPS_PROXY contains an invalid proxy URL.");
    }

    return new https.Agent({
        keepAlive: false,
        proxyEnv
    } as ProxyAgentOptions);
}

async function requestGitHubBuffer(
    url: string,
    accept: string,
    authenticated: boolean,
    redirects = 0,
    deadline = Date.now() + REQUEST_TIMEOUT_MS
): Promise<Buffer> {
    if (redirects > 5) {
        throw new Error("GitHub Marketplace exceeded the redirect limit.");
    }

    const target = normalizeGitHubUrl(url);
    if (authenticated && target.hostname !== "api.github.com") {
        throw new Error("Private GitHub credentials may only be sent to api.github.com.");
    }
    if (!authenticated && target.hostname !== "raw.githubusercontent.com") {
        throw new Error("Unauthenticated requests are restricted to approved public raw GitHub files.");
    }

    const startedAt = Date.now();
    logDiagnostic("GitHub request: " + target.hostname + target.pathname +
        (authenticated ? " (authenticated)." : " (public source)."));

    const accessToken = authenticated ? await requestGitHubSession(deadline) : undefined;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
        throw new Error("GitHub Marketplace operation exceeded the 20-second time limit.");
    }

    return new Promise<Buffer>((resolve, reject) => {
        let settled = false;
        let receivedSize = 0;
        let connectionPhase = "creating HTTPS request";
        const chunks: Buffer[] = [];
        let request: ClientRequest | undefined;
        let agent: https.Agent | undefined;
        const timeout = setTimeout(() => {
            const message = "GitHub Marketplace timed out after 20 seconds while " +
                connectionPhase + ". Verify api.github.com:443 access and the VS Code proxy configuration.";
            logDiagnostic(message);
            finish(new Error(message));
            request?.destroy();
            agent?.destroy();
        }, remaining);

        const finish = (error?: Error, body?: Buffer): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            agent?.destroy();
            if (error) {
                logDiagnostic("GitHub request failed after " + (Date.now() - startedAt) +
                    " ms: " + error.message);
                reject(error);
            } else {
                logDiagnostic("GitHub request completed in " + (Date.now() - startedAt) +
                    " ms (" + (body?.length ?? 0) + " bytes).");
                resolve(body ?? Buffer.alloc(0));
            }
        };

        const headers: Record<string, string> = {
            "Accept": accept,
            "User-Agent": "ESP-Native-VSCode",
            "Accept-Encoding": "identity"
        };
        if (accessToken) {
            headers.Authorization = "Bearer " + accessToken;
            headers["X-GitHub-Api-Version"] = "2022-11-28";
        }

        try {
            agent = getProxyAgent();
            connectionPhase = "waiting for DNS/socket connection";
            request = https.request(target, {
                method: "GET",
                headers,
                ...(agent ? { agent } : {})
            }, response => {
                connectionPhase = "receiving HTTP response";
                const status = response.statusCode ?? 0;
                logDiagnostic("GitHub response: HTTP " + status + " from " + target.hostname + ".");

                if (status >= 300 && status < 400) {
                    const location = response.headers.location;
                    response.resume();
                    if (!location) {
                        finish(new Error("GitHub redirect did not include a Location header."));
                        return;
                    }

                    let redirected: URL;
                    try {
                        redirected = normalizeGitHubUrl(new URL(location, target).toString());
                        if (
                            (authenticated && redirected.hostname !== "api.github.com") ||
                            (!authenticated && redirected.hostname !== "raw.githubusercontent.com")
                        ) {
                            throw new Error("GitHub redirect changed to an unapproved host.");
                        }
                    } catch (error) {
                        finish(error instanceof Error ? error : new Error(String(error)));
                        return;
                    }

                    settled = true;
                    clearTimeout(timeout);
                    agent?.destroy();
                    void requestGitHubBuffer(
                        redirected.toString(),
                        accept,
                        authenticated,
                        redirects + 1,
                        deadline
                    ).then(resolve, reject);
                    return;
                }

                response.on("data", (chunk: Buffer | string) => {
                    if (settled) return;
                    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                    receivedSize += buffer.length;
                    if (receivedSize > 64 * 1024 * 1024) {
                        response.destroy(new Error("GitHub Marketplace response exceeds 64 MB."));
                        finish(new Error("GitHub Marketplace response exceeds 64 MB."));
                        return;
                    }
                    chunks.push(buffer);
                });

                response.on("end", () => {
                    const body = Buffer.concat(chunks, receivedSize);
                    if (status !== 200) {
                        finish(authenticated
                            ? githubPrivateRepositoryError(status, target.pathname)
                            : new Error("Official GitHub source request failed (HTTP " + status + "): " + target.pathname)
                        );
                        return;
                    }
                    finish(undefined, body);
                });

                response.on("error", error => finish(error));
            });

            request.on("socket", socket => {
                connectionPhase = "DNS lookup/socket assignment";
                logDiagnostic("Network socket assigned for " + target.hostname + ".");
                socket.once("lookup", (error, address) => {
                    if (error) {
                        connectionPhase = "DNS lookup failed";
                        logDiagnostic("DNS lookup failed: " + error.message);
                    } else {
                        connectionPhase = "TCP connection to " + address;
                        logDiagnostic("DNS resolved " + target.hostname + " to " + address + ".");
                    }
                });
                socket.once("connect", () => {
                    connectionPhase = "TLS handshake";
                    logDiagnostic("TCP connection established to " + target.hostname + ".");
                });
                (socket as TLSSocket).once("secureConnect", () => {
                    connectionPhase = "waiting for GitHub HTTP response";
                    logDiagnostic("TLS handshake completed for " + target.hostname + ".");
                });
            });
            request.on("finish", () => {
                if (connectionPhase === "waiting for DNS/socket connection") {
                    connectionPhase = "waiting for socket activity";
                }
                logDiagnostic("HTTPS request headers sent to " + target.hostname + ".");
            });
            request.on("error", (error: Error) => finish(error));
            request.end();
        } catch (error) {
            finish(error instanceof Error ? error : new Error(String(error)));
        }
    });
}

export function requestGitHubApi(url: string, accept: string): Promise<Buffer> {
    return requestGitHubBuffer(url, accept, true);
}

export function requestPublicGitHubRaw(url: string, accept = "text/plain"): Promise<Buffer> {
    return requestGitHubBuffer(url, accept, false);
}
