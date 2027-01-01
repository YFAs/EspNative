# ESP Native — Project Contract

Complete this contract for each hardware-specific project and provide it to the AI assistant with the matching detailed prompt and PROJECT_RULES.md. Keep unknown values as TBD; never invent values just to complete the form.

## 1. Project identity

| Field | Value |
|---|---|
| Project name | TBD |
| Purpose | TBD |
| Framework | ESP-IDF / ESP-HAL / TBD |
| Firmware language | C / C++ / Rust / TBD |
| Runtime | FreeRTOS / Bare-metal / Embassy async / TBD |
| ESP Native version | 0.1.0 baseline, update if different |
| Project stage | Prototype / validation / production |

## 2. Target silicon and board

| Field | Value |
|---|---|
| Chip target | esp32s3 / esp32c3 / TBD |
| Board vendor/model | TBD |
| Board revision | TBD |
| Module marking | TBD |
| Board schematic/reference | TBD |
| USB interface | Native USB / USB-to-UART / other / TBD |
| Console interface | UART / USB Serial-JTAG / other / TBD |
| Console baud rate | 115200 / other / TBD |

## 3. Memory and boot configuration

| Field | Value |
|---|---|
| Physical flash capacity | TBD |
| Flash mode | TBD |
| Flash frequency | TBD |
| PSRAM fitted? | Yes / No / TBD |
| PSRAM type | TBD |
| PSRAM line mode | TBD |
| PSRAM frequency | TBD |
| PSRAM pins, if configurable | TBD |
| Partition table | Default / custom CSV / TBD |
| OTA required? | Yes / No / TBD |

Do not enable memory that is not physically present. Verify the module specification before configuring flash or PSRAM.

## 4. GPIO and peripheral mapping

| Function | Peripheral/device | GPIO or bus | Direction/mode | Voltage | Confirmed? |
|---|---|---|---|---|---|
| TBD | TBD | TBD | TBD | TBD | No |

Record reserved pins, boot-strapping pins, flash/PSRAM pins, USB pins, and pins already used by the board.

## 5. External modules and electrical details

| Device | Exact model | Interface | Supply voltage | Logic voltage | Datasheet/reference |
|---|---|---|---|---|---|
| TBD | TBD | I2C / SPI / UART / GPIO / other | TBD | TBD | TBD |

State current limits, pull-ups, level shifting, grounding, cable length, and power sequencing where relevant.

## 6. Framework-specific requirements

For ESP-IDF:
- ESP-IDF version: 6.1.1 / another verified version / TBD
- Required ESP-IDF components: TBD
- Required CMake/Kconfig/partition settings: TBD

For ESP-HAL:
- Rust target triple: TBD
- Rust toolchain: esp / stable / TBD
- Runtime: Bare-metal / Embassy async / TBD
- Required crates and features: TBD
- Generated template/version: TBD

## 7. Functional requirements

### Required behavior
1. TBD
2. TBD
3. TBD

### Explicitly excluded behavior
- TBD

### Operating conditions
- Update period: TBD
- Maximum response latency: TBD
- Expected uptime: TBD
- Ambient/environment constraints: TBD

## 8. Resource constraints

| Resource | Target/limit |
|---|---|
| Maximum heap/static RAM use | TBD |
| Maximum PSRAM use | TBD |
| Task/future count | TBD |
| Stack constraints | TBD |
| CPU utilization target | TBD |
| Log verbosity | TBD |
| Power budget | TBD |

If limits are unknown, ask the AI to estimate and explain them rather than presenting estimates as measured facts.

## 9. Network, data, and security

| Field | Value |
|---|---|
| Wi-Fi required? | Yes / No |
| Bluetooth required? | Yes / No |
| Internet service required? | Yes / No |
| Credentials source | TBD |
| TLS/authentication requirements | TBD |
| Local control interface | TBD |
| Data sensitivity | TBD |

Never put real credentials in a contract that will be shared with an AI service. Use placeholders and provision secrets separately.

## 10. Build and acceptance criteria

- [ ] Framework and runtime combination is valid.
- [ ] Target matches the physical chip.
- [ ] ESP Native Doctor passes the required tool checks.
- [ ] ESP Native Build completes.
- [ ] The firmware fits the configured memory/partition layout.
- [ ] Flash completes on the specified board.
- [ ] Serial monitor shows the expected boot/application logs.
- [ ] Main functions are tested on physical hardware.
- [ ] Failure and recovery behavior is tested.
- [ ] Memory and power behavior are acceptable.

## 11. Unknowns requiring confirmation

List only unknowns that materially affect correctness, safety, or the ability to build:
1. TBD
2. TBD
