import * as vscode from "vscode";
import { setGitHubDiagnosticLogger } from "./marketplace/GitHubAuthentication";
import { ProcessRunner } from "./core/ProcessRunner";
import { EnvironmentManager } from "./environment/EnvironmentManager";
import { SerialManager } from "./serial/SerialManager";
import { StatusBarManager } from "./statusbar/StatusBarManager";
import { CommandManager } from "./commands/CommandManager";
import { EspNativeViewProvider } from "./views/EspNativeViewProvider";
import { WorkspaceViewProvider } from "./views/WorkspaceViewProvider";
import { ComponentMarketplace } from "./component-manager/ComponentMarketplace";
import { ComponentCommands } from "./component-manager/ComponentCommands";
import { ComponentViewProvider } from "./views/ComponentViewProvider";
import { ProjectCreationManager } from "./project/ProjectCreationManager";
import { EnvironmentToolsMarketplace } from "./environment/EnvironmentToolsMarketplace";

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel("ESP Native");
    setGitHubDiagnosticLogger(message => output.appendLine("[GITHUB] " + message));

    const runner = new ProcessRunner();
    const environment = new EnvironmentManager(runner);
    const serial = new SerialManager();
    const status = new StatusBarManager();
    const projectCreation = new ProjectCreationManager(runner, output);
    const commands = new CommandManager(
        runner, output, environment, serial, status, context.workspaceState
    );
    const viewProvider = new EspNativeViewProvider(environment, serial);
    const workspaceProvider = new WorkspaceViewProvider();
    const environmentToolsMarketplace = new EnvironmentToolsMarketplace(
        runner, environment, status, output
    );
    const componentMarketplace = new ComponentMarketplace();
    const componentViewProvider = new ComponentViewProvider(componentMarketplace, environmentToolsMarketplace);
    const componentCommands = new ComponentCommands(
        componentMarketplace,
        () => componentViewProvider.refresh(),
        output
    );

    const treeView = vscode.window.createTreeView("espNative.sidebar", {
        treeDataProvider: viewProvider,
        showCollapseAll: false
    });
    const workspaceTreeView = vscode.window.createTreeView("espNative.workspace", {
        treeDataProvider: workspaceProvider,
        showCollapseAll: true
    });
    const componentTreeView = vscode.window.createTreeView("espNative.components", {
        treeDataProvider: componentViewProvider,
        showCollapseAll: false
    });

    const openSettings = vscode.commands.registerCommand(
        "espNative.openSettings",
        async () => vscode.commands.executeCommand(
            "workbench.action.openSettings", "@ext:local.esp-native"
        )
    );
    const openMarketplace = vscode.commands.registerCommand(
        "espNative.openMarketplace",
        async () => {
            // Open the ESP Native view container, then focus its Marketplace
            // TreeView through the public VS Code API instead of a workbench-only command.
            await vscode.commands.executeCommand("workbench.view.extension.espNative");
            const roots = await componentViewProvider.getChildren();
            if (roots.length > 0) {
                await componentTreeView.reveal(roots[0], {
                    select: true,
                    focus: true,
                    expand: true
                });
            }
        }
    );
    const refreshView = vscode.commands.registerCommand(
        "espNative.refreshView", () => viewProvider.refresh()
    );
    const refreshWorkspace = vscode.commands.registerCommand(
        "espNative.refreshWorkspace", () => workspaceProvider.refresh()
    );

    context.subscriptions.push(
        output, projectCreation, commands, environmentToolsMarketplace, componentCommands,
        componentViewProvider, componentTreeView, serial, status,
        viewProvider, treeView, workspaceProvider, workspaceTreeView,
        openSettings, openMarketplace, refreshView, refreshWorkspace
    );

    const config = vscode.workspace.getConfiguration("espNative");
    status.setTarget(config.get<string>("target", "esp32s3"));
    status.setPort(config.get<string>("port", "") || undefined);
    status.setEnvironment(false);
    output.appendLine("ESP Native extension activated.");
}

export function deactivate(): void {
    // Registered VS Code disposables are released through ExtensionContext.
}
