# Python and ESP-IDF environment errors

This page applies to the **ESP-IDF backend only**. ESP-HAL uses Rust, Cargo, espup, and espflash; it does not require the ESP-IDF Python environment. See [Rust errors](rust-errors.md) for ESP-HAL failures.

## Base Python versus virtual environment

| Setting | Expected value |
|---|---|
| espNative.pythonPath | Full path to a base python.exe |
| espNative.pythonEnvPath | Directory containing the ESP-IDF virtual environment |

Do not put the python.exe file in pythonEnvPath. On Windows, the managed interpreter is generally:

~~~text
<pythonEnvPath>/Scripts/python.exe
~~~

## Base Python not found

If automatic discovery does not find the intended interpreter, set espNative.pythonPath to its full executable path. Test the exact executable:

~~~powershell
& "C:/Path/To/python.exe" --version
~~~

A direct path avoids ambiguity about multiple Python installations.

## Virtual-environment executable missing

Confirm espNative.pythonEnvPath points to the environment actually provisioned and that Scripts/python.exe exists. Correct the base interpreter and path before running Setup ESP-IDF Environment again.

Do not delete an existing working environment before saving the Doctor report and setup output.

## ESP-IDF version mismatch

The manager reads the selected SDK version from:

~~~text
<IDF_PATH>/tools/cmake/version.cmake
~~~

Point espNative.idfPath to the intended ESP-IDF checkout. Do not edit version.cmake to make one release appear to be another.

## Constraints file missing or empty

The environment manager expects:

~~~text
<toolsPath>/espidf.constraints.v6.1.txt
~~~

Verify the file exists and contains the expected constraints. An empty placeholder does not satisfy the compatibility contract.

## Pip or dependency installation failure

Check:
- network access and proxy configuration;
- certificate and TLS errors;
- disk space;
- the base and virtual-environment Python versions;
- the first pip error in the ESP Native Output channel.

The installer uses the ESP-IDF requirements/constraints workflow. Do not randomly upgrade or downgrade packages inside the managed environment.

## Different Python used by PowerShell and ESP Native

Check the actual executable configured in VS Code settings and the interpreter under pythonEnvPath. Shell aliases, PATH order, and the VS Code Extension Host environment can differ from a manually opened terminal.

## Recovery sequence

1. Verify idfPath, toolsPath, pythonPath, and pythonEnvPath individually.
2. Confirm that the selected ESP-IDF release and its Python constraints are compatible.
3. Confirm the constraints file exists and is non-empty.
4. Run Setup ESP-IDF Environment.
5. Run **ESP Native: Run Diagnostics**.
6. Retry the build only after the required checks pass.
