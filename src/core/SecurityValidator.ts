import * as path from "node:path";

export class SecurityValidator {
    private static readonly targets = new Set(["esp32s3", "esp32c3"]);
    private static readonly portPattern =
        /^(COM\d{1,3}|\/dev\/(tty|cu)\.[A-Za-z0-9._-]+)$/;

    public static validateTarget(value: string): string {
        if (!this.targets.has(value)) {
            throw new Error(`Unsupported ESP target: ${value}`);
        }
        return value;
    }

    public static isValidSerialPort(value: string): boolean {
        return typeof value === "string" &&
            value.length <= 128 &&
            this.portPattern.test(value);
    }

    public static validateSerialPort(value: string): string {
        if (!this.isValidSerialPort(value)) {
            throw new Error("Invalid serial port name.");
        }
        return value;
    }

    public static resolveInside(root: string, candidate: string): string {
        const absoluteRoot = path.resolve(root);
        const absoluteCandidate = path.resolve(absoluteRoot, candidate);
        const relative = path.relative(absoluteRoot, absoluteCandidate);
        if (relative === ".." ||
            relative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relative)) {
            throw new Error("The requested path escapes the workspace directory.");
        }
        return absoluteCandidate;
    }

    public static validateOfficialHttpsUrl(value: string): URL {
        const url = new URL(value);
        if (url.protocol !== "https:") {
            throw new Error("Only HTTPS URLs are allowed.");
        }

        const github = url.hostname === "github.com" &&
            (url.pathname === "/espressif/esp-idf" ||
             url.pathname.startsWith("/espressif/esp-idf/"));
        const pypi = url.hostname === "dl.espressif.com" &&
            (url.pathname === "/pypi" || url.pathname.startsWith("/pypi/"));
        const idfDownloads = url.hostname === "dl.espressif.com" &&
            (url.pathname === "/dl/esp-idf" ||
             url.pathname.startsWith("/dl/esp-idf/"));

        if (!github && !pypi && !idfDownloads) {
            throw new Error("URL is not an approved Espressif download endpoint.");
        }
        return url;
    }
}