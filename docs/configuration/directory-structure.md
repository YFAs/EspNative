# Directory structure and storage

ESP Native keeps framework installations, toolchains, projects, and generated outputs in separate locations. The example below follows a Windows layout; users may choose different paths.

## Example layout

~~~text
C:/ESP32/
├── SDK/
│   └── esp-idf/                     # ESP-IDF 6.1.1 checkout
├── TOOLCHAIN/                       # ESP-IDF-managed tools
│   ├── tools/
│   └── espidf.constraints.v6.1.txt
├── PYTHON/
│   └── idf6.1.1_py3.15/             # ESP-IDF Python environment
├── TOOLS/
│   └── esp-native/                  # Extension source
└── PROJECTS/
    ├── IdFProject/
    │   ├── CMakeLists.txt
    │   ├── main/
    │   ├── components/
    │   ├── .esp-native/
    │   │   ├── project.json
    │   │   └── build/
    │   └── sdkconfig
    └── RustProject/
        ├── Cargo.toml
        ├── src/
        ├── .esp-native/
        │   └── project.json
        ├── .vscode/
        │   └── settings.json
        └── target/
~~~

This is a conceptual example. Cargo may use a different target directory when a project or environment configures one.

## ESP-IDF checkout

The idfPath setting points to the ESP-IDF repository root. It contains tools/idf.py, tools/idf_tools.py, framework components, CMake scripts, and version metadata.

## ESP-IDF tools root

toolsPath points to the persistent directory used for compiler toolchains, CMake, Ninja, helper executables, and the constraints file. It is not the firmware workspace.

## ESP-IDF Python environment

pythonEnvPath is the directory containing the ESP-IDF-specific Python virtual environment. On Windows, its interpreter is normally under Scripts/python.exe. pythonPath is different: it identifies the base Python executable used during provisioning.

## Rust toolchains

Rust tools are normally installed below the user's Cargo and rustup home directories:
- %USERPROFILE%/.cargo/bin
- %USERPROFILE%/.rustup/toolchains

Rust toolchains are shared user-level tools, not project source files. ESP Native does not copy compiler executables into each project.

## Firmware workspace

The workspace holds source code, component definitions, Cargo files or CMake files, configuration, and ESP Native metadata. Open the project root as the VS Code workspace.

## Project metadata

.esp-native/project.json records the framework, target, runtime, and schema version. Framework-aware commands use this metadata to select the Rust backend when framework is esphal.

## Generated output

For ESP-IDF, the default build directory is .esp-native/build, relative to the project root. It stores CMake/Ninja metadata, objects, libraries, ELF/BIN images, bootloader and partition-table outputs, and generated logs.

For ESP-HAL, Cargo stores generated objects and final artifacts under its target directory unless the project config overrides it.

Do not place handwritten source, keys, certificates, credentials, or irreplaceable project files inside generated output folders.

## Persistent storage and caching

Build data remains on disk. Prefer an SSD-backed filesystem for build directories with many small-file operations. Windows may cache recently accessed data automatically; ESP Native does not manage or guarantee cache residency.

## Source control

Keep source code and important project configuration under version control. Generated build directories and local machine-specific paths are normally excluded. Review the actual project .gitignore before committing.
