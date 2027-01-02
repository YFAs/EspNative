import * as https from "node:https";
import type { ClientRequest } from "node:http";
import type { TLSSocket } from "node:tls";
import { spawn } from "node:child_process";
import * as vscode from "vscode";

const REQUEST_TIMEOUT_MS = 45000;
const GET_CACHE_TTL_MS = 30_000;
const getResponseCache = new Map<string, { readonly expiresAt: number; readonly body: Buffer }>();
const getResponseInflight = new Map<string, Promise<Buffer>>();
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
type DiagnosticLogger = (message: string) => void;
type ProxyAgentOptions = https.AgentOptions & { proxyEnv?: NodeJS.ProcessEnv };

interface HttpResponseData {
    readonly statusCode: number;
    readonly location?: string;
    readonly body: Buffer;
}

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

export function logGitHubDiagnostic(message: string): void {
    logDiagnostic(message);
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

function normalizeProxyUrl(value: string): string {
    const normalized = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
        ? value
        : "http://" + value;
    const proxy = new URL(normalized);
    if ((proxy.protocol !== "http:" && proxy.protocol !== "https:") || !proxy.hostname) {
        throw new Error("Proxy must be an HTTP or HTTPS URL.");
    }
    return proxy.toString();
}

function configuredProxyUrl(): string | undefined {
    const configured = vscode.workspace.getConfiguration("http").get<string>("proxy")?.trim();
    if (configured) {
        try {
            return normalizeProxyUrl(configured);
        } catch {
            throw new Error("VS Code http.proxy is not a valid HTTP/HTTPS proxy URL.");
        }
    }

    const environmentProxy = process.env.HTTPS_PROXY || process.env.https_proxy;
    if (environmentProxy) {
        try {
            return normalizeProxyUrl(environmentProxy);
        } catch {
            throw new Error("HTTPS_PROXY contains an invalid proxy URL.");
        }
    }
    return undefined;
}

function supportsNodeProxyAgent(): boolean {
    const [major, minor] = process.versions.node.split(".").map(Number);
    return major >= 25 ||
        (major === 24 && minor >= 5) ||
        (major === 22 && minor >= 21);
}

/**
 * On Windows, HttpClientHandler uses the Windows system proxy/PAC configuration
 * and Windows' default proxy credentials. This is important because the
 * Chromium proxy used by the VS Code UI is not automatically inherited by
 * Node.js extension-host requests.
 *
 * The GitHub token is sent to the helper through stdin, never through process
 * arguments, environment variables, logs, or a temporary file.
 */
function requestWithWindowsSystemProxy(
    target: URL,
    accept: string,
    accessToken: string | undefined,
    proxyUrl: string | undefined,
    timeoutMs: number
): Promise<HttpResponseData> {
    const script = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Net.Http
$handler = $null
$client = $null
$request = $null
$response = $null
try {
    $payload = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false

    if (-not [string]::IsNullOrWhiteSpace([string]$payload.proxyUrl)) {
        $proxyUri = [Uri]([string]$payload.proxyUrl)
        $proxy = [System.Net.WebProxy]::new($proxyUri)
        $proxy.Credentials = [System.Net.CredentialCache]::DefaultCredentials
        $handler.Proxy = $proxy
        $handler.UseProxy = $true
    } else {
        $systemProxy = [System.Net.WebRequest]::DefaultWebProxy
        if ($null -ne $systemProxy) {
            $systemProxy.Credentials = [System.Net.CredentialCache]::DefaultCredentials
            $handler.Proxy = $systemProxy
            $handler.UseProxy = $true
        } else {
            $handler.UseProxy = $false
        }
    }

    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromMilliseconds([double]$payload.timeoutMs)
    $request = [System.Net.Http.HttpRequestMessage]::new(
        [System.Net.Http.HttpMethod]::Get,
        [Uri]([string]$payload.url)
    )
    $null = $request.Headers.TryAddWithoutValidation('Accept', [string]$payload.accept)
    $null = $request.Headers.TryAddWithoutValidation('User-Agent', 'ESP-Native-VSCode')

    if (-not [string]::IsNullOrWhiteSpace([string]$payload.accessToken)) {
        $request.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new(
            'Bearer',
            [string]$payload.accessToken
        )
        $null = $request.Headers.TryAddWithoutValidation('X-GitHub-Api-Version', '2022-11-28')
    }

    $response = $client.SendAsync(
        $request,
        [System.Net.Http.HttpCompletionOption]::ResponseContentRead
    ).GetAwaiter().GetResult()

    $bodyBytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $location = ''
    if ($null -ne $response.Headers.Location) {
        $location = $response.Headers.Location.ToString()
    }

    $result = @{
        statusCode = [int]$response.StatusCode
        location = $location
        bodyBase64 = [Convert]::ToBase64String($bodyBytes)
    }
    [Console]::Out.WriteLine(($result | ConvertTo-Json -Compress))
} catch {
    [Console]::Error.WriteLine($_.Exception.ToString())
    exit 1
} finally {
    if ($null -ne $response) { $response.Dispose() }
    if ($null -ne $request) { $request.Dispose() }
    if ($null -ne $client) { $client.Dispose() }
    if ($null -ne $handler) { $handler.Dispose() }
}
`;

    const encodedScript = Buffer.from(script, "utf16le").toString("base64");
    const child = spawn(
        "powershell.exe",
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedScript],
        { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }
    );

    return new Promise<HttpResponseData>((resolve, reject) => {
        let settled = false;
        let stdout = "";
        let stderr = "";
        const maxOutputChars = Math.ceil(MAX_RESPONSE_BYTES * 1.5) + 1024 * 1024;
        const timer = setTimeout(() => {
            child.kill();
            finish(new Error("Windows system-proxy HTTP request timed out."));
        }, Math.max(1, timeoutMs));

        const finish = (error?: Error, response?: HttpResponseData): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (error) reject(error);
            else if (response) resolve(response);
            else reject(new Error("Windows HTTP transport returned no response."));
        };

        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
            stdout += chunk;
            if (stdout.length > maxOutputChars) {
                child.kill();
                finish(new Error("Windows HTTP transport response exceeds the Marketplace size limit."));
            }
        });
        child.stderr.on("data", (chunk: string) => {
            if (stderr.length < 256 * 1024) stderr += chunk;
        });
        child.once("error", error => finish(new Error(
            "Could not start Windows PowerShell HTTP transport: " + error.message
        )));
        child.once("close", code => {
            if (settled) return;
            if (code !== 0) {
                finish(new Error(
                    "Windows system-proxy HTTP transport failed" +
                    (stderr.trim() ? ": " + stderr.trim() : " (exit code " + code + ").")
                ));
                return;
            }

            try {
                const lines = stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
                const parsed = JSON.parse(lines[lines.length - 1]) as {
                    statusCode?: unknown;
                    location?: unknown;
                    bodyBase64?: unknown;
                };
                if (typeof parsed.statusCode !== "number" ||
                    typeof parsed.bodyBase64 !== "string") {
                    throw new Error("Windows HTTP transport returned an invalid response.");
                }

                const body = Buffer.from(parsed.bodyBase64, "base64");
                if (body.length > MAX_RESPONSE_BYTES) {
                    throw new Error("Windows HTTP transport response exceeds 64 MB.");
                }

                finish(undefined, {
                    statusCode: parsed.statusCode,
                    location: typeof parsed.location === "string" ? parsed.location : undefined,
                    body
                });
            } catch (error) {
                finish(error instanceof Error
                    ? new Error("Could not parse Windows HTTP response: " + error.message)
                    : new Error(String(error))
                );
            }
        });

        child.stdin.on("error", error => {
            if (!settled) finish(new Error("Could not send request data to Windows HTTP transport: " + error.message));
        });
        child.stdin.end(JSON.stringify({
            url: target.toString(),
            accept,
            accessToken: accessToken ?? "",
            proxyUrl: proxyUrl ?? "",
            timeoutMs
        }), "utf8");
    });
}

function requestWithNodeHttps(
    target: URL,
    headers: Record<string, string>,
    timeoutMs: number,
    proxyUrl: string | undefined
): Promise<HttpResponseData> {
    let agent: https.Agent | undefined;
    if (proxyUrl) {
        if (!supportsNodeProxyAgent()) {
            return Promise.reject(new Error(
                "A proxy is configured, but this Extension Host Node.js version does not support native proxy-aware HTTPS agents. Update VS Code or use a newer Extension Host runtime."
            ));
        }
        const proxyEnv: NodeJS.ProcessEnv = { ...process.env, HTTPS_PROXY: proxyUrl };
        agent = new https.Agent({ keepAlive: false, proxyEnv } as ProxyAgentOptions);
        const parsedProxy = new URL(proxyUrl);
        logDiagnostic("Network route: HTTPS through configured proxy " +
            parsedProxy.hostname + ":" + (parsedProxy.port || (parsedProxy.protocol === "https:" ? "443" : "80")) + ".");
    } else {
        logDiagnostic("Network route: direct HTTPS (no explicit proxy configured).");
    }

    return new Promise<HttpResponseData>((resolve, reject) => {
        let settled = false;
        let connectionPhase = "DNS lookup/socket connection";
        let request: ClientRequest | undefined;
        let receivedSize = 0;
        const chunks: Buffer[] = [];
        const timer = setTimeout(() => {
            const error = new Error(
                "GitHub Marketplace timed out after 20 seconds while " +
                connectionPhase + ". Verify api.github.com:443 access and the HTTPS proxy configuration."
            );
            logDiagnostic(error.message);
            finish(error);
            request?.destroy();
        }, Math.max(1, timeoutMs));

        const finish = (error?: Error, response?: HttpResponseData): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            agent?.destroy();
            if (error) reject(error);
            else if (response) resolve(response);
            else reject(new Error("HTTPS transport returned no response."));
        };

        try {
            request = https.request(target, {
                method: "GET",
                headers,
                ...(agent ? { agent } : {})
            }, response => {
                connectionPhase = "receiving HTTP response";
                const statusCode = response.statusCode ?? 0;
                const location = response.headers.location;
                logDiagnostic("GitHub response: HTTP " + statusCode + " from " + target.hostname + ".");

                response.on("data", (chunk: Buffer | string) => {
                    if (settled) return;
                    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                    receivedSize += buffer.length;
                    if (receivedSize > MAX_RESPONSE_BYTES) {
                        response.destroy(new Error("GitHub Marketplace response exceeds 64 MB."));
                        finish(new Error("GitHub Marketplace response exceeds 64 MB."));
                        return;
                    }
                    chunks.push(buffer);
                });

                response.on("end", () => finish(undefined, {
                    statusCode,
                    location,
                    body: Buffer.concat(chunks, receivedSize)
                }));
                response.on("error", error => finish(error));
            });

            request.on("socket", socket => {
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
            request.on("finish", () => logDiagnostic("HTTPS request headers sent to " + target.hostname + "."));
            request.on("error", error => finish(error));
            request.end();
        } catch (error) {
            finish(error instanceof Error ? error : new Error(String(error)));
        }
    });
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

    let response: HttpResponseData | undefined;
    if (process.platform === "win32") {
        const proxyUrl = configuredProxyUrl();
        logDiagnostic(proxyUrl
            ? "Network transport: Windows .NET HTTP with the configured proxy."
            : "Network transport: Windows .NET HTTP with Windows system proxy/PAC discovery.");
        let lastError: unknown;
        for (let attempt = 1; attempt <= 2; attempt++) {
            const timeLeft = deadline - Date.now();
            if (timeLeft <= 0) break;
            try {
                response = await requestWithWindowsSystemProxy(
                    target,
                    accept,
                    accessToken,
                    proxyUrl,
                    Math.min(25_000, timeLeft)
                );
                lastError = undefined;
                break;
            } catch (error) {
                lastError = error;
                const detail = error instanceof Error ? error.message : String(error);
                if (attempt >= 2 || !/timed out/i.test(detail) || deadline - Date.now() < 1_000) break;
                logDiagnostic("Windows HTTP request timed out; retrying once (" + (attempt + 1) + "/2).");
                await new Promise(resolve => setTimeout(resolve, 500));
            }
        }
        if (lastError) throw lastError;
        if (!response) throw new Error("Windows HTTP transport returned no response.");
    } else {
        const proxyUrl = configuredProxyUrl();
        const headers: Record<string, string> = {
            "Accept": accept,
            "User-Agent": "ESP-Native-VSCode",
            "Accept-Encoding": "identity"
        };
        if (accessToken) {
            headers.Authorization = "Bearer " + accessToken;
            headers["X-GitHub-Api-Version"] = "2022-11-28";
        }
        response = await requestWithNodeHttps(target, headers, remaining, proxyUrl);
    }

    if (!response) throw new Error("GitHub Marketplace transport returned no response.");
    logDiagnostic("GitHub response: HTTP " + response.statusCode + " from " + target.hostname + ".");

    if (response.statusCode >= 300 && response.statusCode < 400) {
        if (!response.location) {
            throw new Error("GitHub redirect did not include a Location header.");
        }

        const redirected = normalizeGitHubUrl(new URL(response.location, target).toString());
        if (
            (authenticated && redirected.hostname !== "api.github.com") ||
            (!authenticated && redirected.hostname !== "raw.githubusercontent.com")
        ) {
            throw new Error("GitHub redirect changed to an unapproved host.");
        }
        logDiagnostic("Following approved GitHub redirect to " + redirected.hostname + ".");
        return requestGitHubBuffer(
            redirected.toString(),
            accept,
            authenticated,
            redirects + 1,
            deadline
        );
    }

    if (response.statusCode !== 200) {
        throw authenticated
            ? githubPrivateRepositoryError(response.statusCode, target.pathname)
            : new Error("Official GitHub source request failed (HTTP " + response.statusCode + "): " + target.pathname);
    }

    logDiagnostic("GitHub request completed in " + (Date.now() - startedAt) +
        " ms (" + response.body.length + " bytes).");
    return response.body;
}

function cachedGet(url: string, accept: string, authenticated: boolean): Promise<Buffer> {
    const key = (authenticated ? "private:" : "public:") + accept + ":" + url;
    const now = Date.now();
    const cached = getResponseCache.get(key);
    if (cached && cached.expiresAt > now) {
        logDiagnostic("Reusing cached GitHub GET response (" + cached.body.length + " bytes).");
        return Promise.resolve(cached.body);
    }
    const existing = getResponseInflight.get(key);
    if (existing) {
        logDiagnostic("Joining an in-flight GitHub GET request.");
        return existing;
    }

    const pending = requestGitHubBuffer(url, accept, authenticated).then(body => {
        getResponseCache.set(key, { body, expiresAt: Date.now() + GET_CACHE_TTL_MS });
        return body;
    });
    getResponseInflight.set(key, pending);
    pending.then(
        () => { if (getResponseInflight.get(key) === pending) getResponseInflight.delete(key); },
        () => { if (getResponseInflight.get(key) === pending) getResponseInflight.delete(key); }
    );
    return pending;
}

export function requestGitHubApi(url: string, accept: string): Promise<Buffer> {
    return cachedGet(url, accept, true);
}

export function requestPublicGitHubRaw(url: string, accept = "text/plain"): Promise<Buffer> {
    return cachedGet(url, accept, false);
}
