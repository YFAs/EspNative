import * as vscode from "vscode";
import {
    ComponentMarketplace,
    type CatalogComponent,
    type InstalledComponent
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
                title: "Loading ESP Native Marketplace",
                cancellable: false
            },
            () => this.marketplace.getCatalog()
        );

        if (catalog.length === 0) {
            void vscode.window.showInformationMessage("No installable components are published.");
            return;
        }

        const categories = [...new Set(catalog.map(item => item.manifest.category))]
            .sort((a, b) => a.localeCompare(b));
        const category = await vscode.window.showQuickPick(
            [{ label: "All categories", value: undefined },
                ...categories.map(value => ({ label: value, value }))],
            {
                title: "ESP Native Component Marketplace",
                placeHolder: "Filter by category"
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
                    (installedIds.has(component.manifest.id) ? " · Installed" : ""),
                detail: component.manifest.description,
                component
            })),
            {
                title: "ESP Native Component Marketplace",
                placeHolder: "Search components by name, category or description",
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
            : "None";

        const details = [
            manifest.description,
            "",
            "Version: " + manifest.version,
            "Category: " + manifest.category,
            "Targets: " + manifest.targets.join(", "),
            "ESP-IDF minimum: " + (manifest.espIdf.minVersion ?? "Not specified"),
            "License: " + manifest.license,
            "Maintainer: " + manifest.maintainer,
            "Install directory: components/" + manifest.installDirectory,
            "Files: " + manifest.files.length,
            "Dependencies: " + dependencyText,
            installedItem ? "Installed version: " + installedItem.version : "Not installed",
            latest ? "Update available: " + latest.manifest.version : "",
            history.length > 0 ? "Saved versions: " + history.map(item => item.version).join(", ") : ""
        ].filter(Boolean).join("\n");

        const actions = installedItem
            ? [
                "Add to Application",
                ...(latest ? ["Update"] : []),
                ...(history.length > 0 ? ["Rollback"] : []),
                "Uninstall",
                "Close"
            ]
            : ["Install", "Close"];

        const action = await vscode.window.showInformationMessage(
            details,
            { modal: true, detail: "Marketplace commit: " + component.commit },
            ...actions
        );

        if (!action || action === "Close") {
            return;
        }
        if (!workspace) {
            throw new Error("Open an ESP-IDF project folder before managing components.");
        }

        if (action === "Install") {
            await this.installWithPreview(workspace.uri.fsPath, component, catalog);
        } else if (action === "Add to Application") {
            await this.addToApplication(manifest.id);
        } else if (action === "Update") {
            await this.updateComponent(manifest.id);
        } else if (action === "Rollback") {
            await this.rollbackComponent(manifest.id);
        } else if (action === "Uninstall") {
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
            "Requested component: " + component.manifest.name,
            "Dependency installation order:",
            ...plan.map(item =>
                "  - " + item.manifest.name + " " + item.manifest.version
            ),
            "",
            "Destination: " + workspaceRoot + "\\components\\",
            "Each file is checked against its Git blob SHA-1 before installation.",
            "Existing or unmanaged directories are never overwritten."
        ].join("\n");

        const confirmed = await vscode.window.showWarningMessage(
            preview,
            { modal: true },
            "Confirm Install"
        );
        if (confirmed !== "Confirm Install") {
            return;
        }

        const installedIds = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "Installing component dependency plan",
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
            component.manifest.name + " installed successfully. Add it to the application CMake file?",
            "Add to Application",
            "Later"
        );
        if (add === "Add to Application") {
            await this.addToApplication(component.manifest.id);
        }
    }

    private async addToApplication(id?: string): Promise<void> {
        const workspace = this.getWorkspace();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        if (installed.length === 0) {
            void vscode.window.showInformationMessage("Install a component before adding it to the application.");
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
                { title: "Add Component to Application", placeHolder: "Select an installed component" }
            ).then(item => item?.component);

        if (!selected) {
            return;
        }

        const visibility = await vscode.window.showQuickPick(
            [
                {
                    label: "Public dependency (REQUIRES)",
                    description: "Expose the component dependency to consumers of the main component.",
                    value: "REQUIRES" as const
                },
                {
                    label: "Private dependency (PRIV_REQUIRES)",
                    description: "Keep the dependency private to the main component.",
                    value: "PRIV_REQUIRES" as const
                }
            ],
            { title: "Dependency Visibility", placeHolder: "Choose CMake dependency visibility" }
        );
        if (!visibility) {
            return;
        }

        const componentName = selected.installPath.split("/").pop();
        if (!componentName) {
            throw new Error("Installed component has an invalid installation path.");
        }

        const preview = await this.projectIntegration.previewAdd(
            workspace.uri.fsPath,
            componentName,
            visibility.value as ComponentVisibility
        );
        if (preview.alreadyPresent) {
            void vscode.window.showInformationMessage(
                componentName + " is already listed in main/CMakeLists.txt."
            );
            return;
        }

        const relativePath = pathRelative(workspace.uri.fsPath, preview.filePath);
        const confirmed = await vscode.window.showWarningMessage(
            "Add " + componentName + " to " + preview.visibility + " in " + relativePath + "?\n\n" +
            "The file will be updated atomically. Existing CMake content will be preserved.",
            { modal: true },
            "Apply CMake Change"
        );
        if (confirmed !== "Apply CMake Change") {
            return;
        }

        await this.projectIntegration.apply(preview);
        this.output.appendLine(
            "[COMPONENT] Added " + componentName + " to " + preview.visibility + " in " + relativePath + "."
        );
        void vscode.window.showInformationMessage(componentName + " added to the application.");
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
                { title: "Update ESP Native Components", placeHolder: "Select a component to update" }
            ).then(item => updates.find(update => update.installed.id === item?.componentId));

        if (!selected) {
            void vscode.window.showInformationMessage("No update is available for this component.");
            return;
        }

        const target = vscode.workspace.getConfiguration("espNative")
            .get<string>("target", "esp32s3");
        if (!selected.latest.manifest.targets.includes(target)) {
            throw new Error(
                selected.latest.manifest.name + " does not support selected target " + target + "."
            );
        }

        const confirmed = await vscode.window.showWarningMessage(
            "Update " + selected.installed.name + " from " + selected.installed.version +
            " to " + selected.latest.manifest.version + "?\n\n" +
            "Locally modified, missing or extra files will prevent the update. " +
            "The previous version will be saved for rollback.",
            { modal: true },
            "Update Component"
        );
        if (confirmed !== "Update Component") {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "Updating " + selected.installed.name,
                cancellable: false
            },
            () => this.marketplace.updateComponent(workspace.uri.fsPath, selected.latest)
        );

        this.output.appendLine(
            "[COMPONENT] Updated " + selected.installed.id + " to " + selected.latest.manifest.version + "."
        );
        this.refreshView();
        void vscode.window.showInformationMessage(selected.installed.name + " updated successfully.");
    }

    private async updateAllComponents(): Promise<void> {
        const workspace = this.getWorkspace();
        const catalog = await this.marketplace.getCatalog();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        const updates = this.marketplace.getAvailableUpdates(installed, catalog);
        if (updates.length === 0) {
            void vscode.window.showInformationMessage("All installed components are up to date.");
            return;
        }

        const confirmed = await vscode.window.showWarningMessage(
            "Update " + updates.length + " component(s)?\n\n" +
            updates.map(item =>
                item.installed.name + ": " + item.installed.version +
                " → " + item.latest.manifest.version
            ).join("\n") +
            "\n\nEvery component is checked for local modifications before replacement.",
            { modal: true },
            "Update All"
        );
        if (confirmed !== "Update All") {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "Updating ESP Native components",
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
        void vscode.window.showInformationMessage("All component updates completed.");
    }

    private async checkComponentUpdates(): Promise<void> {
        const workspace = this.getWorkspace();
        const catalog = await this.marketplace.getCatalog();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        const updates = this.marketplace.getAvailableUpdates(installed, catalog);
        if (updates.length === 0) {
            void vscode.window.showInformationMessage("All installed components are up to date.");
            return;
        }

        const selected = await vscode.window.showQuickPick(
            updates.map(item => ({
                label: item.installed.name,
                description: item.installed.version + " → " + item.latest.manifest.version,
                item
            })),
            {
                title: "Component Updates Available",
                placeHolder: "Select an update, or run Update All from the Components view"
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
            void vscode.window.showInformationMessage("No saved component versions are available for rollback.");
            return;
        }

        const selected = id
            ? candidates.find(item => item.id === id)
            : await vscode.window.showQuickPick(
                candidates.map(item => ({
                    label: item.name,
                    description: item.version,
                    detail: "Rollback to " + item.history![item.history!.length - 1].version,
                    component: item
                })),
                { title: "Rollback Component", placeHolder: "Select a component" }
            ).then(item => item?.component);

        if (!selected) {
            return;
        }
        const previous = selected.history![selected.history!.length - 1];
        const confirmed = await vscode.window.showWarningMessage(
            "Rollback " + selected.name + " from " + selected.version +
            " to " + previous.version + "?\n\nThe currently installed version will be replaced.",
            { modal: true },
            "Rollback"
        );
        if (confirmed !== "Rollback") {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "Rolling back " + selected.name,
                cancellable: false
            },
            () => this.marketplace.rollbackComponent(workspace.uri.fsPath, selected.id)
        );

        this.output.appendLine(
            "[COMPONENT] Rolled back " + selected.id + " to " + previous.version + "."
        );
        this.refreshView();
        void vscode.window.showInformationMessage(selected.name + " rolled back to " + previous.version + ".");
    }

    private async uninstall(id?: string): Promise<void> {
        const workspace = this.getWorkspace();
        const installed = await this.marketplace.getInstalled(workspace.uri.fsPath);
        if (installed.length === 0) {
            void vscode.window.showInformationMessage("No ESP Native components are installed.");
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
                    title: "Uninstall ESP Native Component",
                    placeHolder: "Select an installed component"
                }
            ).then(item => item?.component);

        if (!selected) {
            return;
        }

        const confirmation = await vscode.window.showWarningMessage(
            "Uninstall " + selected.name + " " + selected.version + "?\n\n" +
            "Only unchanged, hash-verified package files will be removed. " +
            "If another installed component depends on it, removal is refused.",
            { modal: true },
            "Uninstall"
        );
        if (confirmation !== "Uninstall") {
            return;
        }

        await this.marketplace.uninstall(workspace.uri.fsPath, selected.id);
        this.output.appendLine("[COMPONENT] Uninstalled " + selected.id + ".");
        this.refreshView();
        void vscode.window.showInformationMessage(selected.name + " uninstalled.");
    }

    private getWorkspace(): vscode.WorkspaceFolder {
        const workspace = vscode.workspace.workspaceFolders?.[0];
        if (!workspace) {
            throw new Error("Open an ESP-IDF project folder before managing components.");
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
