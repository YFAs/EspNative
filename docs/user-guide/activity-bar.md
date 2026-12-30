# ESP Native Activity Bar

ESP Native contributes a native view container to the VS Code Activity Bar. The view is implemented with the VS Code TreeView API, not a custom HTML Webview.

## Open the view

Select the ESP Native icon in the Activity Bar. The view container ID is `espNative` and its tree view ID is `espNative.sidebar`.

The sidebar is intended to expose the extension's current environment and device context and to provide a central place to access the workflow. The exact tree labels and node grouping can evolve with the implementation; the registered Command Palette commands remain the authoritative command list.

## Refresh

Use the refresh action in the view title or run **ESP Native: Refresh View**. Refresh requests the TreeView provider to rebuild its presentation from the current environment and serial state. It does not reinstall tools, rerun Doctor, or rebuild firmware.

## Open extension settings

Run **ESP Native: Open Settings** to open VS Code Settings filtered to the ESP Native extension. This is the preferred place to update paths, target defaults, serial settings, and build behavior.

## Activity Bar versus Command Palette

The Activity Bar is the visual entry point. The Command Palette is the reliable way to discover and execute all registered commands by name. Press `Ctrl+Shift+P`, type `ESP Native:`, and choose the operation.

## Status information

The extension contains a status manager for environment readiness, selected target, selected serial port, and the current activity. The exact status-bar presentation is an implementation detail and may change. A status indicator should be treated as a summary, not a substitute for the full Output log.

## Troubleshooting the view

If the view is missing:

1. Confirm that the extension is enabled.
2. Run **Developer: Reload Window** from the Command Palette.
3. Search the Command Palette for `ESP Native: Refresh View`.
4. Open the **ESP Native** Output channel and check activation errors.

Refreshing the view cannot repair a failed environment setup or a missing extension activation.
