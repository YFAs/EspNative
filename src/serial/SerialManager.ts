import * as vscode from "vscode";
import { WindowsSerialDiscovery } from "./WindowsSerialDiscovery";
import { MonitorTerminal } from "./MonitorTerminal";
import type { SerialPortInfo, SerialMonitorOptions } from "./SerialTypes";

export class SerialManager implements vscode.Disposable {
    private readonly discovery = new WindowsSerialDiscovery();
    private selected?: SerialPortInfo;
    private monitor?: MonitorTerminal;
    private terminal?: vscode.Terminal;
    private closeSubscription?: vscode.Disposable;
    private starting = false;

    public getSelectedPort(): string | undefined {
        return this.selected?.port;
    }

    public isMonitoring(): boolean {
        return !!this.monitor;
    }

    public async selectPort(token?: vscode.CancellationToken): Promise<string | undefined> {
        const ports = await this.discovery.discover(token);
        if (!ports.length) {
            void vscode.window.showWarningMessage(
                vscode.l10n.t("No serial ports were detected. Check the USB cable and device driver.")
            );
            return undefined;
        }
        const selected = await vscode.window.showQuickPick(
            ports.map(port => ({
                label: port.port,
                description: port.description,
                detail: [port.manufacturer, port.hardwareId].filter(Boolean).join(" | "),
                port
            })),
            {
                title: vscode.l10n.t("ESP Native: Select Serial Port"),
                placeHolder: vscode.l10n.t("Select an ESP32 serial port"),
                matchOnDescription: true,
                matchOnDetail: true
            }
        );
        if (!selected) return undefined;
        if (this.monitor && selected.port.port !== this.selected?.port) {
            throw new Error(vscode.l10n.t("Stop the active monitor before changing the serial port."));
        }
        this.selected = selected.port;
        return selected.port.port;
    }

    public async startMonitor(
        options: Omit<SerialMonitorOptions, "port">,
        token?: vscode.CancellationToken
    ): Promise<void> {
        if (this.starting || this.monitor) {
            throw new Error(vscode.l10n.t("A monitor session is already active or starting."));
        }
        if (!this.selected) {
            throw new Error(vscode.l10n.t("Select a serial port first."));
        }
        this.starting = true;
        try {
            const monitor = new MonitorTerminal({
                ...options,
                port: this.selected.port
            }, token);
            const terminal = vscode.window.createTerminal({
                name: vscode.l10n.t("ESP Native: {0}", this.selected.port),
                pty: monitor,
                isTransient: true
            });
            this.monitor = monitor;
            this.terminal = terminal;
            this.closeSubscription = vscode.window.onDidCloseTerminal(closed => {
                if (closed !== terminal) return;
                void monitor.stop().finally(() => {
                    if (this.monitor === monitor) this.monitor = undefined;
                    if (this.terminal === terminal) this.terminal = undefined;
                    this.closeSubscription?.dispose();
                    this.closeSubscription = undefined;
                });
            });
            terminal.show(true);
        } finally {
            this.starting = false;
        }
    }

    public async stopMonitor(): Promise<void> {
        const monitor = this.monitor;
        const terminal = this.terminal;
        if (!monitor) return;
        await monitor.stop();
        terminal?.dispose();
        this.monitor = undefined;
        this.terminal = undefined;
        this.closeSubscription?.dispose();
        this.closeSubscription = undefined;
    }

    public async prepareForFlash(): Promise<void> {
        if (!this.monitor) return;
        const answer = await vscode.window.showWarningMessage(
            vscode.l10n.t("The monitor is using the serial port. Stop it before flashing?"),
            { modal: true },
            vscode.l10n.t("Stop Monitor")
        );
        if (answer !== vscode.l10n.t("Stop Monitor")) {
            throw new Error(vscode.l10n.t("Flash cancelled; monitor remains active."));
        }
        await this.stopMonitor();
    }

    public dispose(): void {
        void this.stopMonitor();
        this.closeSubscription?.dispose();
    }
}