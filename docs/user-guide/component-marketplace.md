# Component Marketplace

This guide covers the component-specific operations inside the unified **Marketplace** view. The same view also manages ESP-IDF SDK releases, Python runtimes and ESP-IDF-managed tools; see the [Unified Marketplace guide](environment-tools-marketplace.md) for catalog policy and upstream SHA-256 verification.

The Components view provides a native VS Code interface for browsing, installing, updating, rolling back, and removing ESP Native component packages.

The Marketplace currently manages **ESP-IDF components**. It does not install or update Rust Cargo crates for ESP-HAL projects.

## Browse and search

Open the Components view in the ESP Native Activity Bar container and choose **Browse Components**. The extension retrieves the published registry from the ESP Native repository and presents one searchable list. The separate category-selection step is intentionally removed so users can start typing immediately.

Search matches component name, description, category, developer/author, and programming language. Each result shows its category, version, source language, current-target compatibility, and installed state. Components that do not support the active target remain visible for discovery, but the Install action is not offered for them.

You can open the Marketplace without a firmware workspace to inspect package details and read its documentation. A workspace is required before installing, updating, rolling back, adding to the application, or uninstalling a package.

## Developer, language, and README information

A component detail view displays:
- **Developed by:** the author list published in its manifest.
- **Maintained by:** the maintainer responsible for package updates.
- **Programming languages:** the languages used by the component source.
- **README languages:** the languages used by the package documentation.
- Version, category, targets, minimum ESP-IDF version, license, install directory, file count, dependencies, current installation state, and available updates.

The manifest supports these optional metadata fields:

~~~json
{
  "authors": ["Example Maintainer"],
  "maintainer": "Example Maintainer",
  "languages": ["C"],
  "documentationLanguages": ["en", "tr"],
  "readme": "README.md"
}
~~~

The README path must be a Markdown file included in the manifest file list. Older manifests remain valid: when author data is absent, the developer is displayed as unspecified rather than being inferred from the maintainer; omitted language fields are displayed as unspecified; and a README action is shown only when a README is published.

Choose **Read README.md** in the component details to open the document with VS Code's Markdown preview. ESP Native downloads it from the catalog's pinned commit, verifies its Git blob SHA-1 against the manifest, and applies a 2 MB preview limit. A README that is missing from the verified package file list or fails integrity verification is not displayed.

Choose **Open source repository** to open the exact component directory at the catalog commit in GitHub. This makes it possible to inspect the implementation and repository history before installing.

## Install and dependencies

Choose **Install** to review the dependency plan before installation. Marketplace package dependencies are declared with kind marketplace and refer to other registry package IDs. Version constraints may be exact versions or supported semantic-version ranges.

Dependencies with kind idf are ESP-IDF component requirements. They are not downloaded from the Marketplace.

The resolver checks missing dependencies, version constraints, target compatibility, install-directory conflicts, and dependency cycles. A failed multi-package operation removes packages installed by that operation in reverse dependency order.

## Add a component to the application

Installing a package places its files in the project's components directory. It does not automatically edit the application's main component registration.

Use **Add to Application** and select:
- REQUIRES for a public dependency of the main component;
- PRIV_REQUIRES for a private dependency of the main component.

The extension previews the edit and asks for confirmation. The current guarded edit expects exactly one idf_component_register(...) call in main/CMakeLists.txt. Missing files, symbolic links, ambiguous registration, or a file changed since preview cause the operation to stop.

After the edit, run **ESP Native: Build Firmware** separately. The Marketplace action does not build the project.

## Updates and rollback

Use **Check for Updates** to compare installed versions with the registry. Update one package or use **Update All Components** to process available updates sequentially.

Before replacing a package, ESP Native checks that the installed directory contains the exact file list recorded in the lock file and that every file matches its recorded SHA-256 hash. Missing, extra, symbolic-link, or locally modified files stop the update.

Newly downloaded files are verified against Git blob SHA-1 values from the pinned source commit before replacement. This verifies correspondence to the pinned Git content; it is not a publisher signature or a security audit.

The lock file retains previous version snapshots for rollback. Rollback retrieves the historical manifest and package at its pinned commit and verifies the files again before replacing the current version.

## Uninstall and local modifications

Uninstall removes a component only when the local file list and hashes match the lock file. It also refuses to remove a package required by another installed Marketplace package.

User-added or locally modified files are not silently removed. Uninstalling a package does not edit main/CMakeLists.txt; remove the component name from REQUIRES or PRIV_REQUIRES before building again.

## Lock file

The project-root esp-native.lock.json records package IDs, versions, pinned source commits, manifest hashes, install paths, installed file lists, SHA-256 hashes, dependency declarations, and saved version snapshots.

Keep the lock file under source control when reproducible component versions matter. It contains package metadata and hashes, not credentials.
