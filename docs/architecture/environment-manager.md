# Environment management architecture

Environment setup is divided into focused managers so the extension can validate framework files, create a Python environment, install and discover tools, export environment variables, and run diagnostics without mixing every responsibility into the command manager.

## EnvironmentManager

The environment manager coordinates setup and stores the resulting ready state. The command manager uses that state as a prerequisite for build, flash, and monitor operations.

The exported state includes the validated ESP-IDF information, resolved tool/Python paths, and environment variables required by IDF commands.

## EspIdfManager

The IDF manager:

1. Resolves the configured ESP-IDF directory.
2. Checks for key IDF scripts and metadata.
3. Reads `IDF_VERSION_MAJOR`, `IDF_VERSION_MINOR`, and `IDF_VERSION_PATCH` from `tools/cmake/version.cmake`.
4. Requires the version `6.1.1` in the recorded implementation.
5. Resolves the constraints file under the tools root.
6. Uses `idf_tools.py` to provision the Python environment and install requested tool packages.
7. Locates executable directories beneath the tools root.
8. Assembles an export environment containing ESP-IDF and toolchain paths.

## PythonManager

PythonManager is responsible for locating or validating the base interpreter used during setup, according to the currently implemented discovery and validation logic. The environment's dedicated virtual-environment interpreter is used for subsequent IDF operations.

Do not confuse the base Python path with the virtual-environment directory or its `python.exe` executable.

## DoctorManager

DoctorManager runs health checks and returns a timestamped report with individual check outcomes. The command manager displays this report in the ESP Native Output channel.

The exact check list is implementation-dependent. When adding a check, document what it validates, whether it is required, how failure should be corrected, and whether it is specific to one target or all targets.

## Change management

When the ESP-IDF baseline changes, review all of the following together:

- Version parsing and exact-version validation.
- The IDF tools installer command and feature list.
- Python version and package constraints.
- Compiler tool package names.
- Environment variable construction.
- Doctor checks.
- Documentation and AI project-generation rules.
