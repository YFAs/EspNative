import * as vscode from "vscode";
import { t } from "../i18n";
import {
    ComponentMarketplace,
    type InstalledComponent
} from "../component-manager/ComponentMarketplace";

interface ComponentNode {
    label: string;
    kind: "section" | "action" | "component";
    expanded?: boolean;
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
    private readonly configListener: vscode.Disposable;

    public constructor(
        private readonly marketplace: ComponentMarketplace
    ) {
        this.configListener = vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration("espNative.language")) this.refresh();
        });
    }

    public refresh(): void {
        this.emitter.fire();
    }

    public getTreeItem(element: ComponentNode): vscode.TreeItem {
        const collapsible = element.kind === "section"
            ? element.expanded
                ? vscode.TreeItemCollapsibleState.Expanded
                : vscode.TreeItemCollapsibleState.Collapsed
            : element.kind === "component" && (element.children?.length ?? 0) > 0
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None;
        const item = new vscode.TreeItem(element.label, collapsible);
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
        let installed: InstalledComponent[] = [];
        let loadError: string | undefined;

        if (workspace) {
            try {
                installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
            } catch (error) {
                loadError = error instanceof Error ? error.message : String(error);
            }
        }

        const marketplaceActions: ComponentNode[] = [
            {
                label: t("Browse Components"),
                kind: "action",
                icon: "search",
                command: "espNative.browseComponents"
            },
            {
                label: vscode.l10n.t("Check for Updates"),
                kind: "action",
                icon: "refresh-cw",
                command: "espNative.checkComponentUpdates"
            },
            {
                label: vscode.l10n.t("Update All Components"),
                kind: "action",
                icon: "arrow-up-circle",
                command: "espNative.updateAllComponents"
            }
        ];

        const installedNodes: ComponentNode[] = loadError
            ? [{
                label: vscode.l10n.t("Could not read component lock file"),
                kind: "action",
                description: loadError,
                icon: "warning"
            }]
            : installed.length > 0
                ? installed.map(component => this.createInstalledNode(component))
                : [{
                    label: workspace ? vscode.l10n.t("No components installed") : vscode.l10n.t("Open an ESP-IDF project"),
                    kind: "action",
                    icon: "info"
                }];

        return [
            {
                label: vscode.l10n.t("Marketplace"),
                kind: "section",
                icon: "cloud",
                children: marketplaceActions
            },
            {
                label: vscode.l10n.t("Installed ({0})", installed.length),
                kind: "section",
                icon: "package",
                children: installedNodes
            }
        ];
    }

    private createInstalledNode(component: InstalledComponent): ComponentNode {
        const savedVersions = component.history?.length ?? 0;
        const children: ComponentNode[] = [
            {
                label: vscode.l10n.t("View Component Details"),
                kind: "action",
                icon: "info",
                command: "espNative.viewComponentDetails",
                arguments: [component.id]
            },
            {
                label: vscode.l10n.t("Add to Application"),
                kind: "action",
                icon: "file-code",
                command: "espNative.addComponentToApplication",
                arguments: [component.id]
            },
            {
                label: vscode.l10n.t("Check / Update"),
                kind: "action",
                icon: "arrow-up-circle",
                command: "espNative.updateComponent",
                arguments: [component.id]
            }
        ];

        if (savedVersions > 0) {
            const previous = component.history![savedVersions - 1];
            children.push({
                label: vscode.l10n.t("Rollback to {0}", previous.version),
                kind: "action",
                icon: "history",
                command: "espNative.rollbackComponent",
                arguments: [component.id]
            });
        }

        children.push({
            label: vscode.l10n.t("Uninstall"),
            kind: "action",
            icon: "trash-2",
            command: "espNative.uninstallComponent",
            arguments: [component.id]
        });

        return {
            label: component.name,
            kind: "component",
            description: component.version + (savedVersions > 0 ? " · " + vscode.l10n.t("{0} saved", savedVersions) : ""),
            icon: "package-check",
            children
        };
    }

    public dispose(): void {
        this.configListener.dispose();
        this.emitter.dispose();
    }
}
