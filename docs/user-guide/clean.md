# Clean Build

Clean Build removes generated build output for the current workspace by invoking the ESP-IDF `fullclean` action.

## Confirmation is required

The command displays a modal warning asking whether to remove generated build files. It proceeds only when the user chooses **Clean Build**. Closing or cancelling the prompt leaves the build untouched.

## What is cleaned

The operation delegates cleanup to the ESP-IDF version in use. It removes generated build artifacts and may also remove ESP-IDF-managed generated content such as managed-component build/download state, depending on ESP-IDF's `fullclean` behavior.

It is not intended to delete application source files, project CMake files, or user-authored headers. Nevertheless, maintain backups of any content placed inside generated directories and do not store source files inside the build directory.

## When to use it

Use Clean Build when the build cache is inconsistent, after a significant target/configuration change, or when normal incremental configuration cannot recover. Do not use it as the first response to every compiler error; first inspect and correct the actual error.

## After cleaning

Run Build again. CMake configuration and compilation will be regenerated. The first build after cleaning is expected to take longer than an unchanged incremental build.
