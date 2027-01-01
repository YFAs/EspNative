import * as vscode from "vscode";
import {
    ComponentMarketplace,
    type CatalogComponent
} from "./ComponentMarketplace";
import { ComponentProjectIntegration, type ComponentVisibility } from "./ComponentProjectIntegration";

export class ComponentCommands implements vscode.Disposable {
    private readonly disposables: vscode.Disposable[] = [];
    private readonly projectIntegration = new ComponentProjectIntegration();

    public constructor(
        private readonly marketplace: ComponentMarketplace,
        private readonly refreshView: () => void,
        private readonly output: vscode.OutputChannel
    ) {
        this.disposables.push(
            vscode.commands.registerCommand("espNative.browseComponents", () =>
                this.run(() => this.browse())
            ),
            vscode.commands.registerCommand("espNative.installComponent", () =>
                this.run(() => this.browse())
            ),
            vscode.commands.registerCommand("espNative.uninstallComponent", (id?: string) =>
                this.run(() => this.uninstall(id))
            ),
            vscode.commands.registerCommand("espNative.addComponentToApplication", (id?: string) =>
                this.run(() => this.addToApplication(id))
            ),
            vscode.commands.registerCommand("espNative.updateComponent", (id?: string) =>
                this.run(() => this.updateComponent(id))
            ),
            vscode.commands.registerCommand("espNative.updateAllComponents", () =>
                this.run(() => this.updateAllComponents())
            ),
            vscode.commands.registerCommand("espNative.rollbackComponent", (id?: string) =>
                this.run(() => this.rollbackComponent(id))
            ),
            vscode.commands.registerCommand("espNative.checkComponentUpdates", () =>
                this.run(() => this.checkComponentUpdates())
            ),
            vscode.commands.registerCommand("espNative.refreshComponents", () =>
                this.refreshView()
            )
        );
    }

    private async browse(): Promise<void> {
        const catalog = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Loading ESP Native Marketplace"),
                cancellable: false
            },
            () => this.marketplace.getCatalog()
        );

        if (catalog.length === 0) {
            void vscode.window.showInformationMessage(vscode.l10n.t("No installable components are published."));
            return;
        }

        const categories = [...new Set(catalog.map(item => item.manifest.category))]
            .sort((a, b) => a.localeCompare(b));
        const category = await vscode.window.showQuickPick(
            [{ label: vscode.l10n.t("All categories"), value: undefined },
                ...categories.map(value => ({ label: value, value }))],
            {
                title: vscode.l10n.t("ESP Native Component Marketplace"),
                placeHolder: vscode.l10n.t("Filter by category")
            }
        );
        if (!category) {
            return;
        }

        const workspace = this.getWorkspace();
        const installed = workspace
            ? await this.marketplace.getInstalled(workspace.uri.fsPath)
            : [];
        const installedIds = new Set(installed.map(item => item.id));
        const filtered = catalog.filter(item =>
            !category.value || item.manifest.category === category.value
        );

        const selected = await vscode.window.showQuickPick(
            filtered.map(component => ({
                label: component.manifest.name + "  " + component.manifest.version,
                description: component.manifest.category +
                    (installedIds.has(component.manifest.id) ? " · " + vscode.l10n.t("Installed") : ""),
                detail: component.manifest.description,
                component
            })),
            {
                title: vscode.l10n.t("ESP Native Component Marketplace"),
                placeHolder: vscode.l10n.t("Search components by name, category or description"),
                matchOnDescription: true,
                matchOnDetail: true
            }
        );

        if (selected) {
            await this.showComponentDetails(selected.component, catalog);
        }
    }

    private async showComponentDetails(
        component: CatalogComponent,
        catalog: CatalogComponent[]
    ): Promise<void> {
        const manifest = component.manifest;
        const workspace = this.getWorkspace();
        const installed = workspace
            ? await this.marketplace.getInstalled(workspace.uri.fsPath)
            : [];
        const installedItem = installed.find(item => item.id === manifest.id);
        const latest = this.marketplace.getAvailableUpdates(
            installed,
            catalog
        ).find(item => item.installed.id === manifest.id)?.latest;
        const history = installedItem?.history ?? [];

        const dependencyText = manifest.dependencies.length > 0
            ? manifest.dependencies.map(item =>
                item.name + (item.kind === "marketplace"
                    ? " " + (item.version ?? "*") + " (Marketplace)"
                    : " (ESP-IDF)")
            ).join(", ")
            : vscode.l10n.t("None");

        const details = [
            manifest.description,
            "",
            vscode.l10n.t("Version: {0}", manifest.version),
            vscode.l10n.t("Category: {0}", manifest.category),
            vscode.l10n.t("Targets: {0}", manifest.targets.join(", ")),
            vscode.l10n.t("ESP-IDF minimum: {0}", manifest.espIdf.minVersion ?? vscode.l10n.t("Not specified")),
            vscode.l10n.t("License: {0}", manifest.license),
            vscode.l10n.t("Maintainer: {0}", manifest.maintainer),
            vscode.l10n.t("Install directory: components/{0}", manifest.installDirectory),
            vscode.l10n.t("Files: {0}", manifest.files.length),
            vscode.l10n.t("Dependencies: {0}", dependencyText),
            installedItem ? vscode.l10n.t("Installed version: {0}", installedItem.version) : vscode.l10n.t("Not installed"),
            latest ? vscode.l10n.t("Update available: {0}", latest.manifest.version) : "",
            history.length > 0 ? vscode.l10n.t("Saved versions: {0}", history.map(item => item.version).join(", ")) : ""
        ].filter(Boolean).join("\n");

        const actions = installedItem
            ? [
                vscode.l10n.t("Add to Application"),
                ...(latest ? [vscode.l10n.t("Update")] : []),
                ...(history.length > 0 ? [vscode.l10n.t("Rollback")] : []),
                vscode.l10n.t("Uninstall"),
                vscode.l10n.t("Close")
            ]
            : [vscode.l10n.t("Install"), vscode.l10n.t("Close")];

        const action = await vscode.window.showInformationMessage(
            details,
            { modal: true, detail: vscode.l10n.t("Marketplace commit: {0}", component.commit) },
            ...actions
        );

        if (!action || action === vscode.l10n.t("Close")) {
            return;
        }
        if (!workspace) {
            throw new Error(vscode.l10n.t("Open an ESP Native project folder before managing components."));
        }

        if (action === vscode.l10n.t("Install")) {
            await this.installWithPreview(workspace.uri.fsPath, component, catalog);
        } else if (action === vscode.l10n.t("Add to Application")) {
            await this.addToApplication(manifest.id);
        } else if (action === vscode.l10n.t("Update")) {
            await this.updateComponent(manifest.id);
        } else if (action === vscode.l10n.t("Rollback")) {
            await this.rollbackComponent(manifest.id);
        } else if (action === vscode.l10n.t("Uninstall")) {
            await this.uninstall(manifest.id);
        }
    }

    private async installWithPreview(
        workspaceRoot: string,
        component: CatalogComponent,
        catalog: CatalogComponent[]
    ): Promise<void> {
        const installed = await this.marketplace.getInstalled(workspaceRoot);
        const target = vscode.workspace.getConfiguration("espNative")
            .get<string>("target", "esp32s3");
        const plan = this.marketplace.getInstallPlan(component, catalog, installed, target);

        const preview = [
            vscode.l10n.t("Requested component: {0}", component.manifest.name),
            vscode.l10n.t("Dependency installation order:"),
            ...plan.map(item =>
                "  - " + item.manifest.name + " " + item.manifest.version
            ),
            "",
            vscode.l10n.t("Destination: {0}\\components\\", workspaceRoot),
            vscode.l10n.t("Each file is checked against its Git blob SHA-1 before installation."),
            vscode.l10n.t("Existing or unmanaged directories are never overwritten.")
        ].join("\n");

        const confirmed = await vscode.window.showWarningMessage(
            preview,
            { modal: true },
            vscode.l10n.t("Confirm Install")
        );
        if (confirmed !== vscode.l10n.t("Confirm Install")) {
            return;
        }

        const installedIds = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Installing component dependency plan"),
                cancellable: false
            },
            () => this.marketplace.installWithDependencies(
                workspaceRoot,
                component,
                catalog,
                target
            )
        );

        this.output.appendLine(
            "[COMPONENT] Installed dependency plan: " + installedIds.join(", ") + "."
        );
        this.refreshView();

        const add = await vscode.window.showInformationMessage(
            vscode.l10n.t("{0} installed successfully. Add it to the application CMake file?", component.manifest.name),
            vscode.l10n.t("Add to Application"),
            vscode.l10n.t("Later")
        );
        if (add === vscode.l10n.t("Add to Application")) {
            await this.addToApplication(component.manifest.id);
        }
    }

    private async addToApplication(id?: string): Promise<void> {
        const workspace = this.getWorkspace();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        if (installed.length === 0) {
            void vscode.window.showInformationMessage(vscode.l10n.t("Install a component before adding it to the application."));
            return;
        }

        const selected = id
            ? installed.find(item => item.id === id)
            : await vscode.window.showQuickPick(
                installed.map(item => ({
                    label: item.name,
                    description: item.version,
                    detail: item.installPath,
                    component: item
                })),
                { title: vscode.l10n.t("Add Component to Application"), placeHolder: vscode.l10n.t("Select an installed component") }
            ).then(item => item?.component);

        if (!selected) {
            return;
        }

        const visibility = await vscode.window.showQuickPick(
            [
                {
                    label: vscode.l10n.t("Public dependency (REQUIRES)"),
                    description: vscode.l10n.t("Expose the component dependency to consumers of the main component."),
                    value: "REQUIRES" as const
                },
                {
                    label: vscode.l10n.t("Private dependency (PRIV_REQUIRES)"),
                    description: vscode.l10n.t("Keep the dependency private to the main component."),
                    value: "PRIV_REQUIRES" as const
                }
            ],
            { title: vscode.l10n.t("Dependency Visibility"), placeHolder: vscode.l10n.t("Choose CMake dependency visibility") }
        );
        if (!visibility) {
            return;
        }

        const componentName = selected.installPath.split("/").pop();
        if (!componentName) {
            throw new Error(vscode.l10n.t("Installed component has an invalid installation path."));
        }

        const preview = await this.projectIntegration.previewAdd(
            workspace.uri.fsPath,
            componentName,
            visibility.value as ComponentVisibility
        );
        if (preview.alreadyPresent) {
            void vscode.window.showInformationMessage(
                vscode.l10n.t("{0} is already listed in main/CMakeLists.txt.", componentName)
            );
            return;
        }

        const relativePath = pathRelative(workspace.uri.fsPath, preview.filePath);
        const confirmed = await vscode.window.showWarningMessage(
            vscode.l10n.t("Add {0} to {1} in {2}?\n\nThe file will be updated atomically. Existing CMake content will be preserved.", componentName, preview.visibility, relativePath),
            { modal: true },
            vscode.l10n.t("Apply CMake Change")
        );
        if (confirmed !== vscode.l10n.t("Apply CMake Change")) {
            return;
        }

        await this.projectIntegration.apply(preview);
        this.output.appendLine(
            "[COMPONENT] Added " + componentName + " to " + preview.visibility + " in " + relativePath + "."
        );
        void vscode.window.showInformationMessage(vscode.l10n.t("{0} added to the application.", componentName));
    }

    private async updateComponent(id?: string): Promise<void> {
        const workspace = this.getWorkspace();
        const catalog = await this.marketplace.getCatalog();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        const updates = this.marketplace.getAvailableUpdates(installed, catalog);

        const selected = id
            ? updates.find(item => item.installed.id === id)
            : await vscode.window.showQuickPick(
                updates.map(item => ({
                    label: item.installed.name,
                    description: item.installed.version + " → " + item.latest.manifest.version,
                    componentId: item.installed.id
                })),
                { title: vscode.l10n.t("Update ESP Native Components"), placeHolder: vscode.l10n.t("Select a component to update") }
            ).then(item => updates.find(update => update.installed.id === item?.componentId));

        if (!selected) {
            void vscode.window.showInformationMessage(vscode.l10n.t("No update is available for this component."));
            return;
        }

        const target = vscode.workspace.getConfiguration("espNative")
            .get<string>("target", "esp32s3");
        if (!selected.latest.manifest.targets.includes(target)) {
            throw new Error(
                vscode.l10n.t("{0} does not support selected target {1}.", selected.latest.manifest.name, target)
            );
        }

        const confirmed = await vscode.window.showWarningMessage(
            vscode.l10n.t("Update {0} from {1} to {2}?\\n\\nLocally modified, missing or extra files will prevent the update. The previous version will be saved for rollback.",
                selected.installed.name,
                selected.installed.version,
                selected.latest.manifest.version
            ),
            { modal: true },
            vscode.l10n.t("Update Component")
        );
        if (confirmed !== vscode.l10n.t("Update Component")) {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Updating {0}", selected.installed.name),
                cancellable: false
            },
            () => this.marketplace.updateComponent(workspace.uri.fsPath, selected.latest)
        );

        this.output.appendLine(
            "[COMPONENT] Updated " + selected.installed.id + " to " + selected.latest.manifest.version + "."
        );
        this.refreshView();
        void vscode.window.showInformationMessage(vscode.l10n.t("{0} updated successfully.", selected.installed.name));
    }

    private async updateAllComponents(): Promise<void> {
        const workspace = this.getWorkspace();
        const catalog = await this.marketplace.getCatalog();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        const updates = this.marketplace.getAvailableUpdates(installed, catalog);
        if (updates.length === 0) {
            void vscode.window.showInformationMessage(vscode.l10n.t("All installed components are up to date."));
            return;
        }

        const updateList = updates.map(item =>
            item.installed.name + ": " + item.installed.version + " → " + item.latest.manifest.version
        ).join("\n");
        const confirmed = await vscode.window.showWarningMessage(
            vscode.l10n.t("Update {0} component(s)?\n\n{1}\n\nEvery component is checked for local modifications before replacement.", updates.length, updateList),
            { modal: true },
            vscode.l10n.t("Update All")
        );
        if (confirmed !== vscode.l10n.t("Update All")) {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Updating ESP Native components"),
                cancellable: false
            },
            async progress => {
                for (let index = 0; index < updates.length; index += 1) {
                    const item = updates[index];
                    progress.report({
                        message: item.installed.name,
                        increment: 100 / updates.length
                    });
                    await this.marketplace.updateComponent(workspace.uri.fsPath, item.latest);
                }
            }
        );

        this.output.appendLine("[COMPONENT] Updated " + updates.length + " component(s).");
        this.refreshView();
        void vscode.window.showInformationMessage(vscode.l10n.t("All component updates completed."));
    }

    private async checkComponentUpdates(): Promise<void> {
        const workspace = this.getWorkspace();
        const catalog = await this.marketplace.getCatalog();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        const updates = this.marketplace.getAvailableUpdates(installed, catalog);
        if (updates.length === 0) {
            void vscode.window.showInformationMessage(vscode.l10n.t("All installed components are up to date."));
            return;
        }

        const selected = await vscode.window.showQuickPick(
            updates.map(item => ({
                label: item.installed.name,
                description: item.installed.version + " → " + item.latest.manifest.version,
                item
            })),
            {
                title: vscode.l10n.t("Component Updates Available"),
                placeHolder: vscode.l10n.t("Select an update, or run Update All from the Components view")
            }
        );
        if (selected) {
            await this.updateComponent(selected.item.installed.id);
        }
    }

    private async rollbackComponent(id?: string): Promise<void> {
        const workspace = this.getWorkspace();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        const candidates = installed.filter(item => (item.history?.length ?? 0) > 0);
        if (candidates.length === 0) {
            void vscode.window.showInformationMessage(vscode.l10n.t("No saved component versions are available for rollback."));
            return;
        }

        const selected = id
            ? candidates.find(item => item.id === id)
            : await vscode.window.showQuickPick(
                candidates.map(item => ({
                    label: item.name,
                    description: item.version,
                    detail: vscode.l10n.t("Rollback to {0}", item.history![item.history!.length - 1].version),
                    component: item
                })),
                { title: vscode.l10n.t("Rollback Component"), placeHolder: vscode.l10n.t("Select a component") }
            ).then(item => item?.component);

        if (!selected) {
            return;
        }
        const previous = selected.history![selected.history!.length - 1];
        const confirmed = await vscode.window.showWarningMessage(
            vscode.l10n.t("Rollback {0} from {1} to {2}?\n\nThe currently installed version will be replaced.", selected.name, selected.version, previous.version),
            { modal: true },
            vscode.l10n.t("Rollback")
        );
        if (confirmed !== vscode.l10n.t("Rollback")) {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: vscode.l10n.t("Rolling back {0}", selected.name),
                cancellable: false
            },
            () => this.marketplace.rollbackComponent(workspace.uri.fsPath, selected.id)
        );

        this.output.appendLine(
            "[COMPONENT] Rolled back " + selected.id + " to " + previous.version + "."
        );
        this.refreshView();
        void vscode.window.showInformationMessage(vscode.l10n.t("{0} rolled back to {1}.", selected.name, previous.version));
    }

    private async uninstall(id?: string): Promise<void> {
        const workspace = this.getWorkspace();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        if (installed.length === 0) {
            void vscode.window.showInformationMessage(vscode.l10n.t("No ESP Native components are installed."));
            return;
        }

        const selected = id
            ? installed.find(item => item.id === id)
            : await vscode.window.showQuickPick(
                installed.map(component => ({
                    label: component.name,
                    description: component.version,
                    detail: component.installPath,
                    component
                })),
                {
                    title: vscode.l10n.t("Uninstall ESP Native Component"),
                    placeHolder: vscode.l10n.t("Select an installed component")
                }
            ).then(item => item?.component);

        if (!selected) {
            return;
        }

        const confirmation = await vscode.window.showWarningMessage(
            vscode.l10n.t("Uninstall {0} {1}?\n\nOnly unchanged, hash-verified package files will be removed. If another installed component depends on it, removal is refused.", selected.name, selected.version),
            { modal: true },
            vscode.l10n.t("Uninstall")
        );
        if (confirmation !== vscode.l10n.t("Uninstall")) {
            return;
        }

        await this.marketplace.uninstall(workspace.uri.fsPath, selected.id);
        this.output.appendLine("[COMPONENT] Uninstalled " + selected.id + ".");
        this.refreshView();
        void vscode.window.showInformationMessage(vscode.l10n.t("{0} uninstalled.", selected.name));
    }

    private getWorkspace(): vscode.WorkspaceFolder {
        const workspace = vscode.workspace.workspaceFolders?.[0];
        if (!workspace) {
            throw new Error(vscode.l10n.t("Open an ESP Native project folder before managing components."));
        }
        return workspace;
    }

    private async run(action: () => Promise<void>): Promise<void> {
        try {
            await action();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.output.appendLine("[COMPONENT ERROR] " + message);
            void vscode.window.showErrorMessage(message);
        }
    }

    public dispose(): void {
        for (const item of this.disposables) {
            item.dispose();
        }
        this.disposables.length = 0;
    }
}

function pathRelative(root: string, filePath: string): string {
    return filePath.slice(root.length).replace(/^[\\/]+/, "").replace(/\\/g, "/");
}
