# ESP Native — AI Firmware Task Template

Provide the matching detailed prompt (ESP-IDF or Rust ESP-HAL) and, where board-specific wiring or memory settings matter, a completed PROJECT_CONTRACT.md.

~~~text
I use ESP Native as my firmware development workflow.

Framework: [ESP-IDF / ESP-HAL]
Language: [C / C++ / Rust]
Target: [ESP32-S3 / ESP32-C3]
Board/module: [exact model and revision]
Runtime: [FreeRTOS / Bare-metal / Embassy async]
Project contract: [attach or paste the completed contract]

Project objective:
[Describe the required behavior.]

Required features:
1. [Feature one]
2. [Feature two]
3. [Feature three]

Hardware:
- [Exact device/module]
- [GPIO/bus mapping, only when confirmed]
- [Power/voltage constraints]
- [Flash/PSRAM details, when relevant]

Runtime requirements:
- Update interval: [value]
- Logging/monitoring: [expected output]
- Recovery behavior: [expected behavior after failure]
- Resource constraints: [heap/stack/CPU/power limits, if known]

Constraints:
- Use only the selected framework and its native build system.
- Do not mix ESP-IDF CMake dependencies with Cargo dependencies.
- Do not invent hardware pin assignments or unsupported APIs.
- Keep dependencies minimal and compatible.
- Do not add OpenOCD or Unity unless explicitly requested.
- Include no production secrets in source code or logs.

Deliverables:
1. Complete project directory tree.
2. Complete contents of every required changed/new file.
3. Framework-specific build configuration and dependencies.
4. Hardware wiring and configuration explanation.
5. ESP Native Build/Flash/Monitor instructions.
6. Verification steps and expected serial output.
7. Assumptions and items not yet verified.

Respond in Turkish. Do not replace required implementation with pseudocode.
~~~
