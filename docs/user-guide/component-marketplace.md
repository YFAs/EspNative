# Component Marketplace

The Components view provides a native VS Code interface for browsing, installing, updating, rolling back, and removing ESP Native component packages.

## Browse and search

Open the **Components** view in the ESP Native Activity Bar container. Choose **Browse Components** to fetch the published catalog from the YFAs/EspNative repository. Select a category first, then use the Quick Pick search field to filter by component name, category, or description.

The component detail view shows its version, category, supported targets, ESP-IDF minimum version, license, maintainer, install directory, package file count, dependencies, and current installation status.

## Install and dependency resolution

Choose **Install** to review the complete dependency plan before installation. Packages are installed in dependency order. Marketplace package dependencies are declared with kind="marketplace" and use the package ID in the name field; their optional version field accepts an exact version or a basic semantic-version range such as ^1.2.0, ~1.2.0, >=1.2.0, or >=1.2.0 <2.0.0.

Existing manifest dependencies without a kind field are interpreted as ESP-IDF dependencies (kind="idf"). ESP-IDF dependencies such as freertos and esp_driver_spi are not downloaded from the Marketplace.

The resolver checks missing dependencies, version constraints, target compatibility, install-directory conflicts, and dependency cycles. If a multi-package installation fails, packages installed by that operation are removed in reverse dependency order. The lock file records installed packages and their dependency declarations.

## Add a package to the application

Installing a package copies it into the project's components/ directory. It does not automatically modify the application component.

Use **Add to Application** and select either:

- REQUIRES: public dependency of the application's main component.
- PRIV_REQUIRES: private dependency of the application's main component.

ESP Native previews the change to main/CMakeLists.txt and waits for confirmation. It expects exactly one idf_component_register(...) call in that file. If the file is missing, is a symbolic link, or has an ambiguous registration structure, the operation is refused. The extension preserves the existing file content and checks that the file has not changed since the preview was created.

The extension does not run CMake or build firmware during this operation. Run **ESP Native: Build** separately after the application dependency has been added.

## Updates and rollback

Use **Check for Updates** to compare installed versions with the current catalog. **Update Component** updates one package; **Update All Components** processes all available updates sequentially.

Before replacing a package, ESP Native checks that the installed directory contains exactly the files recorded in the lock file and that every file's SHA-256 matches its recorded hash. Missing files, extra files, symbolic links, or locally modified files stop the update. The new package is downloaded to a staging directory and every downloaded file is checked against its Git blob SHA-1 before replacement.

The previous package metadata and file hashes are kept in the lock file. Up to five previous versions are retained for rollback. Rollback fetches the package manifest and files from the original pinned Git commit, verifies their integrity, and replaces the current package transactionally.

A package update is refused when its install directory changes or when its new Marketplace dependencies are missing or do not satisfy the declared version range. Install or resolve those dependencies first.

## Uninstall and local modifications

Uninstall only removes a package when its installed file list and file hashes match the lock file. It refuses to remove a package that is required by another installed Marketplace package. User-added or locally modified files are never silently deleted.

Older version-1 lock entries without per-file SHA-256 hashes are migrated only after ESP Native retrieves the exact source-commit registry and manifest and verifies each local file against the original Git blob SHA-1. If the source commit or package metadata cannot be verified, uninstall and update fail closed.

Uninstalling a package does not edit main/CMakeLists.txt. Remove that component name from the application's REQUIRES or PRIV_REQUIRES list before building the project again.

## Lock file

The project-root esp-native.lock.json records each installed package's ID, version, pinned source commit, manifest hash, install path, installed file list, SHA-256 file hashes, dependency declarations, and up to five previous version snapshots.

Keep this file under source control when the project needs reproducible component versions. It contains package metadata and hashes, not credentials.
