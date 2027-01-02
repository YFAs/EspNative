# Unified Marketplace

The ESP Native Marketplace is the single native VS Code view for both ESP-IDF project components and host development tools. Open **Marketplace** in the ESP Native Activity Bar. The view contains catalog actions and an inventory of installed versions.

## Access to the private catalog

The central catalog and component packages are stored in the private `YFAs/EspNative` GitHub repository. The first Marketplace request asks VS Code's built-in GitHub authentication provider for repository access. Sign in with a GitHub account that has at least read access to that repository and approve the requested `repo` scope. ESP Native keeps the access token in memory only and does not write it to workspace settings or project files. If access is denied, the Marketplace reports the HTTP status and suggests checking repository permissions or organization SSO authorization.

## Repository-controlled catalog

The central policy file is `marketplace/catalog.json` in `YFAs/EspNative`. It selects the component registry and controls the official versions shown for ESP-IDF SDK, Python runtime, and ESP-IDF-managed tools.

- An empty `allowedVersions` list means all stable versions returned by the official provider are eligible.
- Add versions to `allowedVersions` to publish an explicit allow-list.
- Add versions to `deniedVersions` to hide/reject specific versions.
- `allowedTools` and `deniedTools` control which ESP-IDF-managed tools are shown.
- Per-tool version policies live under `allowedVersions` and `deniedVersions` in `environment.idfTools`.

The catalog does not host compiler archives or installers. It controls discovery and policy while downloads continue to come from the official upstream providers. The extension pins the catalog to a GitHub commit before reading it.

## Components

The component registry points to the package manifests under `components/`. The extension validates each downloaded file against its Git blob SHA-1 and, when present, its SHA-256 entry before writing it to the project. It also records a local SHA-256 in `esp-native.lock.json` for later integrity checks.

Component source and its checksum manifest are both published in this repository, so this is repository-level integrity checking; it is not an independent vendor signature. Keep changes to component files and their manifest hashes in the same reviewed commit.

## ESP-IDF SDK

Stable releases come from the official Espressif GitHub releases feed. The selected release is cloned into a separate sibling directory. Before activation, the extension compares the checked-out Git commit with the commit returned by the official Espressif GitHub API and checks the SDK's own version file. The SDK directory already in use is never overwritten or removed.

This is a Git commit identity check, not a claim that Espressif publishes a SHA-256 checksum for the entire Git checkout.

## Python runtime

On Windows, ESP Native uses the official Python Install Manager to list and install CPython runtimes into a private `runtimes` directory. Both discovery and installation explicitly pass the official `https://www.python.org/ftp/python/index-windows.json` source, and discovery is limited to the host platform. The official manager validates the source feed using its configured Python Software Foundation publisher policy. ESP Native only lists package entries that include a valid SHA-256 digest, displays that digest, and installs the exact feed entry by its unique package ID; the official manager then checks the downloaded archive against that original feed digest. Entries without SHA-256 are deliberately hidden. Install the official manager before using this category. The extension does not download Python installers from a third-party mirror or bootstrap the manager itself.

After selecting a Python runtime, ESP Native creates a separate ESP-IDF virtual environment for the active SDK/Python major-minor pair. The ESP-IDF environment manager checks the selected Python version against that SDK's requirements. Any artifact integrity checks for the runtime installer remain the responsibility of the official Python Install Manager and its distribution feed.

## ESP-IDF-managed tools and upstream SHA-256

Tools such as Ninja, CMake, Xtensa/RISC-V toolchains and OpenOCD are discovered from the selected SDK's `tools/tools.json`.

Before installing or activating a tool version, the extension:

1. Resolves the official Espressif ESP-IDF tag to its Git commit.
2. Downloads `tools/tools.json` directly from `espressif/esp-idf` at that immutable commit.
3. Compares the SHA-256 of that official metadata with the local SDK copy. Only line endings are normalized, to accommodate Windows Git checkouts. A content mismatch blocks the operation.
4. Reads the platform-specific download URL, expected file size and SHA-256 from the original Espressif metadata.
5. Invokes the SDK's official `tools/idf_tools.py` installer for the exact `tool@version`. The installer validates the downloaded archive against the checksum and expected size from `tools/tools.json`.

No checksum supplied by the ESP Native catalog is substituted for the upstream checksum. If the official metadata cannot be retrieved or verified, the install is stopped.

## Installed versions and activation

The Marketplace inventory groups installed versions into ESP-IDF SDKs, Python runtimes, ESP-IDF-managed tools and ESP-IDF project components. It displays the version, active/selected state and local path. Select **Manage Versions** on an installed environment item to open the corresponding version picker.

Selections are stored in workspace settings:

- `espNative.idfPath`
- `espNative.pythonPath`
- `espNative.pythonEnvPath`
- `espNative.toolVersions`

SDKs, Python runtimes and tool versions are retained side by side. Changing the active SDK also changes the SDK-specific Python virtual-environment path; it does not remove previous SDKs or runtimes. Existing installations are intentionally not deleted automatically because another workspace may still depend on them.

Run **ESP Native: Run Diagnostics** after changing versions. A newer CMake or compiler can be available from an official catalog but still be incompatible with an older SDK or project; build and validate the project after switching.
