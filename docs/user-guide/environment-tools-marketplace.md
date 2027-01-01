# Environment Tools Marketplace

The Environment Tools Marketplace manages host development tools. It is separate from the Component Marketplace, which installs libraries into an ESP-IDF project.

## Categories

### ESP-IDF SDK

Browse stable official releases published by Espressif. ESP Native clones the selected release and its submodules into a separate folder beside the configured SDK. Before activation, it compares the checked-out Git commit with the official GitHub commit API result and checks the SDK's own version file. The existing SDK folder is never overwritten or removed.

### Python runtime

On Windows, ESP Native uses the official Python Install Manager to list available Python runtimes and install the selected runtime into a private directory under the configured Python environment root. It updates the workspace's base Python path and creates a distinct ESP-IDF virtual environment for each selected SDK/Python major-minor pair.

Install the official Python Install Manager before using this category. The extension does not bootstrap or replace the manager itself. The ESP-IDF installer remains responsible for checking whether the chosen Python version satisfies that SDK's constraints.

### ESP-IDF-managed tools

This catalog reads the active SDK's tools/tools.json. It lists tools such as Ninja, CMake, Xtensa and RISC-V toolchains, OpenOCD and other packages when a version is available for the host platform and selected chip.

Selected versions are installed by the SDK's own tools/idf_tools.py using the exact tool@version syntax. Espressif metadata contains the platform-specific download URL and SHA-256 digest; the SDK installer validates the download. The extension does not use arbitrary URLs from a third-party catalog.

## Version selection and isolation

Selections are stored in workspace settings:
- espNative.idfPath
- espNative.pythonPath
- espNative.pythonEnvPath
- espNative.toolVersions

Multiple tool versions are kept side by side. Selecting another version changes the active workspace environment; it does not delete the previous installation. Selected export paths are added before fallback ESP-IDF paths so the requested version is preferred. CMake/Ninja builds also resolve the selected Ninja executable rather than silently continuing to use the cached executable path.

A tool may be unavailable for the selected operating system, architecture, chip, or SDK release. The catalog only offers compatible versions returned by the current metadata.

## Operational notes

Run **ESP Native: Run Diagnostics** after changing versions. A Python version can be installed successfully but still be rejected by a particular ESP-IDF release's Python constraints. Likewise, a newer CMake or compiler may be listed in a later SDK but may not be compatible with an older SDK/project; use the SDK's own catalog and test the project after switching.

Old installations are intentionally retained. Delete a version only after verifying that no other workspace depends on it.