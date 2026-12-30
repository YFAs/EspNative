# Python and environment errors

ESP Native uses two Python concepts: the base interpreter used when preparing the ESP-IDF environment, and the dedicated Python virtual environment used for routine ESP-IDF operations.

## Base Python versus virtual environment

| Setting | Expected value |
|---|---|
| `espNative.pythonPath` | Full path to a base `python.exe` |
| `espNative.pythonEnvPath` | Directory containing the ESP-IDF virtual environment |

Do not put a `python.exe` file into `pythonEnvPath` and do not point `pythonPath` at a `Scripts` folder when the setting expects an executable.

On Windows, the environment interpreter is generally located at:

```text
<pythonEnvPath>\Scripts\python.exe
```

## `pythonPath` is empty or interpreter not found

If automatic discovery does not locate the desired interpreter, set `espNative.pythonPath` explicitly to the full executable path. Test that exact executable in PowerShell:

```powershell
& "C:\Path\To\python.exe" --version
```

Do not assume `py -0p` is available on every installation. A direct executable path removes ambiguity about which Python is being used.

## Virtual environment executable is missing

Check that `espNative.pythonEnvPath` points to the directory that was actually provisioned. Confirm that `Scripts\python.exe` exists. If it does not, run Setup Environment again after correcting the base Python and directory settings.

Do not delete a working virtual environment before capturing the current Doctor report and setup output.

## ESP-IDF version error

The current manager requires exactly 6.1.1. It parses the values from:

```text
<IDF_PATH>\tools\cmake\version.cmake
```

If a different version is found, either point `idfPath` to the intended 6.1.1 checkout or deliberately update the extension's version support code, package documentation, dependency constraints, and tests as one coordinated change. Do not edit the version file just to make a different checkout appear to be 6.1.1.

## Constraints file missing or empty

The environment manager expects:

```text
<toolsPath>\espidf.constraints.v6.1.txt
```

Confirm the file exists and contains the expected constraints for the ESP-IDF 6.1 line. Do not create an empty file to bypass the validation.

## Pip / dependency installation failure

Check network access to the approved package endpoints, proxy configuration, certificates, available disk space, and the actual Python installer output. ESP-IDF setup enables constraint checking and installs the core feature set.

If a package fails to install, retain the first pip error and Python version. Do not randomly upgrade/downgrade dependencies inside the managed environment; the constraints file is part of the compatibility contract.

## Wrong Python environment selected

Run Doctor and inspect the executable paths it reports. If PowerShell and ESP Native use different Python executables, this can explain why a manual import test succeeds while the extension's operation fails.

## Recommended recovery sequence

1. Open ESP Native settings.
2. Verify `idfPath`, `toolsPath`, `pythonPath`, and `pythonEnvPath` independently.
3. Verify that the IDF version is 6.1.1.
4. Verify the constraints file exists and is non-empty.
5. Run Setup Environment.
6. Run Doctor.
7. Only then retry Build.
