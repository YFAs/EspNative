# Rust ESP-HAL and project creation architecture

This document records the implemented project-creation and Rust-backend design. It is not a proposal for the current feature set.

## Supported frameworks

| Framework | Language | Build backend | Flash backend | Runtime |
|---|---|---|---|---|
| ESP-IDF | C / C++ | idf.py and CMake/Ninja | idf.py | FreeRTOS |
| ESP-HAL | Rust, no_std | Cargo | espflash | Bare-metal or Embassy async |

Supported chips:
- ESP32-S3: ESP-IDF target esp32s3; Rust triple xtensa-esp32s3-none-elf.
- ESP32-C3: ESP-IDF target esp32c3; Rust triple riscv32imc-unknown-none-elf.

## Runtime rules

ESP-IDF uses FreeRTOS. The project wizard does not expose Embassy as an ESP-IDF runtime.

ESP-HAL offers Bare-metal or Embassy async. Current ESP-HAL Embassy integration uses esp-rtos with its embassy feature. Do not generate projects using the deprecated esp-hal-embassy crate.

## Project metadata

The wizard and CLI write .esp-native/project.json with schemaVersion 1, framework, target, and runtime. The framework field is used for backend routing. The Rust target field determines the Rust compiler target triple and toolchain.

The generated .vscode/settings.json includes espNative.framework and espNative.target. For ESP-HAL projects, RustProjectManager also configures Rust Analyzer target, targetDir, and RUSTUP_TOOLCHAIN.

## VS Code project wizard

ProjectCreationManager collects:
1. Framework.
2. Chip target.
3. Runtime (FreeRTOS is fixed for ESP-IDF).
4. Project name.
5. Parent directory.

It validates the inputs and refuses to overwrite an existing destination. It generates ESP-HAL projects with esp-generate and creates a minimal ESP-IDF C/FreeRTOS starter for the other backend. On successful creation, it writes metadata and offers to open the destination.

## CLI

The package exposes the espnative binary through the npm bin declaration. After compiling and running npm link, the following commands are available:

~~~powershell
espnative create esphal
espnative create esphal --target esp32s3 --runtime embassy --name SensorNode --output C:/ESP32/PROJECTS
espnative create esphal --target esp32c3 --runtime bare-metal --name C3Blink --output C:/ESP32/PROJECTS
espnative create espidf --target esp32s3 --name IdFApp --output C:/ESP32/PROJECTS
~~~

The CLI prompts for missing required values in an interactive terminal. It validates framework/runtime combinations, project names, parent directories, and destination conflicts.

## Rust toolchain setup

Rustup and Cargo must exist before the extension can manage ESP-specific Rust tools. The setup command checks for espup, the ESP32-S3 Xtensa compiler/toolchain, the ESP32-C3 stable RISC-V target, esp-generate, and espflash.

When all required items are detected, the command returns without installing anything. If components are missing, it asks for explicit confirmation and installs only the missing items. The project wizard can separately offer to install esp-generate when it is absent at first use.

## Rust backend behavior

RustProjectManager:
- validates schemaVersion/framework/target metadata;
- derives the target triple and toolchain from the project metadata;
- configures Rust Analyzer workspace settings;
- invokes cargo build --release --jobs;
- resolves the root package through cargo metadata;
- requires exactly one binary Cargo target;
- verifies the generated release ELF;
- flashes with espflash using the selected port and baud rate;
- starts espflash monitor in an external VS Code terminal;
- cleans generated output through cargo clean;
- runs Rust Doctor checks.

## Backend boundaries

- ESP-HAL does not require the ESP-IDF Python environment.
- ESP-IDF commands continue through the IDF environment and existing build/serial services.
- Both backends share the workspace serial-port and baud-rate settings.
- ESP-HAL monitor uses an external terminal; ESP-IDF uses the managed IDF monitor process.
- The first Rust backend supports one binary Cargo target per project.
- Component Marketplace manages ESP-IDF components, not Cargo crates.

## Retargeting limitation

The current Select Target command updates espNative.target at workspace scope. It does not rewrite an ESP-HAL project's .esp-native/project.json or retarget Cargo. The Rust target is fixed when the project is created unless the user performs a complete manual retargeting change and verifies it.

## Design constraints

Never:
- run idf.py for an ESP-HAL project;
- run Cargo/espflash for an ESP-IDF project;
- expose Embassy as an ESP-IDF runtime;
- overwrite a pre-existing project directory;
- claim that tool installation or diagnostics prove a firmware build or hardware test succeeded.
