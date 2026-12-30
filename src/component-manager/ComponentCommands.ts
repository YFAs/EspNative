import * as vscode from "vscode";
import { ComponentMarketplace, type CatalogComponent } from "./ComponentMarketplace";

export class ComponentCommands implements vscode.Disposable {
    private readonly disposables: vscode.Disposable[] = [];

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

        const selected = await vscode.window.showQuickPick(
            catalog.map(component => ({
                label: component.manifest.name + "  " + component.manifest.version,
                description: component.manifest.category,
                detail: component.manifest.description,
                component
            })),
            {
                title: "ESP Native Component Marketplace",
                placeHolder: "Select a component to inspect and install",
                matchOnDescription: true
            }
        );

        if (selected) {
            await this.showComponentDetails(selected.component);
        }
    }

    private async showComponentDetails(component: CatalogComponent): Promise<void> {
        const manifest = component.manifest;
        const target = vscode.workspace.getConfiguration("espNative").get<string>("target", "esp32s3");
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
            "Dependencies: " + (manifest.dependencies.map(item => item.name).join(", ") || "None")
        ].join("\n");

        const action = await vscode.window.showInformationMessage(
            details,
            { modal: true, detail: "Marketplace commit: " + component.commit },
            "Install",
            "Cancel"
        );
        if (action !== "Install") {
            return;
        }

        if (!manifest.targets.includes(target)) {
            throw new Error(manifest.name + " does not support selected target " + target + ".");
        }

        const workspace = vscode.workspace.workspaceFolders?.[0];
        if (!workspace) {
            throw new Error("Open an ESP-IDF project folder before installing components.");
        }

        const preview = [
            "Component: " + manifest.name + " (" + manifest.version + ")",
            "Destination: " + workspace.uri.fsPath + "\\components\\" + manifest.installDirectory,
            "Files to install:",
            ...manifest.files.map(file => "  - " + file.path),
            "",
            "Every file is SHA-1 verified before copying.",
            "Existing directories are never overwritten."
        ].join("\n");

        const confirmed = await vscode.window.showWarningMessage(
            preview,
            { modal: true },
            "Confirm Install"
        );
        if (confirmed !== "Confirm Install") {
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: "Installing " + manifest.name,
                cancellable: false
            },
            () => this.marketplace.install(workspace.uri.fsPath, component)
        );

        this.output.appendLine(
            "[COMPONENT] Installed " + manifest.id + "@" + manifest.version +
            " from " + component.commit + "."
        );
        this.refreshView();
        void vscode.window.showInformationMessage(manifest.name + " installed successfully.");
    }

    private async uninstall(id?: string): Promise<void> {
        const workspace = vscode.workspace.workspaceFolders?.[0];
        if (!workspace) {
            throw new Error("Open the project from which you want to uninstall a component.");
        }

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
            "Only the recorded package files will be removed. If the directory contains " +
            "user-added or missing files, removal is refused.",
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
