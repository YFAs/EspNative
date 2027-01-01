# ESP Native Activity Bar

ESP Native contributes a native VS Code Activity Bar container with three TreeViews: the main ESP Native workflow, Workspace, and Components. The views use the VS Code TreeView API rather than a custom HTML Webview.

## Main ESP Native view

The main view groups common actions and context into sections:

- **Quick Actions:** Build and Build, Flash & Monitor.
- **Project:** workspace name, framework, target, project creation, and target selection.
- **Device:** selected serial port, port selection, flash, and monitor.
- **Environment:** the relevant setup action for the current framework and diagnostics.
- **Advanced:** clean, build configuration, and settings.

The framework setting determines which environment action is shown: ESP-IDF setup for ESP-IDF projects, or Rust tool checks for ESP-HAL projects.

## Workspace view

The Workspace view displays the current folder tree. Folders expand; selecting a file opens it in the VS Code editor. A small set of heavy or internal directories is hidden from this view. See [Workspace file explorer](workspace-view.md).

## Components view

The Components view provides Marketplace browsing and an installed-components list. It is intended for ESP-IDF components and reads installed package data from the current workspace lock file. See [Component Marketplace](component-marketplace.md).

## Refresh actions

- **ESP Native: Refresh View** refreshes the main workflow tree.
- **ESP Native: Refresh Workspace Files** refreshes the Workspace file tree.
- **ESP Native: Refresh Components** refreshes the Components tree.

Refreshing a view only updates the displayed tree. It does not reinstall tools, rerun diagnostics, compile firmware, or repair project files.

## Open settings and commands

Run **ESP Native: Open Settings** to open the extension's contributed settings. Use the Command Palette to find every registered action by typing ESP Native.

The English command titles are defined in package.nls.json, and Turkish command titles are supplied by package.nls.tr.json. The ESP Native language setting controls extension-owned UI text that uses the internal localization helper; VS Code's package localization controls contributed titles.

## Troubleshooting the views

If a view is missing:
1. Confirm that ESP Native is enabled.
2. Run **Developer: Reload Window**.
3. Search the Command Palette for the relevant refresh command.
4. Inspect the ESP Native Output channel and Extension Host log for activation errors.

A successful view refresh does not indicate that the selected toolchain or connected board is healthy.
