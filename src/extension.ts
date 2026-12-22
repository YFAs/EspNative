import * as vscode from "vscode";
import { ProcessRunner } from "./core/ProcessRunner";
import { EnvironmentManager } from "./environment/EnvironmentManager";
import { SerialManager } from "./serial/SerialManager";
import { StatusBarManager } from "./statusbar/StatusBarManager";
import { CommandManager } from "./commands/CommandManager";

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel("ESP Native");
    const runner = new ProcessRunner();
    const environment = new EnvironmentManager(runner);
    const serial = new SerialManager();
    const status = new StatusBarManager();
    const commands = new CommandManager(
        runner, output, environment, serial, status
    );

    context.subscriptions.push(
        output,
        commands,
        serial,
        status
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