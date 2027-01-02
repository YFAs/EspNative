import type { BuildFailureDiagnostic } from "./BuildTypes";

interface FailureRule {
    readonly category: BuildFailureDiagnostic["category"];
    readonly title: string;
    readonly summary: string;
    readonly patterns: readonly RegExp[];
    readonly suggestions: readonly string[];
}

const RULES: readonly FailureRule[] = [
    {
        category: "memory",
        title: "Possible memory pressure",
        summary: "The build output contains signs of an allocation failure or a compiler/linker process being terminated.",
        patterns: [
            /out of memory|not enough memory|cannot allocate memory|memory allocation failed/i,
            /cc1(?:plus)?\.exe?:? .*killed|fatal error C1060|LNK1102/i,
            /killed signal terminated program|terminated.*out of memory/i
        ],
        suggestions: [
            "Retry with Automatic build mode or reduce the Manual job count.",
            "Close memory-intensive applications and check Windows available memory.",
            "Compare the minimum free-memory value in Build Insights before increasing parallelism."
        ]
    },
    {
        category: "missing-dependency",
        title: "Possible missing component or file",
        summary: "The build system could not resolve a required component, package, header, or source file.",
        patterns: [
            /component .* not found|could not find component|unknown component/i,
            /No such file or directory|file not found|cannot open include file/i,
            /failed to find.*package|package .* not found/i
        ],
        suggestions: [
            "Check the first missing component or file reported by the compiler.",
            "Verify idf_component.yml and the project's REQUIRES / PRIV_REQUIRES entries.",
            "Refresh or install the required component, then configure the project again."
        ]
    },
    {
        category: "configuration",
        title: "Build configuration problem",
        summary: "CMake, ESP-IDF configuration, or target selection appears to have failed.",
        patterns: [
            /CMake Error|CMake configuration failed|failed to configure/i,
            /idf_component_register.*(unknown|invalid)|project.*not configured/i,
            /IDF_TARGET.*(unsupported|invalid|not supported)/i
        ],
        suggestions: [
            "Review the first CMake or ESP-IDF configuration error, not only the final Ninja error.",
            "Confirm the selected target matches the project and generated build directory.",
            "Reconfigure the project after correcting sdkconfig or CMakeLists.txt."
        ]
    },
    {
        category: "linker",
        title: "Linker error",
        summary: "Compilation appears to have reached the link stage, where symbols or definitions could not be resolved.",
        patterns: [
            /undefined reference|undefined symbol|unresolved external symbol/i,
            /multiple definition of|duplicate symbol|already defined/i,
            /collect2: error|ld returned\s+\d+/i
        ],
        suggestions: [
            "Inspect the first unresolved or multiply-defined symbol in the linker output.",
            "Check component dependencies, source registration, and library link order.",
            "Verify that all objects and libraries were built for the same target and configuration."
        ]
    },
    {
        category: "network",
        title: "Network or package-fetch failure",
        summary: "A dependency or build step appears to have failed while accessing a remote resource.",
        patterns: [
            /failed to download|download.*failed|connection reset|network is unreachable/i,
            /could not resolve host|timed out|TLS handshake|connection refused/i,
            /crates\.io|registry.*unavailable|failed to fetch/i
        ],
        suggestions: [
            "Check connectivity, DNS, proxy settings, and certificate configuration.",
            "Retry after the package host is reachable.",
            "For repeatable builds, preserve the dependency lockfile and avoid changing versions during diagnosis."
        ]
    },
    {
        category: "toolchain",
        title: "Toolchain or executable problem",
        summary: "A required compiler, Python, CMake, Ninja, Cargo, or other executable may be missing or unavailable.",
        patterns: [
            /is not recognized as an internal or external command|command not found/i,
            /spawn .*ENOENT|executable.*not found|cannot find the path specified/i,
            /python(?:\.exe)?.*(not found|does not exist)|ninja(?:\.exe)?.*(not found|does not exist)/i
        ],
        suggestions: [
            "Run ESP Native Doctor and verify the selected SDK and tool directories.",
            "Confirm the selected tool version is installed and appears before conflicting system PATH entries.",
            "Restart VS Code after changing the environment or toolchain installation."
        ]
    },
    {
        category: "compiler",
        title: "Compiler error",
        summary: "The compiler reported a source-level error. The earliest diagnostic is usually more useful than the final build-system failure.",
        patterns: [
            /fatal error:|\berror:|compilation terminated|error C\d{4}/i,
            /rustc.*error|error\[E\d{4}\]/i
        ],
        suggestions: [
            "Start with the first compiler error; later errors may be consequences of it.",
            "Check the source location, include paths, compiler flags, and selected ESP-IDF version.",
            "After fixing the source error, rebuild without cleaning unless the generated configuration is known to be stale."
        ]
    }
];

function matchingLines(output: string, patterns: readonly RegExp[]): string[] {
    const matches: string[] = [];
    for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (patterns.some(pattern => pattern.test(trimmed))) {
            const safeLine = trimmed.length > 240 ? trimmed.slice(0, 237) + "..." : trimmed;
            if (!matches.includes(safeLine)) matches.push(safeLine);
            if (matches.length >= 3) break;
        }
    }
    return matches;
}

export function analyzeBuildFailure(output: string): BuildFailureDiagnostic {
    const text = output.slice(-500_000);
    for (const rule of RULES) {
        const evidence = matchingLines(text, rule.patterns);
        if (evidence.length > 0) {
            return {
                category: rule.category,
                title: rule.title,
                summary: rule.summary,
                suggestions: [...rule.suggestions],
                evidence
            };
        }
    }

    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    return {
        category: "unknown",
        title: "Unclassified build failure",
        summary: "ESP Native could not confidently classify this failure from the captured output.",
        suggestions: [
            "Inspect the first error in the ESP Native Output channel.",
            "Run ESP Native Doctor to validate the selected environment.",
            "Compare the failing command and target with the last successful build."
        ],
        evidence: lines.slice(-3).map(line => line.length > 240 ? line.slice(0, 237) + "..." : line)
    };
}

export function countBuildMessages(output: string): { warnings: number; errors: number } {
    const count = (pattern: RegExp): number => (output.match(pattern) ?? []).length;
    return {
        warnings: count(/\bwarning(?:\[[^\]]+\])?:/gi) + count(/\bCMake Warning\b/gi),
        errors: count(/\berror(?:\[[^\]]+\])?:/gi) + count(/\bCMake Error\b/gi)
    };
}
