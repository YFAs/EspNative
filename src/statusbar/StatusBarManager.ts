import * as vscode from "vscode";

export class StatusBarManager implements vscode.Disposable {
    private readonly target: vscode.StatusBarItem;
    private readonly port: vscode.StatusBarItem;
    private readonly environment: vscode.StatusBarItem;
    private readonly activity: vscode.StatusBarItem;

    public constructor() {
        this.target = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
        this.port = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
        this.environment = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 98);
        this.activity = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 97);

        this.target.command = "espNative.selectTarget";
        this.port.command = "espNative.selectPort";
        this.target.tooltip = vscode.l10n.t("Select ESP target");
        this.port.tooltip = vscode.l10n.t("Select serial port");
        this.target.show();
        this.port.show();
        this.environment.show();
        this.activity.show();
        this.setTarget("esp32s3");
        this.setPort(undefined);
        this.setEnvironment(false);
        this.setActivity("Idle");
    }

    public setTarget(target: string): void {
        this.target.text = `$(circuit-board) ${target}`;
    }

    public setPort(port?: string): void {
        this.port.text = `$(plug) ${port ?? vscode.l10n.t("No Port")}`;
    }

    public setEnvironment(
        ready: boolean,
        framework: "espidf" | "esphal" = "espidf"
    ): void {
        if (framework === "esphal") {
            this.environment.text = ready
                ? `$(check) ${vscode.l10n.t("Rust Ready")}`
                : `$(warning) ${vscode.l10n.t("Rust Not Ready")}`;
            return;
        }

        this.environment.text = ready
            ? `$(check) ${vscode.l10n.t("IDF Ready")}`
            : `$(warning) ${vscode.l10n.t("IDF Not Ready")}`;
    }

    public setActivity(activity: string): void {
        if (activity === "Idle") {
            this.activity.hide();
            return;
        }

        this.activity.text = `$(sync~spin) ${vscode.l10n.t(activity)}`;
        this.activity.show();
    }

    public dispose(): void {
        this.target.dispose();
        this.port.dispose();
        this.environment.dispose();
        this.activity.dispose();
    }
}