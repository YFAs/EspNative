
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
        const collapsibleState =
            element.kind === "section"
                ? vscode.TreeItemCollapsibleState.Expanded
                : vscode.TreeItemCollapsibleState.None;

        const item = new vscode.TreeItem(
            element.label,
            collapsibleState
        );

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

    public getChildren(
        element?: EspNativeNode
    ): EspNativeNode[] {
        if (element) {
            return [...(element.children ?? [])];
        }

        const config = vscode.workspace.getConfiguration("espNative");
        const workspace = vscode.workspace.workspaceFolders?.[0];
        const state = this.environment.getState();

        const target = config.get<string>("target", "esp32s3");
        const framework = config.get<string>("framework", "espidf");
        const port =
            this.serial.getSelectedPort() ||
            config.get<string>("port", "");

        const ready = state?.ready === true;
        const environmentItems: EspNativeNode[] = framework === "esphal"
            ? [
                {
                    label: "ESP-HAL Rust Toolchain",
                    kind: "info",
                    icon: "package"
                },
                {
                    label: "Setup Rust Environment",
                    kind: "action",
                    icon: "download",
                    command: "espNative.setupRustEnvironment"
                },
                {
                    label: "Run Rust Diagnostics",
                    kind: "action",
                    icon: "stethoscope",
                    command: "espNative.doctor"
                }
            ]
            : [
                {
                    label: ready ? "ESP-IDF Ready" : "ESP-IDF Not Ready",
                    kind: "info",
                    icon: ready ? "check-circle" : "warning"
                },
                {
                    label: "Setup ESP-IDF Environment",
                    kind: "action",
                    icon: "download",
                    command: "espNative.setupEnvironment"
                },
                {
                    label: "Run ESP-IDF Diagnostics",
                    kind: "action",
                    icon: "stethoscope",
                    command: "espNative.doctor"
                }
            ];

        return [
            {
                label: "PROJECT",
                kind: "section",
                icon: "folder",
                children: [
                    {
                        label: workspace
                            ? path.basename(workspace.uri.fsPath)
                            : "No project open",
                        kind: "info",
                        icon: "folder-open"
                    },
                    {
                        label: `Framework: ${framework === "esphal" ? "ESP-HAL (Rust)" : "ESP-IDF (C/C++)"}`,
                        kind: "info",
                        icon: "code"
                    },
                    {
                        label: `Target: ${target}`,
                        kind: "info",
                        icon: "chip"
                    },
                    {
                        label: "Create New Project",
                        kind: "action",
                        icon: "file-plus",
                        command: "espNative.createProject"
                    },
                    {
                        label: "Select Target",
                        kind: "action",
                        icon: "settings",
                        command: "espNative.selectTarget"
                    }
                ]
            },
            {
                label: "BUILD",
                kind: "section",
                icon: "tools",
                children: [
                    {
                        label: "Build",
                        kind: "action",
                        icon: "play",
                        command: "espNative.build"
                    },
                    {
                        label: "Clean Build",
                        kind: "action",
                        icon: "trash",
                        command: "espNative.clean"
                    },
                    {
                        label: "Build, Flash & Monitor",
                        kind: "action",
                        icon: "rocket",
                        command: "espNative.buildFlashMonitor"
                    },
                    {
                        label: "Build Settings",
                        kind: "action",
                        icon: "settings-gear",
                        command: "espNative.openSettings"
                    }
                ]
            },
            {
                label: "DEVICE",
                kind: "section",
                icon: "circuit-board",
                children: [
                    {
                        label: port || "No serial port selected",
                        kind: "info",
                        icon: "plug"
                    },
                    {
                        label: "Select Serial Port",
                        kind: "action",
                        icon: "usb",
                        command: "espNative.selectPort"
                    },
                    {
                        label: "Flash",
                        kind: "action",
                        icon: "zap",
                        command: "espNative.flash"
                    },
                    {
                        label: "Serial Monitor",
                        kind: "action",
                        icon: "terminal",
                        command: "espNative.monitor"
                    }
                ]
            },
            {
                label: "ENVIRONMENT",
                kind: "section",
                icon: "server",
                children: environmentItems
            }
        ];
    }

    public dispose(): void {
        this.configListener.dispose();
        this.emitter.dispose();
    }
}
