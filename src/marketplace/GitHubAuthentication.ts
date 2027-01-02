import * as https from "node:https";
import type { ClientRequest } from "node:http";
import * as vscode from "vscode";

/**
 * Retrieves a GitHub session with repository read access.
 *
 * ESP Native's Marketplace catalog is hosted in the user's private GitHub
 * repository. The token is obtained from VS Code's built-in authentication
 * provider and is never persisted by this extension.
 */
export async function getGitHubAccessToken(): Promise<string> {
    try {
        const session = await vscode.authentication.getSession(
            "github",
            ["repo"],
            { createIfNone: true }
        );

        if (!session?.accessToken) {
            throw new Error("VS Code did not return a GitHub access token.");
        }

        return session.accessToken;
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(vscode.l10n.t(
            "ESP Native needs GitHub sign-in to read the private YFAs/EspNative Marketplace repository. Sign in to GitHub in VS Code and grant repository access, then try again. {0}",
            detail
        ));
    }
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
    redirects = 0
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

    const accessToken = authenticated ? await getGitHubAccessToken() : undefined;

    return new Promise<Buffer>((resolve, reject) => {
        let settled = false;
        let receivedSize = 0;
        const chunks: Buffer[] = [];
        let request: ClientRequest | undefined;
        const timeout = setTimeout(() => {
            request?.destroy(new Error("GitHub Marketplace request timed out."));
        }, 20000);

        const finish = (error?: Error, body?: Buffer): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            if (error) reject(error);
            else resolve(body ?? Buffer.alloc(0));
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
                    redirects + 1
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
