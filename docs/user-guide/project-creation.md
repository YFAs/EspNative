# Project creation

ESP Native can create a starter project for either ESP-IDF or Rust ESP-HAL. The wizard writes the project structure and ESP Native metadata; it does not configure board-specific wiring, flash capacity, PSRAM, partition layout, or application behavior.

## Open the project wizard

Run **ESP Native: Create Project** from the Command Palette or select **Create New Project** in the ESP Native view.

The wizard collects the following information:

1. **Framework**
   - ESP-IDF (C/C++)
   - ESP-HAL (Rust)
2. **Chip target**
   - ESP32-S3
   - ESP32-C3
3. **Runtime**
   - ESP-IDF: FreeRTOS is fixed; Embassy is not an ESP-IDF runtime option.
   - ESP-HAL: Bare-metal or Embassy async.
4. **Project name**
5. **Parent directory**

The selected framework, target, and runtime are checked before any project files are written. A destination directory that already exists is not overwritten. If project generation fails, inspect the first error in the ESP Native Output channel.

## Generated metadata

The wizard writes:

~~~text
.esp-native/
└── project.json
~~~

The metadata currently uses schema version 1 and records the framework, target, and runtime. The wizard also writes framework and target selections into the project's .vscode/settings.json file so the workspace opens with the intended configuration.

Do not remove or hand-edit project.json unless you understand that framework routing, Rust diagnostics, and framework-specific build/flash/monitor operations depend on it.

## ESP-IDF project

The generated ESP-IDF starter contains a root CMakeLists.txt, a main component CMakeLists.txt, and a main.c file. The application uses app_main and FreeRTOS delay/logging APIs. The generated project is configured for the selected chip and uses FreeRTOS.

After creating it:

1. Open the generated folder in VS Code.
2. Configure IDF, tools, and Python paths in ESP Native settings.
3. Run **ESP Native: Setup ESP-IDF Environment**.
4. Run **ESP Native: Run Diagnostics**.
5. Build the project.

See [First ESP-IDF project](../getting-started/first-project.md).

## ESP-HAL project

The generated Rust project uses the official esp-generate tool and a target-specific template. The selected runtime is applied as a generator option:

- Bare-metal: no Embassy option is added.
- Embassy async: the generator receives the Embassy option.

The current architecture uses esp-rtos with its Embassy feature for Embassy integration; do not create new projects using the deprecated esp-hal-embassy crate.

After creating it:

1. Install Rust with rustup if it is not already installed.
2. Run **ESP Native: Check / Install Rust Tools**.
3. Run **ESP Native: Run Diagnostics**.
4. Review the generated Cargo.toml and source before building.

See [Rust ESP-HAL workflow](rust-esphal.md).

## Command-line project creation

The package exposes an espnative CLI binary after compilation and local npm linking.

From the extension repository:

~~~powershell
npm.cmd install
npm.cmd run compile
npm.cmd link
~~~

Examples:

~~~powershell
# Interactive ESP-HAL creation
espnative create esphal

# ESP32-S3 + Embassy async
espnative create esphal --target esp32s3 --runtime embassy --name SensorNode --output C:/ESP32/PROJECTS

# ESP32-C3 + bare-metal
espnative create esphal --target esp32c3 --runtime bare-metal --name C3Blink --output C:/ESP32/PROJECTS

# ESP-IDF C project
espnative create espidf --target esp32s3 --name IdFApp --output C:/ESP32/PROJECTS
~~~

The CLI accepts framework, target, runtime, name, and output directory. When required values are omitted, it prompts in an interactive terminal. A non-interactive invocation must provide the required values.

Project names must start with a letter, contain only letters, numbers, underscores, or hyphens, and be 1–48 characters long. The parent directory must already exist. The destination must not exist.

For ESP-IDF, FreeRTOS is the runtime. Passing Embassy or Bare-metal to an ESP-IDF project is rejected. For ESP-HAL, only Bare-metal and Embassy are accepted.

## What project creation does not do

Project creation does not:

- Detect the exact development-board revision from the chip target.
- Guess GPIO assignments or peripheral wiring.
- Guarantee that a chosen flash or PSRAM configuration matches the physical module.
- Install every optional dependency used by future application code.
- Build or flash the firmware automatically.
- Replace a board's schematic or datasheet.

Verify all board-specific settings before connecting external hardware or flashing the device.
