import * as path from "node:path";
import { access } from "node:fs/promises";
import { spawn } from "node:child_process";
import * as vscode from "vscode";
import { SecurityValidator } from "../core/SecurityValidator";
import type { SerialPortInfo } from "./SerialTypes";

export class WindowsSerialDiscovery {
    private async powershellPath(): Promise<string> {
        if (process.platform !== "win32") {
            throw new Error("This serial discovery implementation currently supports Windows only.");
        }
        const root = process.env.SystemRoot ?? "C:\\Windows";
        const executable = path.join(root, "System32", "WindowsPowerShell",
            "v1.0", "powershell.exe");
        await access(executable);
        return executable;
    }

    public async discover(token?: vscode.CancellationToken): Promise<SerialPortInfo[]> {
        const executable = await this.powershellPath();
        const script = String.raw`$ErrorActionPreference='Stop'
$items = @(Get-CimInstance Win32_PnPEntity |
 Where-Object { $_.Name -match '\(COM[0-9]{1,3}\)$' } |
 ForEach-Object {
  $m=[regex]::Match($_.Name,'\((COM[0-9]{1,3})\)$')
  if($m.Success) {
   [PSCustomObject]@{
    port=$m.Groups[1].Value
    description=[string]$_.Name
    manufacturer=[string]$_.Manufacturer
    hardwareId=[string]$_.PNPDeviceID
   }
  }
 })
ConvertTo-Json -InputObject $items -Depth 3 -Compress`;
        const encoded = Buffer.from(script, "utf16le").toString("base64");

        return new Promise((resolve, reject) => {
            if (token?.isCancellationRequested) {
                reject(new Error("Serial discovery cancelled."));
                return;
            }
            const child = spawn(executable, [
                "-NoLogo", "-NoProfile", "-NonInteractive",
                "-EncodedCommand", encoded
            ], {
                shell: false,
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"]
            });
            let stdout = "";
            let stderr = "";
            let cancelled = false;
            const subscription = token?.onCancellationRequested(() => {
                cancelled = true;
                child.kill();
            });
            child.stdout.setEncoding("utf8");
            child.stderr.setEncoding("utf8");
            child.stdout.on("data", (chunk: string) => {
                stdout += chunk;
                if (stdout.length > 128_000) child.kill();
            });
            child.stderr.on("data", (chunk: string) => {
                stderr += chunk;
                if (stderr.length > 32_000) child.kill();
            });
            child.once("error", error => {
                subscription?.dispose();
                reject(error);
            });
            child.once("close", code => {
                subscription?.dispose();
                if (cancelled) {
                    reject(new Error("Serial discovery cancelled."));
                    return;
                }
                if (code !== 0) {
                    reject(new Error(`Windows serial discovery failed: ${stderr}`));
                    return;
                }
                try {
                    const parsed: unknown = JSON.parse(stdout.trim() || "[]");
                    const entries = Array.isArray(parsed) ? parsed : [parsed];
                    const ports: SerialPortInfo[] = [];
                    for (const entry of entries) {
                        if (!entry || typeof entry !== "object") continue;
                        const item = entry as Record<string, unknown>;
                        if (typeof item.port !== "string" ||
                            !SecurityValidator.isValidSerialPort(item.port)) continue;
                        ports.push({
                            port: item.port,
                            description: typeof item.description === "string"
                                ? item.description : item.port,
                            manufacturer: typeof item.manufacturer === "string"
                                ? item.manufacturer : undefined,
                            hardwareId: typeof item.hardwareId === "string"
                                ? item.hardwareId : undefined
                        });
                    }
                    const unique = [...new Map(
                        ports.map(port => [port.port.toUpperCase(), port])
                    ).values()];
                    unique.sort((a, b) => a.port.localeCompare(
                        b.port, undefined, { numeric: true }
                    ));
                    resolve(unique);
                } catch {
                    reject(new Error("Serial discovery returned invalid JSON."));
                }
            });
        });
    }
}