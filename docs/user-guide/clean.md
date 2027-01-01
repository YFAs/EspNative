# Clean Build

Clean Build removes generated build output for the active project. Before cleanup, the extension displays a confirmation prompt. Cancelling the prompt leaves the build output untouched.

## ESP-IDF cleanup

For ESP-IDF projects, the extension invokes the ESP-IDF fullclean action through idf.py. This removes generated build output and may remove ESP-IDF-managed generated/download state according to the selected ESP-IDF version's fullclean behavior.

## ESP-HAL cleanup

For ESP-HAL projects, the extension invokes:

~~~powershell
cargo clean
~~~

Cargo removes generated build artifacts from its target directory. It does not intentionally remove Rust source files, Cargo.toml, Cargo.lock, or the ESP Native project metadata.

## When to use Clean Build

Use cleanup when:
- the build cache is inconsistent;
- the chip target or a major build configuration has changed;
- generated output belongs to a different toolchain/configuration;
- a focused diagnosis indicates that stale generated files are involved.

Do not use Clean Build as the first response to every compiler error. First inspect the actual error, project dependencies, API usage, and selected toolchain.

## After cleaning

Run **ESP Native: Build Firmware** again. A clean build performs more configuration and compilation work than an unchanged incremental build, so it normally takes longer.
