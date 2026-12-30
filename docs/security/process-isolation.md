# Process execution and isolation limits

This page distinguishes process-launch hardening from true process isolation. The distinction matters because ESP Native runs toolchains and scripts on the developer's workstation.

## What the extension does

For short-lived commands, ProcessRunner calls Node's `spawn` with an explicit executable, an argument array, a working directory, an environment object, `shell: false`, and hidden Windows console behavior. Standard output and standard error are piped and can be streamed to the extension Output channel. Captured output is bounded.

Cancellation causes the runner to attempt process termination. On Windows, the recorded implementation invokes `taskkill.exe` with the process ID and tree/force arguments. On non-Windows platforms it uses a termination signal.

The monitor subsystem uses a separately managed long-running process and stops it when its terminal/session is closed or disposed.

## What this is not

These mechanisms do not create a security boundary comparable to a container, virtual machine, Windows Sandbox, AppContainer, restricted token, or Linux namespace/cgroup environment.

A child process generally runs with the same user identity and can access the files, devices, environment resources, and network permissions available to that user. `shell: false` prevents the shell from parsing the provided command string; it does not prevent the executable itself from doing harmful or unexpected work.

## Practical safety recommendations

- Use a trusted ESP-IDF checkout and trusted compiler binaries.
- Do not run unreviewed build scripts or components from unknown repositories.
- Do not place secrets in build arguments or log output.
- Keep the workspace and generated build directory separate from personal documents and credentials.
- Review any component-manager manifest before allowing new dependencies to download.
- Keep backups or version control for project source files.
- Treat firmware source and build scripts as executable-code inputs.
- Use a separate Windows account, VM, or other OS isolation mechanism when working with untrusted code.

## Future isolation work

A stronger isolation design would require explicit requirements for filesystem access, network access, device pass-through, process identity, CPU/RAM/disk limits, and cleanup behavior. Merely running a tool in WSL or a container does not automatically satisfy every requirement; the isolation boundary and host integration must be defined and tested.

Until such a subsystem is implemented and verified, documentation must not claim that ESP Native isolates the operating system or network from build processes.
