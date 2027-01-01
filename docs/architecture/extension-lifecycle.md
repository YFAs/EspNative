# Extension lifecycle and VS Code integration

This page explains the extension activation and disposal flow.

## Activation

The extension entry point is `src/extension.ts`. The package metadata points VS Code to the compiled entry file `./out/extension.js` and activates the extension after startup finishes.

During activation, the extension creates:

- An Output channel named `ESP Native`.
- A `ProcessRunner`.
- An `EnvironmentManager` that uses the process runner.
- A `SerialManager`.
- A `StatusBarManager`.
- A `CommandManager` wired to the services.
- An `EspNativeViewProvider` and TreeView with ID `espNative.sidebar`.

It also registers the Open Settings command and Refresh View command, places disposables in `ExtensionContext.subscriptions`, initializes the target and serial status from workspace settings, sets the environment status to not-ready at activation, and writes an activation message.

## Deactivation and disposal

VS Code disposables registered with the extension context are disposed when the extension host deactivates or reloads. Managers that own child processes, terminals, event emitters, or VS Code registrations must release those resources through their `dispose` implementations.

The extension's `deactivate` function does not perform a separate lengthy teardown in the recorded implementation; registered disposables are the primary cleanup mechanism.

## UI architecture

The main view is created with `vscode.window.createTreeView`. A TreeView is a native VS Code view and should be updated through its data provider and refresh event. The current architecture does not depend on a Webview for the main sidebar.

## Developer maintenance guidance

When adding a new command:

1. Define its public command ID and title in `package.json`.
2. Register the ID in the appropriate command-registration code.
3. Keep command logic in the command manager or a dedicated service.
4. Add the command to the user guide and troubleshooting coverage.
5. Ensure errors reach the Output channel and user notification consistently.
6. Add disposable cleanup for any event handlers, terminal, or child process introduced.
