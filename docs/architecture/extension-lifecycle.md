# Extension lifecycle and VS Code integration

This page describes activation, view registration, and resource disposal.

## Activation

The extension entry point is src/extension.ts. The package metadata points VS Code to out/extension.js and requests activation after startup finishes.

Activation creates the ESP Native Output channel and shared ProcessRunner, EnvironmentManager, SerialManager, and StatusBarManager services. It then constructs project creation, command, Marketplace, and view managers.

Three native TreeViews are registered inside the ESP Native Activity Bar container:
- espNative.sidebar — main workflow/status view;
- espNative.workspace — workspace file explorer;
- espNative.components — Marketplace and installed packages.

The extension registers commands for settings and view refresh and stores disposables in ExtensionContext.subscriptions.

## Project-aware behavior

ProjectCreationManager implements the project wizard and invokes the appropriate generator/creator. It writes .esp-native/project.json plus workspace settings.

CommandManager routes operational commands using project metadata. RustProjectManager is created as part of the command layer and owns the ESP-HAL build, flash, monitor, clean, and Doctor behavior.

## Localization

The extension has package localization files for contributed command/view/settings labels and an internal helper for selected TreeView and runtime messages. The espNative.language setting supports en, tr, and system for the internal helper.

When adding user-visible strings, use the existing localization path and keep English/Turkish resources aligned where they apply.

## Disposal

VS Code disposables registered with the extension context are released when the extension host deactivates or reloads. Managers that own terminals, child processes, event emitters, file watchers, and event subscriptions must release them in dispose.

The Workspace provider owns a filesystem watcher and workspace-folder listener. Component and status providers own their configuration listeners and TreeView event emitters. RustProjectManager owns the ESP-HAL monitor terminal and its close listener.

## Developer maintenance checklist

When adding a project or backend feature:
1. Update package command contributions if a new command is needed.
2. Register the command in the appropriate manager.
3. Add framework metadata and validation when required.
4. Keep the backend independent from the other framework.
5. Add or update UI strings and translations.
6. Document user behavior and error paths.
7. Dispose all new watchers, listeners, terminals, and processes.
8. Add tests for routing and failure behavior where feasible.
