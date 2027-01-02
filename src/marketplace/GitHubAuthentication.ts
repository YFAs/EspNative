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
