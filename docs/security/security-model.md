# Security model

ESP Native is described as security-conscious because it validates several user-controlled inputs and avoids shell-based command construction. The controls are useful, but they must be described accurately: **ESP Native is not a sandbox and does not isolate the child process from the user's operating-system account.**

## Security goals

The current implementation aims to:

- Prevent malformed target identifiers from reaching ESP-IDF commands.
- Validate serial-port names before passing them to flash/monitor tooling.
- Keep the configured build directory inside the selected workspace.
- Restrict installer/download URLs to approved HTTPS endpoints.
- Avoid shell parsing of command strings.
- Bound captured process output.
- Support cancellation and child-process termination.
- Avoid logging or embedding user credentials unnecessarily in generated examples.

## Target allowlist

The current target validator accepts the explicit target identifiers `esp32s3` and `esp32c3`. A target outside this allowlist is rejected. This prevents an arbitrary string from becoming the target passed to ESP-IDF.

## Serial-port validation

The serial validator checks the shape and length of the requested port name before the value is passed to IDF tooling. It does not prove the port exists or identify the physical board. Device discovery and user selection remain necessary.

## Workspace path containment

The path resolver canonicalizes the workspace root and the candidate build path, computes the relative path, and rejects parent traversal or absolute paths that escape the root. This confines the configured build directory to the active workspace.

Path containment is not a full filesystem security boundary against reparse points, symlink races, or hostile filesystem changes. Do not claim it protects against a malicious local user who can modify the workspace or filesystem concurrently.

## Approved HTTPS endpoints

The URL validator requires HTTPS and accepts only approved Espressif-related endpoints recorded in the implementation, including the ESP-IDF GitHub repository path and Espressif download/PyPI locations. It rejects unrelated hosts and non-HTTPS URLs.

When adding a new network operation, explicitly define the expected host and path, validate the parsed URL, and avoid accepting arbitrary user-supplied endpoints by default.

## Component Marketplace integrity

Marketplace component packages are fetched from the pinned Git commit recorded for a catalog transaction. Every downloaded file is checked against its manifest's Git blob SHA-1 before it is staged for installation. This detects content that differs from the pinned repository object; it is not a publisher signature and does not independently authenticate the repository owner.

The project lock file records a SHA-256 fingerprint for every installed package file. Update and uninstall operations compare the exact file list and each local fingerprint before replacing or removing anything. User-added files, missing files, symbolic links, and locally modified files cause the operation to stop. Legacy installations are migrated only after the original source-commit manifest and Git blob hashes successfully verify the local files.

Package installation and update use a staging directory and preserve the previous installed package until the lock-file update succeeds. Version rollback re-fetches the historical manifest and package from its original pinned commit and verifies file integrity again.

The installer does not execute package CMake files or scripts. Adding a package to the application previews a controlled edit to main/CMakeLists.txt and requires explicit confirmation. The user must still review third-party source code and CMake logic before building; a successful hash check proves correspondence to the pinned repository content, not that the package is safe or defect-free.

## Child-process execution

`ProcessRunner` invokes an executable with a separate argument array and `shell: false`. This reduces shell-injection exposure. Callers still need to validate arguments, select trusted executable paths, use an appropriate working directory, and avoid forwarding secrets to command-line arguments or logs.

## Output and secrets

Captured stdout/stderr is bounded by a configurable character limit, while streaming output can be written to the VS Code Output channel. Do not log Wi-Fi credentials, private keys, tokens, provisioning secrets, or other sensitive values.

## Threats not covered

The current design does not provide:

- A Windows restricted token or AppContainer.
- A Windows Job Object with resource limits.
- A container or virtual machine boundary.
- A separate filesystem namespace.
- Network isolation for child processes.
- Protection from a compromised ESP-IDF tool or compiler.
- Protection from malware already running as the same user.
- A guarantee that cancellation instantly terminates every descendant process.

See [Process isolation](process-isolation.md) for details.
