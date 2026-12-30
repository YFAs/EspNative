# Directory structure and storage

ESP Native separates the extension's installation, ESP-IDF source checkout, ESP-IDF tools, Python environment, firmware workspace, and generated build directory. Keeping these paths separate makes upgrades, troubleshooting, and cleanup easier.

## Recommended conceptual layout

```text
C:\ESP32\
├── SDK\
│   └── esp-idf\                 # ESP-IDF 6.1.1 checkout
├── TOOLCHAIN\                   # ESP-IDF-managed compiler/build tools
│   ├── tools\
│   └── espidf.constraints.v6.1.txt
├── PYTHON\
│   └── idf6.1.1_py3.15\         # ESP-IDF virtual environment
├── TOOLS\
│   └── esp-native\              # VS Code extension source
└── PROJECTS\
    └── MyEspProject\            # Firmware workspace
        ├── CMakeLists.txt
        ├── main\
        ├── components\
        ├── sdkconfig
        └── .esp-native\
            └── build\           # Generated build files
```

This is an example layout, not a requirement that every user use `C:\ESP32`.

## Path roles

### ESP-IDF checkout (`idfPath`)

Contains the framework repository, `tools\idf.py`, `tools\idf_tools.py`, component sources, CMake scripts, and version metadata. This is framework source, not the user's application workspace.

### Tools root (`toolsPath`)

Contains compiler toolchains, CMake, Ninja, ESP-IDF helper tools, and the version-specific constraints file. The environment manager discovers tool directories beneath this root.

### Python virtual environment (`pythonEnvPath`)

Contains the Python packages required by the selected ESP-IDF version. It is not the user's base Python installation.

### Extension source (`esp-native`)

Contains TypeScript extension code, `package.json`, `tsconfig.json`, resources, and generated extension output such as `out` when compiled.

### Firmware workspace

Contains the user's project sources, component definitions, configuration, and project metadata. Open this directory as the VS Code workspace root.

### Build directory (`buildDirectory`)

Contains generated CMake/Ninja files, object files, libraries, ELF/BIN outputs, bootloader and partition-table artifacts, and build logs. The default is `.esp-native/build` relative to the firmware workspace.

## Workspace boundary

The path resolver canonicalizes the workspace root and requested build directory, computes the relative path, and rejects a path that escapes the workspace. This is a guard against accidental or malicious parent-directory traversal through the build-directory setting.

Use a workspace-relative path such as `.esp-native/build`. Do not attempt to use `..` segments to point the build directory outside the workspace.

## Persistent storage and caching

Build files are persistent disk files. Use an SSD when available because C/C++ builds perform many metadata and small-file operations. Windows may keep recently used file data in its system-managed cache. This is automatic OS behavior; ESP Native does not move the build tree into RAM or manage cache residency.

## Do not mix generated and authored files

Never place hand-authored source code, keys, certificates, or irreplaceable project files inside the build directory. Clean Build delegates cleanup to ESP-IDF and is intended for generated outputs.

## Backups and source control

Keep source code and important configuration under version control. Generated build output is normally excluded from source control. Review `.gitignore` or the equivalent for the actual repository rather than relying on an assumed ignore file.
