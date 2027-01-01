# ESP Native — AI Firmware Task Template

Use this as the user's request after providing `AI_PROMPT.md` and, where relevant, `PROJECT_CONTRACT_TEMPLATE.md`.

```text
I use ESP Native as my development workflow.

Create a complete ESP-IDF 6.1.1 project for the following target:
- Target: [ESP32-S3 / ESP32-C3]
- Board/module: [exact model and revision]
- Project contract: [attach or paste PROJECT_CONTRACT.md]

Project objective:
[Explain the behavior in concrete terms.]

Required features:
1. [Feature one]
2. [Feature two]
3. [Feature three]

Hardware:
- [Peripheral/device and exact model]
- [GPIO/bus mapping, only if confirmed]
- [Power/voltage constraints]

Runtime requirements:
- Update interval: [value]
- Logging/monitoring: [expected output]
- Recovery behavior: [what should happen on failure]
- Resource constraints: [heap/PSRAM/CPU/power limits, if known]

Constraints:
- Use official ESP-IDF APIs, not Arduino.
- Keep dependencies minimal.
- Do not invent hardware pin assignments or unsupported APIs.
- Do not include OpenOCD or Unity unless explicitly requested.

Deliverables:
1. Complete project directory tree.
2. Complete contents of every required file.
3. Root and component CMake files.
4. sdkconfig.defaults and partition table only when needed.
5. Hardware wiring and configuration explanation.
6. ESP Native Build/Flash/Monitor instructions.
7. Verification steps and expected serial output.
8. A list of assumptions and items not yet verified.

Respond in Turkish. Do not give pseudocode in place of a required implementation.
```
