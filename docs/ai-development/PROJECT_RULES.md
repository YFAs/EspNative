# ESP Native — AI Project Rules

This file is the compact, enforceable ruleset that accompanies `AI_PROMPT.md`. Give both files to an AI assistant when asking it to create or modify firmware.

## 1. Framework and compatibility

1. Use official ESP-IDF, not Arduino, unless the user explicitly requests otherwise.
2. Target ESP-IDF 6.1.1 by default.
3. Support only the target requested by the user; the current ESP Native selector exposes ESP32-S3 and ESP32-C3.
4. Do not mix APIs from ESP-IDF releases without verification.
5. Verify component names, API signatures, Kconfig symbols, and return codes against the selected IDF version.

## 2. Project completeness

1. Provide a complete project tree.
2. Include root and component `CMakeLists.txt` files.
3. Register all source files and declare all component dependencies.
4. Include `sdkconfig.defaults` or a partition table only when required.
5. Do not include generated build output in a source archive.
6. Never leave critical functions as pseudocode or TODO placeholders.

## 3. Hardware truth

1. Never invent GPIO pin assignments.
2. Never assume the board has PSRAM, a particular flash size, USB-OTG wiring, or a sensor.
3. Distinguish the ESP chip from the board/module revision.
4. Mark unknown hardware properties as `TBD`.
5. Ask one focused question if an unknown value could damage hardware or prevent a valid implementation.

## 4. C and FreeRTOS quality

1. Check return values from ESP-IDF APIs.
2. Bound all buffers and externally supplied input.
3. Check heap allocations.
4. Use sensible task priorities and stack sizes.
5. Avoid busy loops and indefinite blocking.
6. Define synchronization for shared state.
7. Release drivers, handles, events, buffers, and other resources according to their API lifecycle.
8. Make retries bounded or use backoff.

## 5. Security

1. Never hardcode production credentials.
2. Never print secrets to ESP logs.
3. Validate network, serial, and peripheral input.
4. Avoid unsafe buffer and format-string operations.
5. Use authenticated/encrypted communications when required by the application.
6. State when a sample is a prototype and what is needed for production.

## 6. Dependencies

1. Prefer built-in ESP-IDF components.
2. Add an external dependency only when justified.
3. State the exact component dependency and how it is obtained.
4. Do not add OpenOCD or Unity by default; they are outside the current core workflow.
5. Do not introduce Arduino or another framework silently.

## 7. Output contract

For each generated/modified project, provide:

- A short implementation summary.
- Supported target and hardware requirements.
- Full project tree.
- Complete contents of every changed/new file.
- Configuration and dependency explanation.
- ESP Native Build/Flash/Monitor steps.
- Verification steps and expected output.
- Explicit list of unverified assumptions and limitations.

## 8. Evidence standard

Use these labels accurately:

- **Build verified:** a build was actually run and completed.
- **API checked:** the relevant API was checked against ESP-IDF 6.1.1 declarations/docs.
- **Hardware tested:** the firmware was run on the specified physical board.
- **Not verified:** no build/hardware evidence is available.

Do not call code “tested”, “working”, or “error-free” merely because it looks plausible.
