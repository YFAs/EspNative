# Security model

ESP Native validates several user-controlled inputs and avoids shell-based command construction. These controls are useful but must be described accurately: **ESP Native is not a sandbox and does not isolate child processes from the current user's operating-system account.**

## Security goals

The current implementation aims to:
- validate supported target identifiers;
- validate serial-port values before invoking flash or monitor tools;
- keep the configured ESP-IDF build directory inside the workspace;
- restrict selected installer/download URLs to approved HTTPS endpoints;
- avoid shell parsing of command strings;
- bound captured process output;
- support cancellation and child-process termination;
- check component package integrity against pinned repository data;
- avoid logging credentials or secrets unnecessarily.

## Target validation and framework metadata

The current target allowlist is ESP32-S3 and ESP32-C3. The validator prevents unsupported target strings from being passed to ESP-IDF operations.

ESP-HAL additionally uses .esp-native/project.json to identify the framework and Rust target. RustProjectManager validates the metadata schema and supported framework/target values before its backend operations.

Project metadata is routing information, not an authentication boundary. Do not accept project metadata from an untrusted source without reviewing it.

## Serial-port validation

The serial validator checks the shape and length of the requested port name before the value is passed to the selected flashing or monitor tool. It does not prove that the port physically exists or belongs to the intended board. Device discovery and user selection remain necessary.

The operating system and device driver determine whether the port can actually be opened and whether another process owns it.

## Workspace path containment

The ESP-IDF build path resolver canonicalizes the workspace root and candidate build path, computes the relative path, and rejects paths that escape the root.

This reduces accidental or malicious parent-directory traversal through the build-directory setting. It is not a complete filesystem boundary against reparse points, symlink races, or hostile concurrent filesystem changes.

## Approved HTTPS endpoints

The URL validator requires HTTPS and accepts only the approved Espressif-related endpoints recorded in the implementation. It rejects unrelated hosts and non-HTTPS URLs.

When adding network operations, explicitly define allowed hosts and paths, validate parsed URLs, and avoid arbitrary user-controlled endpoints by default.

## Component Marketplace integrity

Marketplace packages are fetched from the pinned Git commit recorded for the catalog transaction. Downloaded files are checked against manifest Git blob SHA-1 values before staging. This verifies correspondence to the pinned repository object; it is not a publisher signature and does not independently authenticate the repository owner.

The project lock file records SHA-256 fingerprints for installed files. Update and uninstall compare the exact local file list and hashes before changing or removing a package. Missing files, extra files, symbolic links, locally modified files, or dependency conflicts cause the operation to stop.

Package operations use staging and transactional replacement behavior. Rollback retrieves the historical package at its pinned commit and verifies its content again.

The Marketplace does not execute a package's CMake files during download. However, CMake scripts and source code can run or influence behavior during a later firmware build. Review third-party components and their build logic before use. Hash verification proves content integrity relative to the pinned commit, not that the component is safe or defect-free.

The Marketplace manages ESP-IDF components only. Cargo resolves Rust crates through Cargo.toml/Cargo.lock and its configured registries.

## Child-process execution

ProcessRunner invokes an executable with a separate argument array and shell:false. This reduces shell-injection exposure. Callers must still validate arguments, select trusted executable paths, use appropriate working directories, and avoid passing secrets in command-line arguments or logs.

The same general process model is used to run framework tools such as idf.py, Ninja, Cargo, espflash, and Rust toolchain executables.

## Output and secrets

Captured stdout/stderr is bounded, while streaming output can be written to the ESP Native Output channel. Do not log Wi-Fi credentials, private keys, access tokens, provisioning secrets, or sensitive personal data.

## Threats not covered

The current design does not provide:
- a Windows restricted token or AppContainer;
- a Windows Job Object with resource limits;
- a container or virtual-machine boundary;
- a separate filesystem namespace;
- network isolation for child processes;
- protection from compromised compilers, SDKs, Cargo crates, or build scripts;
- protection from malware already running as the same user;
- a guarantee that cancellation instantly terminates every descendant process;
- protection against a malicious extension or VS Code process with the same user permissions.

Use a separate Windows account, VM, or other operating-system isolation when building untrusted code. See [Process isolation](process-isolation.md).
