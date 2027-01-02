# Changelog

## Unreleased — Build Intelligence (2027-01-03)

- Added local workspace build history for ESP-IDF Ninja, idf.py, and ESP-HAL Cargo builds, retaining the latest 50 results.
- Added bounded system CPU/free-memory sampling, extension-host RSS tracking, warning/error counts, and comparable-build duration reporting.
- Added pattern-based build failure classification with evidence lines and targeted troubleshooting suggestions.
- Added conservative history-based Automatic job tuning after at least three measured builds for the same framework and target; Manual and Turbo settings remain unchanged.
- Added read-only build-cache analysis for generated file counts, total size, largest files, and file-type distribution.
- Added Node.js built-in tests for diagnostic classification, message counting, scheduler bounds, and build-cache inventory.


## Unreleased — unified Marketplace and upstream integrity (2027-01-01)

- Combined the Component Marketplace and Environment Tools Marketplace into one native Marketplace view.
- Added a repository-controlled `marketplace/catalog.json` for component registry selection and SDK, Python and ESP-IDF tool version allow/deny policies.
- Added installed environment inventory for ESP-IDF SDKs, Python runtimes and ESP-IDF-managed tools, including active/selected state and paths.
- Added per-file component SHA-256 verification alongside existing Git blob SHA-1 checks for install, update, README preview and legacy lock migration.
- Before ESP-IDF-managed tool installation/activation, verify the local `tools/tools.json` against the original Espressif file pinned to the official SDK tag; pass the original upstream SHA-256 and file size to the official `idf_tools.py` installer for archive verification.
- Kept upstream binaries and installers outside the ESP Native repository; the central catalog controls discovery and policy only.
- Restricted Python runtime choices to official python.org feed entries that publish SHA-256 hashes; installation uses the exact feed package ID so the official manager checks the downloaded archive against that digest.

## Unreleased — environment tools marketplace (2027-01-01)

- Added a separate Environment Tools Marketplace for side-by-side ESP-IDF SDK releases, Python runtimes and ESP-IDF-managed host tools.
- Added workspace-level tool version selections and activation of selected export paths for the build environment.
- Delegated ESP-IDF tool downloads to the SDK installer so platform-specific SHA-256 checks remain enforced.
- Removed the single-patch ESP-IDF validation restriction and the hardcoded Python 3.15 discovery requirement.

## Unreleased — documentation refresh (2027-01-01)

- Reworked the top-level README to describe both ESP-IDF and Rust ESP-HAL workflows.
- Added dedicated guides for project creation, Rust ESP-HAL, and the Workspace file explorer.
- Updated command names, settings, framework routing, CLI examples, and build-policy descriptions against the current package metadata and TypeScript implementation.
- Added Rust-specific troubleshooting and AI project-generation guidance.
- Clarified that the Component Marketplace manages ESP-IDF components, not Cargo crates.
- Removed obsolete documentation assumptions that treated ESP Native as an ESP-IDF-only extension.
- Simplified Marketplace discovery into one searchable list with category, developer, and source-language matching.
- Added developer/maintainer, programming-language, and README-language metadata to component details.
- Added integrity-checked README.md previews in VS Code and a link to the pinned source directory.
- Kept older component manifests backward-compatible when optional authorship/language/README fields are absent.

## 2026-12-27 — Component Marketplace and documentation baseline

- Added searchable, category-based Component Marketplace browsing.
- Added dependency planning with version constraints, target checks, cycle detection, and reverse-order cleanup after failed installation.
- Added per-file SHA-256 tracking and guarded update/uninstall operations.
- Added migration of legacy lock entries after source-commit manifest and Git blob verification.
- Added previewed REQUIRES / PRIV_REQUIRES integration for main/CMakeLists.txt.
- Added update checks, sequential update-all, saved version history, and rollback to pinned commits.
- Expanded the Components TreeView with installation, application integration, update, rollback, and uninstall actions.

## 2026-12-27 — Build documentation

- Documented Automatic, Manual, and Turbo build parallelism.
- Documented the SSD/normal-filesystem storage policy and Windows-managed file caching.
- Recorded a Turbo build observation from one ESP32-S3 development computer. The observation is machine-specific and is not a general performance guarantee.

## 2026-12-26 — Build storage direction

- Settled on normal persistent filesystem storage, preferably SSD-backed.
- Dropped the RAM-disk and additional virtual-drive approaches.
- Left normal file-cache behavior to Windows.

## 0.1.0 — Initial extension baseline

The initial documented extension baseline included the native Activity Bar workflow, ESP-IDF 6.1.1 environment validation, ESP32-S3 / ESP32-C3 selection, serial-port selection, build, flash, monitor, clean, and Doctor operations.

## Changelog maintenance

Record user-visible behavior, settings, supported targets, security boundaries, and installation requirements when they change. A planned feature must not be described as implemented. A historical test result must not be presented as a current benchmark.
