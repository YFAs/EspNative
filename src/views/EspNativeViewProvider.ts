import * as path from "node:path";
import * as vscode from "vscode";
import { EnvironmentManager } from "../environment/EnvironmentManager";
import { SerialManager } from "../serial/SerialManager";

interface EspNativeNode {
    readonly label: string;
    readonly kind: "section" | "info" | "action";
    readonly description?: string;
    readonly icon?: string;
    readonly command?: string;
    readonly expanded?: boolean;
    readonly children?: readonly EspNativeNode[];
}

export class EspNativeViewProvider
    implements vscode.TreeDataProvider<EspNativeNode>, vscode.Disposable {

    private readonly emitter =
        new vscode.EventEmitter<EspNativeNode | undefined | void>();

    public readonly onDidChangeTreeData = this.emitter.event;

    private readonly configListener: vscode.Disposable;

    public constructor(
        private readonly environment: EnvironmentManager,
        private readonly serial: SerialManager
    ) {
        this.configListener =
            vscode.workspace.onDidChangeConfiguration(event => {
                if (event.affectsConfiguration("espNative")) {
                    this.refresh();
                }
            });
    }

    public refresh(): void {
        this.emitter.fire();
    }

    public getTreeItem(element: EspNativeNode): vscode.TreeItem {
        const collapsibleState = element.kind === "section"
            ? element.expanded
                ? vscode.TreeItemCollapsibleState.Expanded
                : vscode.TreeItemCollapsibleState.Collapsed
            : vscode.TreeItemCollapsibleState.None;

        const item = new vscode.TreeItem(element.label, collapsibleState);
        item.description = element.description;
        item.contextValue = element.kind;

        if (element.icon) {
            item.iconPath = new vscode.ThemeIcon(element.icon);
        }

        if (element.command) {
            item.command = {
                command: element.command,
                title: element.label
            };
        }

        return item;
    }

    public getChildren(element?: EspNativeNode): EspNativeNode[] {
        if (element) return [...(element.children ?? [])];

        const t = vscode.l10n.t;
        const config = vscode.workspace.getConfiguration("espNative");
        const workspace = vscode.workspace.workspaceFolders?.[0];
        const state = this.environment.getState();

        const target = config.get<string>("target", "esp32s3").toUpperCase();
        const framework = config.get<string>("framework", "espidf");
        const port = this.serial.getSelectedPort() || config.get<string>("port", "");
        const workspaceName = workspace
            ? path.basename(workspace.uri.fsPath)
            : t("No project open");

        const ready = state?.ready === true;
        const frameworkName = framework === "esphal"
            ? t("ESP-HAL · Rust")
            : t("ESP-IDF · C/C++");
        const environmentState = framework === "esphal"
            ? t("Rust toolchain")
            : ready
                ? t("ESP-IDF ready")
                : t("ESP-IDF not configured");

        return [
            {
                label: t("Quick Actions"),
                kind: "section",
                icon: "rocket",
                expanded: true,
                children: [
                    {
                        label: t("Build"),
                        description: t("Compile firmware"),
                        kind: "action",
                        icon: "play",
                        command: "espNative.build"
                    },
                    {
                        label: t("Build, Flash & Monitor"),
                        description: t("Run the complete device workflow"),
                        kind: "action",
                        icon: "debug-start",
                        command: "espNative.buildFlashMonitor"
                    }
                ]
            },
            {
                label: t("Project"),
                kind: "section",
                icon: "folder",
                children: [
                    {
                        label: workspaceName,
                        description: t("Open workspace"),
                        kind: "info",
                        icon: "folder-open"
                    },
                    {
                        label: frameworkName,
                        description: t("Framework"),
                        kind: "info",
                        icon: "code"
                    },
                    {
                        label: target,
                        description: t("Target chip"),
                        kind: "info",
                        icon: "circuit-board"
                    },
                    {
                        label: t("Create New Project"),
                        kind: "action",
                        icon: "file-plus",
                        command: "espNative.createProject"
                    },
                    {
                        label: t("Select Target"),
                        kind: "action",
                        icon: "settings",
                        command: "espNative.selectTarget"
                    }
                ]
            },
            {
                label: t("Device"),
                kind: "section",
                icon: "plug",
                children: [
                    {
                        label: port || t("No serial port selected"),
                        description: t("Serial port"),
                        kind: "info",
                        icon: "usb"
                    },
                    {
                        label: t("Select Serial Port"),
                        kind: "action",
                        icon: "plug",
                        command: "espNative.selectPort"
                    },
                    {
                        label: t("Flash Firmware"),
                        kind: "action",
                        icon: "zap",
                        command: "espNative.flash"
                    },
                    {
                        label: t("Serial Monitor"),
                        kind: "action",
                        icon: "terminal",
                        command: "espNative.monitor"
                    }
                ]
            },
            {
                label: t("Environment"),
                kind: "section",
                icon: "server",
                children: [
                    {
                        label: environmentState,
                        description: framework === "esphal"
                            ? t("Rust tools")
                            : t("Toolchain status"),
                        kind: "info",
                        icon: framework === "esphal" || ready ? "check-circle" : "warning"
                    },
                    {
                        label: framework === "esphal"
                            ? t("Check / Install Rust Tools")
                            : t("Setup ESP-IDF"),
                        kind: "action",
                        icon: "download",
                        command: framework === "esphal"
                            ? "espNative.setupRustEnvironment"
                            : "espNative.setupEnvironment"
                    },
                    {
                        label: t("Run Diagnostics"),
                        kind: "action",
                        icon: "stethoscope",
                        command: "espNative.doctor"
                    }
                ]
            },
            {
                label: t("Advanced"),
                kind: "section",
                icon: "settings-gear",
                children: [
                    {
                        label: t("Clean Build"),
                        kind: "action",
                        icon: "trash",
                        command: "espNative.clean"
                    },
                    {
                        label: t("Build Configuration"),
                        kind: "action",
                        icon: "sliders",
                        command: "espNative.configureBuild"
                    },
                    {
                        label: t("Open Settings"),
                        kind: "action",
                        icon: "settings",
                        command: "espNative.openSettings"
                    }
                ]
            }
        ];
    }

    public dispose(): void {
        this.configListener.dispose();
        this.emitter.dispose();
    }
}
