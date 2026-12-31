# Changelog

## Unreleased

- Added category-filtered and searchable Component Marketplace browsing.
- Added dependency planning for Marketplace package dependencies, including version constraints, target checks, cycle detection, and reverse-order rollback on failed installation.
- Added per-file SHA-256 tracking and guarded update/uninstall operations.
- Added migration of legacy component lock entries after source-commit manifest and Git blob verification.
- Added previewed REQUIRES / PRIV_REQUIRES integration for main/CMakeLists.txt.
- Added component update checks, sequential update-all, five-version history, and rollback to pinned historical commits.
- Expanded the Components TreeView with install, update, rollback, application integration, and uninstall actions.

This file records notable documentation and implementation milestones known for the ESP Native 0.1.0 baseline. It is not a substitute for Git tags or a release artifact.

## 2026-12-27 — Documentation package 1.0

- Added a complete Turkish documentation set for setup, user workflows, configuration, architecture, security, troubleshooting, and AI-assisted project generation.
- Documented the three build policies: Automatic, Manual, and Turbo.
- Documented the SSD/normal-filesystem build-storage decision and Windows-managed file caching.
- Added an AI prompt, coding rules, a project-contract template, task template, and example requests.
- Recorded a Turbo build observation from an ESP32-S3 project: 20 selected jobs; a no-change incremental build completed in 407 ms; a changed-source build with nine Ninja steps completed in 7.14 seconds. These are machine-specific observations, not universal benchmarks.

## 2026-12-26 — Build storage direction

- The build-storage design was settled on normal filesystem storage, preferably SSD/NTFS on the primary Windows setup.
- RAM-disk and additional virtual-drive approaches were dropped.
- The Windows operating system remains responsible for its normal file-cache behavior.

## 2026-12-27 — Turbo build policy

- Added a Turbo build policy alongside Automatic and Manual.
- The recorded Turbo test selected 20 parallel jobs on a 20-logical-processor machine.
- Manual job count remains a user-controlled setting from 1 through 64; Turbo does not silently change the Manual setting.

## 0.1.0 — Initial documented extension baseline

The following commands and settings are represented in the 0.1.0 project records:

- Environment setup and Doctor diagnostics.
- ESP32-S3 / ESP32-C3 target selection.
- Serial-port selection, flash, and monitor.
- Build, Build–Flash–Monitor, and Clean Build.
- VS Code Activity Bar TreeView interface.
- ESP-IDF 6.1.1 validation and Python/toolchain environment preparation.
- CMake/Ninja build integration.

## Changelog maintenance

Add a new dated section whenever a user-visible behavior, setting, supported target, security boundary, or documented installation requirement changes. Do not describe a planned feature as released functionality.
