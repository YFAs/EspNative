import * as vscode from "vscode";
import { t } from "../i18n";
import {
    ComponentMarketplace,
    type InstalledComponent
} from "../component-manager/ComponentMarketplace";
import {
    EnvironmentToolsMarketplace,
    type InstalledEnvironmentItem
} from "../environment/EnvironmentToolsMarketplace";

interface ComponentNode {
    label: string;
    kind: "section" | "action" | "component" | "environment";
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
        private readonly marketplace: ComponentMarketplace,
        private readonly environmentMarketplace: EnvironmentToolsMarketplace
    ) {
        this.configListener = vscode.workspace.onDidChangeConfiguration(event => {
            if (
                event.affectsConfiguration("espNative.language") ||
                event.affectsConfiguration("espNative.idfPath") ||
                event.affectsConfiguration("espNative.pythonPath") ||
                event.affectsConfiguration("espNative.pythonEnvPath") ||
                event.affectsConfiguration("espNative.toolsPath") ||
                event.affectsConfiguration("espNative.toolVersions")
            ) this.refresh();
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
            : (element.kind === "component" || element.kind === "environment") &&
                (element.children?.length ?? 0) > 0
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

        let environmentItems: InstalledEnvironmentItem[] = [];
        let environmentError: string | undefined;
        try {
            environmentItems = await this.environmentMarketplace.getInstalledInventory();
        } catch (error) {
            environmentError = error instanceof Error ? error.message : String(error);
        }

        const marketplaceActions: ComponentNode[] = [
            {
                label: t("Browse Components"),
                kind: "action",
                icon: "search",
                command: "espNative.browseComponents"
            },
            {
                label: t("ESP-IDF SDK Versions"),
                kind: "action",
                icon: "server",
                command: "espNative.browseEnvironmentTools",
                arguments: ["idf"]
            },
            {
                label: t("Python Runtime Versions"),
                kind: "action",
                icon: "code",
                command: "espNative.browseEnvironmentTools",
                arguments: ["python"]
            },
            {
                label: t("Toolchains and Build Tools"),
                kind: "action",
                icon: "wrench",
                command: "espNative.browseEnvironmentTools",
                arguments: ["tools"]
            },
            {
                label: vscode.l10n.t("Check for Component Updates"),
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

        const environmentNodes = environmentError
            ? [{
                label: t("Environment inventory unavailable"),
                kind: "action" as const,
                description: environmentError,
                icon: "warning"
            }]
            : this.createEnvironmentGroups(environmentItems);

        return [
            {
                label: vscode.l10n.t("Marketplace"),
                kind: "section",
                icon: "cloud",
                expanded: true,
                children: marketplaceActions
            },
            {
                label: t("Installed Environment Versions ({0})").replace("{0}", String(environmentItems.length)),
                kind: "section",
                icon: "server",
                children: environmentNodes
            },
            {
                label: vscode.l10n.t("Installed Components ({0})", installed.length),
                kind: "section",
                icon: "package",
                children: installedNodes
            }
        ];
    }

    private createEnvironmentGroups(items: InstalledEnvironmentItem[]): ComponentNode[] {
        const categories: Array<{
            label: string;
            category: InstalledEnvironmentItem["category"];
            icon: string;
            commandCategory: "idf" | "python" | "tools";
        }> = [
            { label: t("ESP-IDF SDK"), category: "ESP-IDF SDK", icon: "server", commandCategory: "idf" },
            { label: t("Python Runtimes"), category: "Python Runtime", icon: "code", commandCategory: "python" },
            { label: t("ESP-IDF Managed Tools"), category: "ESP-IDF Tool", icon: "wrench", commandCategory: "tools" }
        ];

        return categories.map(category => {
            const matching = items.filter(item => item.category === category.category);
            return {
                label: category.label + " (" + matching.length + ")",
                kind: "section",
                icon: category.icon,
                children: matching.length > 0
                    ? matching.map(item => this.createEnvironmentNode(item, category.commandCategory))
                    : [{
                        label: t("No installed versions"),
                        kind: "action",
                        icon: "info"
                    }]
            };
        });
    }

    private createEnvironmentNode(
        item: InstalledEnvironmentItem,
        commandCategory: "idf" | "python" | "tools"
    ): ComponentNode {
        const toolName = commandCategory === "tools" ? item.name : undefined;
        return {
            label: item.name + " " + item.version,
            kind: "environment",
            description: item.active ? t("Active version") : t("Installed"),
            icon: item.active ? "check-circle" : "package",
            children: [
                {
                    label: t("Manage Versions"),
                    kind: "action",
                    icon: "arrow-left-right",
                    command: "espNative.browseEnvironmentTools",
                    arguments: toolName ? [commandCategory, toolName] : [commandCategory]
                },
                {
                    label: item.path,
                    kind: "action",
                    icon: "folder"
                }
            ]
        };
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
