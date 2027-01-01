# Rust ESP-HAL and Project Creation Architecture

## Goals

Add Rust-based ESP-HAL projects without changing the existing ESP-IDF build, flash, monitor, or environment implementation.

The supported project frameworks are independent choices:

- `esphal`: Rust, `no_std`, using the official Espressif `esp-generate` project generator.
- `espidf`: C/C++, using ESP-IDF and the existing ESP Native environment.

The selected chip is a target setting, not a framework:

- ESP32-S3: `xtensa-esp32s3-none-elf` for ESP-HAL.
- ESP32-C3: `riscv32imc-unknown-none-elf` for ESP-HAL.

## Runtime model

Runtime selection is conditional on the framework:

| Framework | Runtime choices |
| --- | --- |
| ESP-HAL | Bare-metal (no Embassy) or Embassy async |
| ESP-IDF | FreeRTOS (the standard ESP-IDF runtime; not an optional Embassy choice) |

For current ESP-HAL ecosystem projects, Embassy integration is provided by `esp-rtos` with its `embassy` feature. The older `esp-hal-embassy` crate is no longer maintained and its functionality has been merged into `esp-rtos`. Do not generate new projects using the deprecated crate.

## Project creation UX

The VS Code wizard asks, in order:

1. Framework: ESP-HAL (Rust) or ESP-IDF (C/C++).
2. Chip: ESP32-S3 or ESP32-C3.
3. Runtime:
   - ESP-HAL: Bare-metal or Embassy async.
   - ESP-IDF: show FreeRTOS as the fixed runtime; do not offer Embassy.
4. Project name.
5. Parent directory.
6. Confirm and create.

The wizard should validate the project name and destination, avoid overwriting existing files, and open the newly created project only after successful generation.

## CLI contract

The companion CLI will expose:

- `espnative create esphal`
- `espnative create espidf`

It will accept equivalent flags for non-interactive use (framework, target, runtime, name, and output directory). Missing required values may be prompted for in an interactive terminal. Invalid framework/runtime combinations must fail before any files are written.

## Provider architecture

- `ProjectCreationManager`: owns the VS Code wizard and delegates creation.
- `ProjectProvider`: common interface for validation and generation.
- `EspHalProjectProvider`: invokes the official `esp-generate` tool with explicit chip/runtime options.
- `EspIdfProjectProvider`: creates the existing ESP-IDF project layout and configures its target.
- Existing `CommandManager`: remains the ESP-IDF workflow owner initially; Rust build support will be added as a separate backend rather than routing Cargo through `idf.py`.
- Shared serial-port discovery and serial monitor infrastructure should be reused only where the process/tooling contracts are compatible. Flashing must be provider-aware: ESP-HAL uses `espflash`; ESP-IDF continues using `idf.py`.

## Toolchain requirements

ESP-HAL generation/building requires Rust tooling independently of ESP-IDF:

- Rust toolchain management via `rustup`.
- Xtensa support for ESP32-S3 via `espup`.
- RISC-V target support for ESP32-C3 via the stable Rust toolchain.
- `esp-generate` for supported, version-aligned project templates.
- `espflash` for flashing and serial monitoring.

Tool installation must be opt-in or explicitly confirmed. ESP-IDF setup must not install Rust tools, and Rust setup must not mutate the ESP-IDF Python environment.

## Versioning and template policy

Do not hardcode arbitrary `esp-hal`, Embassy, or `esp-rtos` versions in hand-written templates. Prefer the official `esp-generate` release because its template pins a compatible set of ecosystem crates. Check generator availability and supported options before project generation. Record the generator version in the project metadata/output log.

## Implementation sequence

1. Add framework/runtime/target domain types and the project creation wizard.
2. Add ESP-HAL generation through `esp-generate` and verify both target chips with Bare-metal and Embassy options.
3. Add the ESP-IDF project creation provider without changing existing project workflows.
4. Add provider-aware Cargo build, flash, monitor, and diagnostics.
5. Add the companion CLI and document interactive/non-interactive usage.
6. Add automated validation and template-generation tests.

## Safety and compatibility constraints

- Never expose Embassy as an ESP-IDF runtime choice.
- Never run `idf.py` for an ESP-HAL project.
- Never run Cargo/espflash for an ESP-IDF project unless a future explicit integration requires it.
- Preserve existing ESP-IDF settings and build directory behavior.
- Do not overwrite a non-empty destination directory.


## Implemented in the initial project-creation increment

- VS Code command: `ESP Native: Create Project`.
- Framework-aware wizard with chip and runtime selection.
- ESP-HAL generation via `esp-generate --headless`.
- Minimal ESP-IDF C/FreeRTOS starter project.
- `.esp-native/project.json` metadata and workspace framework/target settings.
- Separate Rust toolchain setup command. It requires rustup to be installed first, then installs `espup`, the Espressif toolchains, `esp-generate`, and `espflash` after explicit confirmation.
- ESP-HAL build via `cargo build --release`.
- ESP-HAL flash and monitor via `espflash`; clean via `cargo clean`.
- Diagnostics select Rust or ESP-IDF checks from project metadata.
- Companion CLI source at `src/cli.ts`, exposed as the `espnative` npm binary.

## CLI examples

After compiling the extension and linking the local package globally with `npm link`:

```powershell
espnative create esphal
espnative create esphal --target esp32s3 --runtime embassy --name SensorNode --output C:\ESP32\PROJECTS
espnative create esphal --target esp32c3 --runtime bare-metal --name C3Blink --output C:\ESP32\PROJECTS
espnative create espidf --target esp32s3 --name IdFApp --output C:\ESP32\PROJECTS
```

When required values are omitted, the CLI prompts in an interactive terminal. ESP-IDF always uses FreeRTOS; passing an ESP-HAL runtime such as Embassy to an ESP-IDF project is rejected.

## Current backend boundaries

- ESP-HAL uses Cargo and espflash. It does not require the ESP-IDF Python environment.
- ESP-IDF continues to use the existing idf.py/Ninja implementation.
- Both frameworks reuse the extension's serial-port selection setting.
- Rust serial monitoring currently opens an external espflash terminal; the ESP-IDF monitor continues using the existing managed pseudoterminal.
- The Rust backend currently supports a single binary Cargo target per project.
- Toolchain installation requires rustup to be installed by the user before running the extension setup action.
