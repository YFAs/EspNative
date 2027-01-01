# Build firmware

The Build command routes compilation according to the active workspace framework. ESP-IDF projects use the ESP-IDF CMake/Ninja build flow; ESP-HAL projects use Cargo.

## Before building

Confirm:
- The VS Code workspace is the project root.
- The project framework and target are correct.
- The required framework toolchain is installed.
- Project dependencies are available.
- The build output directory is writable and there is sufficient disk space.

For ESP-IDF, run **ESP Native: Setup ESP-IDF Environment** and **ESP Native: Run Diagnostics** first. For ESP-HAL, install Rust with rustup, run **ESP Native: Check / Install Rust Tools**, and run diagnostics.

## ESP-IDF build path

Run **ESP Native: Build Firmware**.

The default build directory is:

~~~text
<workspace>/.esp-native/build
~~~

ESP Native uses the generated CMake/Ninja tree when it contains compatible metadata, including CMakeCache.txt and build.ninja. When suitable, it resolves Ninja from the prepared environment and executes the build directly with the selected parallel job count.

When a compatible direct Ninja build cannot be used, the extension invokes the ESP-IDF idf.py build path. ESP-IDF remains the authority for configuration, component discovery, compilation, and linking.

The output channel records the selected build policy, CPU and memory observations, requested job count, executable path, and build output.

## ESP-HAL build path

For a project whose .esp-native/project.json identifies framework esphal, the extension invokes:

~~~powershell
cargo build --release --jobs <jobs>
~~~

The selected Automatic, Manual, or Turbo job count is passed to Cargo. The extension reads Cargo metadata to resolve the expected ELF artifact and verifies that the file exists.

The current ESP-HAL backend supports exactly one binary Cargo target per project. It reports an error if the root package has no binary target or has more than one.

ESP-HAL does not use the ESP-IDF Python environment and does not build into the ESP-IDF .esp-native/build directory.

## Build artifacts

ESP-IDF builds commonly produce an ELF file, a flashable BIN image, bootloader and partition-table images, and CMake/Ninja intermediates. The exact output depends on the project and sdkconfig.

ESP-HAL builds produce Cargo artifacts, including the target-specific release ELF. Cargo's target directory is controlled by Cargo metadata/configuration.

Do not manually edit generated object files, libraries, CMake/Ninja metadata, or ELF/BIN outputs.

## Cancellation and status

The extension displays progress for the build operation and passes a cancellation token to the supported process runner. The final status and duration are reported. Cancellation is not the same as a compiler error.

## Read the first useful error

When a build fails:
1. Find the first compiler, CMake, Cargo, component, or linker error.
2. Read the preceding output; the final nonzero exit code is usually only a summary.
3. Confirm the framework and chip target.
4. Confirm required source files and dependencies are registered.
5. Confirm the correct compiler/toolchain is selected.
6. Clean only after investigating the original failure.

See [Build errors](../troubleshooting/build-errors.md) and [Rust errors](../troubleshooting/rust-errors.md).
