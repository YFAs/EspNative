# ESP Native Documentation

Welcome to the ESP Native documentation. This manual describes how to configure and use the extension, what each command does, how its major modules interact, and how AI assistants should generate projects that fit this environment.

## Choose your path

### I am using ESP Native for the first time

Start with [System requirements](getting-started/requirements.md), continue with [Installation and configuration](getting-started/installation.md), then follow the [Quick start](getting-started/quick-start.md).

### I already have ESP Native installed

Use the [Activity Bar guide](user-guide/activity-bar.md), then read the individual guides for [Build](user-guide/build.md), [Flash](user-guide/flash.md), and [Monitor](user-guide/monitor.md).

### I need to change build performance

Read [Build configuration](configuration/build-configuration.md). It explains Automatic, Manual, and Turbo modes, their trade-offs, and the limits of the scheduler.

### I am diagnosing a failed setup or build

Run [Doctor](user-guide/doctor.md), then consult [Common errors](troubleshooting/common-errors.md), [Build errors](troubleshooting/build-errors.md), or [Python errors](troubleshooting/python-errors.md).

### I am writing firmware with an AI assistant

Give the assistant [AI_PROMPT.md](ai-development/AI_PROMPT.md). For board-specific work, fill out [PROJECT_CONTRACT_TEMPLATE.md](ai-development/PROJECT_CONTRACT_TEMPLATE.md) as well.

## Document structure

```text
README.md
CHANGELOG.md
docs/
├── index.md
├── getting-started/
├── user-guide/
├── configuration/
├── architecture/
├── security/
├── troubleshooting/
├── ai-development/
└── contributing/
```

## Implementation status labels

- **Implemented:** The feature is present in the recorded implementation and has direct source or runtime evidence.
- **Verified in a specific setup:** A test has succeeded in at least one known configuration. This does not imply full hardware or platform coverage.
- **Partially verified:** The implementation exists, but its full behavior across versions, targets, or failure modes has not been tested.
- **Not part of the current core workflow:** The feature is intentionally not included in the current documented feature set.
- **Planned:** A future idea only. Do not rely on it in a project today.

## Source of truth

The extension's `package.json` defines its contributed commands, extension engine range, and user-facing setting schema. The TypeScript implementation defines runtime behavior. If a source change makes this manual inaccurate, update the manual in the same change set.
