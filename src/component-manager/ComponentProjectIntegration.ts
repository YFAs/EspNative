import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";

export type ComponentVisibility = "REQUIRES" | "PRIV_REQUIRES";

export interface ComponentCmakePreview {
    readonly filePath: string;
    readonly originalContent: string;
    readonly updatedContent: string;
    readonly componentName: string;
    readonly visibility: ComponentVisibility;
    readonly alreadyPresent: boolean;
}

export class ComponentProjectIntegration {
    public async previewAdd(
        workspaceRoot: string,
        componentName: string,
        visibility: ComponentVisibility
    ): Promise<ComponentCmakePreview> {
        if (!/^[A-Za-z0-9_.+-]{1,80}$/.test(componentName)) {
            throw new Error("Invalid ESP-IDF component name.");
        }

        const root = path.resolve(workspaceRoot);
        const mainDirectory = path.join(root, "main");
        const filePath = path.join(mainDirectory, "CMakeLists.txt");

        for (const candidate of [mainDirectory, filePath]) {
            try {
                const info = await lstat(candidate);
                if (info.isSymbolicLink()) {
                    throw new Error("Refusing to modify a symbolic-link CMake path.");
                }
                if (candidate === mainDirectory && !info.isDirectory()) {
                    throw new Error("The project's main path is not a directory.");
                }
                if (candidate === filePath && !info.isFile()) {
                    throw new Error("main/CMakeLists.txt is not a regular file.");
                }
            } catch (error) {
                if (this.errorCode(error) === "ENOENT") {
                    throw new Error(
                        "Could not find main/CMakeLists.txt. Open the ESP-IDF project root."
                    );
                }
                throw error;
            }
        }

        const originalContent = await readFile(filePath, "utf8");
        const updatedContent = this.addRequirement(originalContent, componentName, visibility);

        return {
            filePath,
            originalContent,
            updatedContent,
            componentName,
            visibility,
            alreadyPresent: updatedContent === originalContent
        };
    }

    public async apply(preview: ComponentCmakePreview): Promise<void> {
        if (preview.alreadyPresent) {
            return;
        }

        const directory = path.dirname(preview.filePath);
        for (const candidate of [directory, preview.filePath]) {
            const info = await lstat(candidate);
            if (info.isSymbolicLink()) {
                throw new Error("Refusing to modify a symbolic-link CMake path.");
            }
            if (candidate === directory && !info.isDirectory()) {
                throw new Error("The application's CMake directory is no longer a directory.");
            }
            if (candidate === preview.filePath && !info.isFile()) {
                throw new Error("The application's CMake file is no longer a regular file.");
            }
        }

        const currentContent = await readFile(preview.filePath, "utf8");
        if (currentContent !== preview.originalContent) {
            throw new Error(
                "main/CMakeLists.txt changed after preview. Refresh the preview before applying."
            );
        }

        const temporary = preview.filePath + "." + randomUUID() + ".tmp";
        await writeFile(temporary, preview.updatedContent, {
            encoding: "utf8",
            flag: "wx"
        });

        try {
            await rename(temporary, preview.filePath);
        } catch (error) {
            await rm(temporary, { force: true });
            throw error;
        }
    }

    private addRequirement(
        source: string,
        componentName: string,
        visibility: ComponentVisibility
    ): string {
        const calls = [...source.matchAll(/\bidf_component_register\s*\(/gi)];
        if (calls.length !== 1) {
            throw new Error(
                "Expected exactly one idf_component_register(...) in main/CMakeLists.txt."
            );
        }

        const call = calls[0];
        const open = source.indexOf("(", call.index);
        const close = this.findMatchingParen(source, open);
        if (close < 0) {
            throw new Error("main/CMakeLists.txt has an unclosed idf_component_register call.");
        }

        const body = source.slice(open + 1, close);
        const sections = [...body.matchAll(
            /\b(SRCS|SRC_DIRS|INCLUDE_DIRS|PRIV_INCLUDE_DIRS|REQUIRES|PRIV_REQUIRES|WHOLE_ARCHIVE|EMBED_FILES|EMBED_TXTFILES|KCONFIG|KCONFIG_PROJBUILD|LDFRAGMENTS)\b/g
        )];

        for (let index = 0; index < sections.length; index += 1) {
            const section = sections[index][1];
            if (section !== "REQUIRES" && section !== "PRIV_REQUIRES") {
                continue;
            }
            const start = sections[index].index! + section.length;
            const end = index + 1 < sections.length
                ? sections[index + 1].index!
                : body.length;
            const value = body.slice(start, end).replace(/#.*$/gm, "");
            const tokens = value.match(/[A-Za-z0-9_.+-]+/g) ?? [];
            if (tokens.includes(componentName)) {
                return source;
            }
        }

        const requestedSection = sections.find(section => section[1] === visibility);
        let updatedBody: string;
        if (requestedSection) {
            const insertionPoint = requestedSection.index! + visibility.length;
            updatedBody =
                body.slice(0, insertionPoint) +
                "\n        " + componentName +
                body.slice(insertionPoint);
        } else {
            updatedBody =
                body.replace(/\s*$/, "") +
                "\n    " + visibility + "\n        " + componentName + "\n";
        }

        return source.slice(0, open + 1) + updatedBody + source.slice(close);
    }

    private findMatchingParen(source: string, open: number): number {
        let depth = 0;
        let inQuote = false;
        let escaped = false;
        let inComment = false;

        for (let index = open; index < source.length; index += 1) {
            const character = source[index];

            if (inComment) {
                if (character === "\n") {
                    inComment = false;
                }
                continue;
            }
            if (inQuote) {
                if (escaped) {
                    escaped = false;
                } else if (character === "\\") {
                    escaped = true;
                } else if (character === "\"") {
                    inQuote = false;
                }
                continue;
            }
            if (character === "#") {
                inComment = true;
                continue;
            }
            if (character === "\"") {
                inQuote = true;
                continue;
            }
            if (character === "(") {
                depth += 1;
            } else if (character === ")") {
                depth -= 1;
                if (depth === 0) {
                    return index;
                }
            }
        }
        return -1;
    }

    private errorCode(error: unknown): string | undefined {
        return typeof error === "object" && error !== null && "code" in error
            ? String((error as NodeJS.ErrnoException).code)
            : undefined;
    }
}
