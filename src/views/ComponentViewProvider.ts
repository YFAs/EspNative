import * as vscode from "vscode";
import { ComponentMarketplace } from "../component-manager/ComponentMarketplace";

interface ComponentNode {
    label: string;
    kind: "section" | "action" | "component";
    description?: string;
    icon?: string;
    command?: string;
    arguments?: unknown[];
    children?: ComponentNode[];
}

export class ComponentViewProvider
    implements vscode.TreeDataProvider<ComponentNode>, vscode.Disposable {

    private readonly emitter =
        new vscode.EventEmitter<ComponentNode | undefined | void>();

    public readonly onDidChangeTreeData = this.emitter.event;

    public constructor(
        private readonly marketplace: ComponentMarketplace
    ) {}

    public refresh(): void {
        this.emitter.fire();
    }

    public getTreeItem(element: ComponentNode): vscode.TreeItem {
        const state = element.kind === "section"
            ? vscode.TreeItemCollapsibleState.Expanded
            : vscode.TreeItemCollapsibleState.None;
        const item = new vscode.TreeItem(element.label, state);
        item.description = element.description;
        item.contextValue = element.kind;

        if (element.icon) {
            item.iconPath = new vscode.ThemeIcon(element.icon);
        }
        if (element.command) {
            item.command = {
                command: element.command,
                title: element.label,
                arguments: element.arguments
            };
        }
        return item;
    }

    public async getChildren(element?: ComponentNode): Promise<ComponentNode[]> {
        if (element) {
            return element.children ?? [];
        }

        const workspace = vscode.workspace.workspaceFolders?.[0];
        let installed: Awaited<ReturnType<ComponentMarketplace["getInstalled"]>> = [];

        if (workspace) {
            try {
                installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
            } catch {
                installed = [];
            }
        }

        return [
            {
                label: "MARKETPLACE",
                kind: "section",
                icon: "cloud",
                children: [
                    {
                        label: "Browse Components",
                        kind: "action",
                        icon: "search",
                        command: "espNative.browseComponents"
                    },
                    {
                        label: "Install Component",
                        kind: "action",
                        icon: "cloud-download",
                        command: "espNative.installComponent"
                    }
                ]
            },
            {
                label: "INSTALLED (" + installed.length + ")",
                kind: "section",
                icon: "package",
                children: installed.length > 0
                    ? installed.map(component => ({
                        label: component.name,
                        kind: "component" as const,
                        description: component.version,
                        icon: "package-check",
                        command: "espNative.uninstallComponent",
                        arguments: [component.id]
                    }))
                    : [{
                        label: "No components installed",
                        kind: "action" as const,
                        icon: "info"
                    }]
            }
        ];
    }

    public dispose(): void {
        this.emitter.dispose();
    }
}
