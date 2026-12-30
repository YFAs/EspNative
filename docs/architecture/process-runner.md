# ProcessRunner

`ProcessRunner` is the shared wrapper for short-lived external commands. It is designed to make process invocation explicit and to centralize output, cancellation, and exit-code handling.

## Invocation model

The runner receives a structured options object containing:

- `command`: executable path.
- `args`: argument array.
- `cwd`: working directory.
- `env`: child-process environment.
- Optional cancellation token.
- Optional captured-output character limit.
- Optional output callback.

It calls Node's `spawn` with the executable and separate arguments, `shell: false`, hidden Windows console behavior, and piped stdout/stderr. Standard input is ignored for the short-lived process runner.

## Why arguments are separate

Passing the executable and arguments separately avoids constructing a single command string that a shell must parse. It reduces command-injection risk from spaces and shell metacharacters in paths or values.

This design does not validate every executable or argument automatically. Callers must still validate user-controlled values, select trusted executable paths, and use safe working directories.

## Output handling

The runner listens to stdout and stderr, converts them to UTF-8 strings, appends data to the captured result, and optionally forwards each chunk to the caller's output callback.

The captured buffers are limited by `maxOutputCharacters`; older text is discarded when the limit is exceeded so long-running output does not grow without bound in memory. Streaming output can still be written to the VS Code Output channel as it arrives.

## Cancellation

If the cancellation token is already cancelled, the runner rejects before launching the child. If cancellation is requested after launch, it attempts to terminate the process. On Windows, the recorded implementation uses `taskkill.exe` with the process ID, tree termination, and force flags; other platforms use a termination signal.

Cancellation is cooperative at the VS Code level but process termination is necessarily platform-dependent. A child process may have spawned grandchildren or may need cleanup; verify behavior for any new tool integration.

## Result and failure semantics

A completed child returns its exit code and captured stdout/stderr. A launch error rejects the promise. A cancelled process rejects with a cancellation error. Callers must treat nonzero exit codes as failure and preserve useful stderr/stdout context.

## Security boundaries

ProcessRunner is not an OS sandbox. It does not run children inside a restricted token, container, job-object resource limit, or isolated filesystem. Child processes run under the current user account. See [Process isolation](../security/process-isolation.md).
