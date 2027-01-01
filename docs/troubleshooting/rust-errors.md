# Rust and ESP-HAL troubleshooting

Use this page for ESP-HAL project-generation, Rust toolchain, Cargo build, Rust Analyzer, espflash, and Rust Doctor failures. For ESP-IDF Python failures, see [Python errors](python-errors.md).

## rustup or Cargo not found

The Rust setup command requires rustup and Cargo to be installed before it runs. ESP Native does not install rustup itself.

In PowerShell, check:

~~~powershell
Get-Command rustup -ErrorAction SilentlyContinue
Get-Command cargo -ErrorAction SilentlyContinue
rustup show
cargo --version
~~~

If rustup is missing, install Rust from https://rustup.rs. After installation, close and restart VS Code so the Extension Host receives the new environment. Do not repeatedly run the ESP Native tool setup when the prerequisite rustup installation is missing.

## Rust setup keeps reporting missing items

Run **ESP Native: Check / Install Rust Tools** and read the missing-component list in the prompt and Output channel.

The implementation checks:
- espup executable;
- ESP32-S3 Espressif Rust toolchain and Xtensa compiler;
- ESP32-C3 RISC-V target installed on stable;
- esp-generate;
- espflash.

If all checks pass, it reports ready and exits without running installation commands. If something is missing, it asks permission and installs only the missing components. Declining the confirmation does not install anything.

Check the expected user-level directories:

~~~text
%USERPROFILE%/.cargo/bin/
%USERPROFILE%/.rustup/toolchains/
~~~

A custom CARGO_HOME or RUSTUP_HOME changes these locations; ensure the corresponding environment variables are consistent.

## ESP32-S3 linker: Xtensa compiler not found

ESP32-S3 ESP-HAL builds use the Espressif Rust toolchain named esp and the Xtensa compiler. Check the toolchain:

~~~powershell
rustc +esp --version
Test-Path "$env:USERPROFILE\.rustup\toolchains\esp\xtensa-esp-elf\bin\xtensa-esp32s3-elf-gcc.exe"
~~~

If the Rust compiler responds but the GCC path does not exist, the ESP32-S3 toolchain installation is incomplete. Run the Rust tool setup and inspect espup output.

If the compiler exists but VS Code cannot find it, restart VS Code and rerun Doctor. RustProjectManager adds the expected Cargo and Xtensa tool paths to its child-process environment, but an external shell or language-server process may have a different environment.

Do not download an arbitrary Xtensa GCC archive or copy binaries into the project folder.

## ESP32-C3 target is missing

The ESP32-C3 Rust target is:

~~~text
riscv32imc-unknown-none-elf
~~~

Check installed stable targets:

~~~powershell
rustup target list --installed --toolchain stable
~~~

Install it when absent:

~~~powershell
rustup target add --toolchain stable riscv32imc-unknown-none-elf
~~~

Then run **ESP Native: Run Diagnostics** again.

## esp-generate not found

Project generation uses esp-generate. The wizard can offer to install it on first use; the Rust setup command can also install it as one of the missing tools.

Check:

~~~powershell
esp-generate --version
~~~

If installation reported success but the executable is not found, verify CARGO_HOME and that its bin directory is on PATH. Restart VS Code after changing user environment variables.

## espflash not found or flash fails

Check:

~~~powershell
espflash --version
~~~

Ensure the selected port is current, not used by another terminal, and belongs to the intended board. The ESP-HAL backend flashes the Cargo ELF through espflash; it does not use idf.py flash.

If the tool starts but cannot connect, inspect the cable, USB/UART driver, board power, port, and board-specific download-mode instructions. Do not change flash voltage, mode, or frequency without verifying the board specification.

## Cargo build fails

Read the first Rust compiler or linker error, not only the final Cargo exit code.

Verify:
1. The project was generated for the correct chip.
2. Rust Doctor passes.
3. The selected Rust target triple/toolchain agrees with .esp-native/project.json.
4. Cargo dependencies can be resolved and downloaded if not cached.
5. The error is not caused by a missing Xtensa linker or an incomplete espup installation.

ESP32-S3 uses the Espressif esp toolchain; ESP32-C3 uses stable. Do not force stable for ESP32-S3 unless the project configuration explicitly supports that toolchain.

## Rust Analyzer shows red imports or unresolved crates

First distinguish editor diagnostics from Cargo compiler output.

1. Run **ESP Native: Run Diagnostics**.
2. Confirm the project's .esp-native/project.json has the expected target.
3. Check .vscode/settings.json for rust-analyzer.cargo.target.
4. Check rust-analyzer.cargo.extraEnv.RUSTUP_TOOLCHAIN: esp for ESP32-S3, stable for ESP32-C3.
5. Allow rust-analyzer to finish loading the workspace and dependencies.
6. Run **Rust Analyzer: Restart server** from the Command Palette, then reload the VS Code window if needed.

ESP Native writes target-specific Rust Analyzer settings while configuring an ESP-HAL project. It preserves valid existing JSON settings. If .vscode/settings.json contains invalid JSON, it deliberately does not overwrite the file.

A successful cargo build with red editor squiggles usually indicates a language-server configuration/indexing issue rather than a source import failure. Conversely, clean editor diagnostics do not prove that Cargo builds successfully.

## More than one binary Cargo target

The current Rust backend resolves one binary from Cargo metadata and supports exactly one binary Cargo target in the root package. It reports an error when there are zero or multiple binary targets.

Use a single binary target or treat multi-binary support as a future backend enhancement; do not assume ESP Native can select among multiple binaries today.

## Rust target changed but build still uses the previous chip

The current **Select Target** command updates the workspace espNative.target setting. It does not rewrite the Rust project's .esp-native/project.json or Cargo target configuration.

For an ESP-HAL project, create a new project for a different chip, or perform a deliberate manual retargeting that updates all project metadata, Cargo configuration, Rust Analyzer settings, and toolchain requirements. Verify the resulting build before flashing.

## Doctor is green but Cargo build fails

Rust Doctor checks executable availability and selected compiler/tool commands. It does not compile the application or guarantee that all crate dependencies, APIs, linker settings, and project source are correct.

Retain the complete Cargo error and run the build again after correcting the first failing item.

## Useful diagnostic report

When reporting an ESP-HAL problem, include:
- ESP Native version and VS Code version;
- target and runtime from .esp-native/project.json;
- output of rustup show;
- Cargo, rustc, esp-generate, and espflash versions;
- complete first Cargo/linker error and nearby output;
- whether the failure occurs in Cargo, Rust Analyzer, flashing, or monitoring.

Remove usernames, tokens, local secrets, and private paths before sharing logs.
