# ProcessRunner

ProcessRunner is the shared wrapper for short-lived external commands used by the ESP-IDF and ESP-HAL backends. It centralizes process launch, stdout/stderr handling, cancellation, and exit-code reporting.

## Invocation model

The runner receives a structured options object containing:
- command: executable path;
- args: argument array;
- cwd: working directory;
- env: child-process environment;
- optional cancellation token;
- optional captured-output character limit;
- optional output callback.

It calls Node's spawn API with separate command and arguments, shell:false, hidden Windows console behavior, and piped stdout/stderr. Standard input is ignored for short-lived operations.

The runner is used for tools such as idf.py's Python interpreter, Ninja, Cargo, espflash, rustc, rustup, and related setup executables.

## Why arguments are separate

Passing the executable and arguments separately avoids constructing one shell command string. This reduces command-injection exposure from spaces and shell metacharacters in paths and values.

This does not validate every executable or argument automatically. Callers must validate user-controlled values, resolve trusted executables, and select an appropriate working directory.

## Environment handling

Each process receives an explicit environment object. ESP-IDF operations receive the prepared IDF/Python/tool environment. ESP-HAL operations receive the target-specific Rust environment, including RUSTUP_TOOLCHAIN and the expected Cargo/Xtensa paths.

A process may behave differently from a manually opened terminal when PATH, CARGO_HOME, RUSTUP_HOME, IDF_PATH, or other environment variables differ. Include the actual environment/tool paths in diagnostics, but redact private values before sharing logs.

## Output handling

The runner listens to stdout and stderr, decodes the output, appends it to captured results, and can forward each chunk through a caller callback.

Captured text is limited by maxOutputCharacters. Older captured text is discarded when the limit is exceeded so a long operation cannot grow its result buffer indefinitely. Callbacks can still stream output to the ESP Native Output channel.

## Cancellation

If the cancellation token is already cancelled, the runner rejects before launch. When cancellation is requested after launch, it attempts to terminate the child.

On Windows, the implementation uses taskkill.exe with the process ID and tree/force arguments. On other platforms it uses a termination signal. Process trees and grandchildren can still have tool-specific cleanup behavior; do not promise instant termination.

The serial monitor is long-lived and uses dedicated lifecycle handling rather than the short-lived process wrapper in the same way.

## Result and failure semantics

A completed child returns exit code, captured stdout, and captured stderr. A launch error rejects. A cancelled operation rejects with a cancellation error. Callers must treat nonzero exits as failure and preserve useful diagnostics.

## Security boundary

ProcessRunner is not an OS sandbox. Children normally run as the current user and inherit the permissions and access granted to that account. See [Process isolation](../security/process-isolation.md).
