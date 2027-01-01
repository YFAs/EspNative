import * as vscode from "vscode";
import * as path from "node:path";
import { t } from "../i18n";

type WorkspaceNodeKind = "folder" | "file";

interface WorkspaceNode {
    readonly uri: vscode.Uri;
    readonly kind: WorkspaceNodeKind;
    readonly workspaceRoot?: boolean;
}

export class WorkspaceViewProvider
    implements vscode.TreeDataProvider<WorkspaceNode>, vscode.Disposable {

    private readonly emitter =
        new vscode.EventEmitter<WorkspaceNode | undefined | void>();
    public readonly onDidChangeTreeData = this.emitter.event;

    private readonly watcher: vscode.FileSystemWatcher;
    private readonly workspaceListener: vscode.Disposable;

    public constructor() {
        this.watcher = vscode.workspace.createFileSystemWatcher("**/*");
        this.watcher.onDidCreate(() => this.refresh());
        this.watcher.onDidDelete(() => this.refresh());
        this.watcher.onDidChange(() => this.refresh());
        this.workspaceListener = vscode.workspace.onDidChangeWorkspaceFolders(
            () => this.refresh()
        );
    }

    public refresh(): void {
        this.emitter.fire();
    }

    public getTreeItem(node: WorkspaceNode): vscode.TreeItem {
        const label = node.workspaceRoot
            ? path.basename(node.uri.fsPath)
            : path.basename(node.uri.fsPath);

        const item = new vscode.TreeItem(
            label,
            node.kind === "folder"
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None
        );

        item.resourceUri = node.uri;
        item.contextValue = node.kind;
        item.iconPath = node.kind === "folder"
            ? vscode.ThemeIcon.Folder
            : vscode.ThemeIcon.File;

        if (node.kind === "file") {
            item.command = {
                command: "vscode.open",
                title: "Open File",
                arguments: [node.uri]
            };
        }

        return item;
    }

    public async getChildren(node?: WorkspaceNode): Promise<WorkspaceNode[]> {
        if (!vscode.workspace.workspaceFolders?.length) {
            return [];
        }

        if (node && node.kind === "file") {
            return [];
        }

        const directory = node?.uri;
        if (!directory) {
            return vscode.workspace.workspaceFolders.map(folder => ({
                uri: folder.uri,
                kind: "folder" as const,
                workspaceRoot: true
            }));
        }

        try {
            const entries = await vscode.workspace.fs.readDirectory(directory);
            return entries
                .filter(([name]) => ![
                    ".git", "node_modules", ".venv", ".idea"
                ].includes(name))
                .sort((a, b) => {
                    const aDir = a[1] === vscode.FileType.Directory;
                    const bDir = b[1] === vscode.FileType.Directory;
                    if (aDir !== bDir) return aDir ? -1 : 1;
                    return a[0].localeCompare(b[0], undefined, {
                        sensitivity: "base"
                    });
                })
                .map(([name, type]) => ({
                    uri: vscode.Uri.joinPath(directory, name),
                    kind: type === vscode.FileType.Directory
                        ? "folder" as const
                        : "file" as const
                }));
        } catch {
            return [];
        }
    }

    public getTreeItemForEmptyState(): vscode.TreeItem {
        return new vscode.TreeItem(t("No workspace folder is open"));
    }

    public dispose(): void {
        this.watcher.dispose();
        this.workspaceListener.dispose();
        this.emitter.dispose();
    }
}
