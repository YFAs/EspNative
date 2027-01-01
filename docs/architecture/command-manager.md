# CommandManager

`CommandManager` is the central user-workflow coordinator. It translates VS Code commands into calls to the environment, build, process, and serial services.

## Responsibilities

- Register public ESP Native commands.
- Read the `espNative` VS Code configuration namespace.
- Require an open workspace root.
- Resolve the build directory.
- Run environment setup with cancellable VS Code progress.
- Select and validate a chip target.
- Select and persist a serial port.
- Require an initialized environment before ESP-IDF operations.
- Invoke build, flash, monitor, combined workflow, clean, and Doctor actions.
- Update status state and report errors to the user.

## Workspace selection

The recorded `workspaceRoot()` uses the first item in `vscode.workspace.workspaceFolders`. If no workspace is open, the operation throws an instruction to open an ESP-IDF project folder.

For predictable results, open one firmware project as the primary workspace folder rather than relying on multi-root behavior.

## Environment readiness gate

Before an operation that requires ESP-IDF, the manager checks that the environment is ready and that the IDF, path, and exported variables state objects exist. If not, it asks the user to run Setup Environment first.

This avoids launching an ESP-IDF command with incomplete paths or variables.

## IDF invocation

The IDF execution method resolves the virtual-environment Python executable and `<idfPath>\tools\idf.py`, adds the configured build directory and `IDF_TARGET`, sets the project root as the working directory, and invokes the process runner with the prepared environment.

The operation label is used for status reporting and error context. The output channel receives the command information and streamed process output.

## Error handling

Registered command callbacks catch exceptions, write `[ERROR] <message>` to the output channel, and show the error through VS Code. Keep expected validation failures clear and actionable; do not swallow the original process error.

## Extension rules for future commands

- Do not create a second independent configuration namespace.
- Reuse the ready-environment check.
- Validate any target, port, URL, or filesystem input before invocation.
- Prefer an explicit argument array over a shell string.
- Use VS Code progress for long operations and cancellation where supported.
- Add the new command to `package.json`, command documentation, and troubleshooting pages.
