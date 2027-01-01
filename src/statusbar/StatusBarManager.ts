import * as vscode from "vscode";
import { t } from "../i18n";

export class StatusBarManager implements vscode.Disposable {
    private readonly target: vscode.StatusBarItem;
    private readonly port: vscode.StatusBarItem;
    private readonly environment: vscode.StatusBarItem;
    private readonly activity: vscode.StatusBarItem;
    private readonly configListener: vscode.Disposable;

    private targetValue = "esp32s3";
    private portValue?: string;
    private ready = false;
    private framework: "espidf" | "esphal" = "espidf";
    private activityValue = "Idle";

    public constructor() {
        this.target = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
        this.port = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
        this.environment = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 98);
        this.activity = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 97);

        this.target.command = "espNative.selectTarget";
        this.port.command = "espNative.selectPort";
        this.configListener = vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration("espNative.language")) this.refreshLabels();
        });

        this.target.show();
        this.port.show();
        this.environment.show();
        this.refreshLabels();
        this.setActivity("Idle");
    }

    private refreshLabels(): void {
        this.target.tooltip = t("Select ESP target");
        this.port.tooltip = t("Select serial port");
        this.target.text = `$(circuit-board) ${this.targetValue}`;
        this.port.text = `$(plug) ${this.portValue ?? t("No Port")}`;

        if (this.framework === "esphal") {
            this.environment.text = this.ready
                ? `$(check) ${t("Rust Ready")}`
                : `$(warning) ${t("Rust Not Ready")}`;
        } else {
            this.environment.text = this.ready
                ? `$(check) ${t("IDF Ready")}`
                : `$(warning) ${t("IDF Not Ready")}`;
        }

        if (this.activityValue === "Idle") {
            this.activity.hide();
        } else {
            this.activity.text = `$(sync~spin) ${t(this.activityValue)}`;
            this.activity.show();
        }
    }

    public setTarget(target: string): void {
        this.targetValue = target;
        this.refreshLabels();
    }

    public setPort(port?: string): void {
        this.portValue = port;
        this.refreshLabels();
    }

    public setEnvironment(
        ready: boolean,
        framework: "espidf" | "esphal" = "espidf"
    ): void {
        this.ready = ready;
        this.framework = framework;
        this.refreshLabels();
    }

    public setActivity(activity: string): void {
        this.activityValue = activity;
        this.refreshLabels();
    }

    public dispose(): void {
        this.configListener.dispose();
        this.target.dispose();
        this.port.dispose();
        this.environment.dispose();
        this.activity.dispose();
    }
}
