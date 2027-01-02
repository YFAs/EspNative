import * as https from "node:https";
import type { ClientRequest } from "node:http";
import * as vscode from "vscode";

const REQUEST_TIMEOUT_MS = 20000;
type DiagnosticLogger = (message: string) => void;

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
            // Do not leave a timed-out authentication attempt blocking later retries.
            authenticationRequest = undefined;
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(vscode.l10n.t(
            "ESP Native needs GitHub sign-in to read the private YFAs/EspNative Marketplace repository. Sign in to GitHub in VS Code and grant repository access, then try again. {0}",
            detail
        ));
    }
}

/**
 * Retrieves a GitHub session with repository read access.
 *
 * ESP Native's Marketplace catalog is hosted in the user's private GitHub
 * repository. The token is obtained from VS Code's built-in authentication
 * provider and is never persisted by this extension.
 */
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

        // Private ESP Native files are read through the authenticated Contents API.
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
            // Public Espressif metadata is fetched directly from its original source.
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

    // The deadline starts before authentication, not after it. This prevents
    // getSession() from leaving Marketplace progress notifications pending forever.
    const accessToken = authenticated ? await requestGitHubSession(deadline) : undefined;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
        throw new Error("GitHub Marketplace operation exceeded the 20-second time limit.");
    }

    return new Promise<Buffer>((resolve, reject) => {
        let settled = false;
        let receivedSize = 0;
        const chunks: Buffer[] = [];
        let request: ClientRequest | undefined;
        const timeout = setTimeout(() => {
            request?.destroy(new Error("GitHub Marketplace request timed out."));
        }, remaining);

        const finish = (error?: Error, body?: Buffer): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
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

        request = https.request(target, {
            method: "GET",
            headers
        }, response => {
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

        request.on("error", (error: Error) => finish(error));
        request.end();
    });
}

/** Fetches private repository metadata/files using VS Code's GitHub session. */
export function requestGitHubApi(url: string, accept: string): Promise<Buffer> {
    return requestGitHubBuffer(url, accept, true);
}

/** Fetches public, pinned Espressif source metadata without forwarding credentials. */
export function requestPublicGitHubRaw(url: string, accept = "text/plain"): Promise<Buffer> {
    return requestGitHubBuffer(url, accept, false);
}
