# Workspace file explorer

ESP Native contributes a native **Workspace** view alongside its main workflow view and Components view.

## Purpose

The Workspace view displays the folder tree for the currently opened VS Code workspace. It is a lightweight file-navigation view, not a replacement for the built-in VS Code Explorer and not a project editor.

## Navigation

- Workspace folders are shown at the top level.
- Folders can be expanded to browse their entries.
- Folders are sorted before files.
- Entries are sorted alphabetically without case sensitivity.
- Selecting a file opens it with VS Code's normal file editor.
- Creating, deleting, renaming, and editing files are not performed by this view.

The view refreshes when it receives file create, change, delete, or workspace-folder events. Use **ESP Native: Refresh Workspace Files** from the view title when a manual refresh is needed.

## Hidden directories

For readability, the current tree provider omits these directory names from its visible tree:

- .git
- node_modules
- .venv
- .idea

Other directories, including build output folders, may still appear. Hiding a folder from this view does not delete it or exclude it from the firmware build.

## Troubleshooting

If the view is empty:
1. Open the actual project directory as a VS Code workspace.
2. Confirm that the directory appears in the built-in Explorer.
3. Run **ESP Native: Refresh Workspace Files**.
4. Check the ESP Native extension host log for activation errors.

File-system watcher events can be limited by workspace trust, filesystem, or VS Code watcher constraints. Refreshing the view only rebuilds the tree presentation; it does not repair files or run build tasks.
