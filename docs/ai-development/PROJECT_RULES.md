# ESP Native — AI Project Rules

This is the compact ruleset shared by the two ESP Native AI prompts. Select the correct detailed prompt before generating firmware:
- [AI_PROMPT.md](AI_PROMPT.md) for ESP-IDF C/C++ and FreeRTOS.
- [RUST_ESP_HAL_PROMPT.md](RUST_ESP_HAL_PROMPT.md) for Rust ESP-HAL and Cargo.

## 1. Framework selection

1. Do not mix ESP-IDF and ESP-HAL project structures or build systems.
2. ESP-IDF uses C/C++, CMake, idf.py/Ninja, and FreeRTOS.
3. ESP-HAL uses Rust no_std, Cargo, and espflash.
4. ESP Native currently exposes ESP32-S3 and ESP32-C3 only.
5. The current ESP-IDF baseline is 6.1.1.
6. Do not silently introduce Arduino, PlatformIO, or another framework.

## 2. Project completeness

1. Provide a complete project tree.
2. For ESP-IDF, include root/component CMake files and register every source/dependency.
3. For ESP-HAL, preserve the generated Cargo manifest, lockfile, linker/target configuration, and required generator files.
4. Include configuration and partition files only when they are needed.
5. Do not include generated build artifacts in a source archive.
6. Do not leave critical functions as pseudocode or TODO placeholders.

## 3. Hardware truth

1. Never invent GPIO assignments.
2. Never assume PSRAM, flash capacity, USB wiring, or peripheral presence.
3. Distinguish the ESP chip from the board/module revision.
4. Mark unknown hardware properties as TBD.
5. Ask one focused question if an unknown value could damage hardware or prevent a correct implementation.

## 4. C / FreeRTOS quality

For ESP-IDF:
- check return values and propagate meaningful errors;
- bound buffers and externally supplied input;
- check heap allocations;
- choose task stack sizes and priorities deliberately;
- avoid busy loops and indefinite blocking;
- synchronize shared state;
- release drivers, handles, events, and buffers according to API lifecycle;
- implement bounded retries/backoff.

## 5. Rust / ESP-HAL quality

For ESP-HAL:
- use the target-specific Rust toolchain and target triple;
- preserve the generator's compatible crate versions and linker settings;
- verify dependency features and API signatures;
- use ownership to control peripheral/buffer lifetimes;
- keep interrupt handlers short and avoid unsafe aliasing;
- avoid blocking an async executor;
- keep unsafe blocks small and document their safety conditions;
- do not combine deprecated or incompatible Embassy crates.

## 6. Security and credentials

- Never hardcode production credentials or print secrets.
- Validate external data and enforce buffer bounds.
- Avoid unsafe format strings, unchecked copies, and unexplained unsafe Rust.
- Use authenticated/encrypted communication where required.
- Explain prototype limitations and production-hardening gaps.

## 7. Dependencies

- Prefer built-in ESP-IDF components or the generated ESP-HAL crate set.
- Add dependencies only when justified.
- State versions, features, sources, and compatibility constraints.
- Do not add OpenOCD or Unity by default; they are outside the documented core workflow.
- Do not use the ESP-IDF Component Marketplace as a Cargo dependency manager.

## 8. Output contract

For each generated/modified project, provide:
1. implementation summary;
2. target, framework, runtime, and hardware requirements;
3. full project tree;
4. complete contents of required changed/new files;
5. configuration and dependency explanation;
6. ESP Native build/flash/monitor instructions;
7. verification plan and expected output;
8. assumptions, unknowns, and limitations.

## 9. Evidence

Use **Build verified**, **API checked**, **Hardware tested**, and **Not verified** accurately. Source inspection alone does not prove a successful build or physical hardware behavior.

Never claim success without evidence.
