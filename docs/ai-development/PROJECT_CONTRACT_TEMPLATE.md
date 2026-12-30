# ESP Native — Project Contract

Fill this file for each hardware-specific project and give it to the AI assistant together with `AI_PROMPT.md` and `PROJECT_RULES.md`. Unknown values should remain `TBD`; do not invent values to make the template look complete.

## 1. Project identity

| Field | Value |
|---|---|
| Project name | `TBD` |
| Purpose | `TBD` |
| Firmware language | C (default) |
| Framework | ESP-IDF 6.1.1 |
| ESP Native version | 0.1.0 baseline, update if different |
| Project stage | Prototype / validation / production |

## 2. Target silicon and board

| Field | Value |
|---|---|
| ESP-IDF target | `esp32s3` / `esp32c3` / `TBD` |
| Board vendor/model | `TBD` |
| Board revision | `TBD` |
| Module marking | `TBD` |
| Board schematic/reference | `TBD` |
| USB interface | Native USB / USB-to-UART / other / `TBD` |
| Console interface | UART0 / USB Serial-JTAG / other / `TBD` |

## 3. Memory and boot configuration

| Field | Value |
|---|---|
| Physical flash capacity | `TBD` |
| Flash mode | `TBD` |
| Flash frequency | `TBD` |
| PSRAM fitted? | Yes / No / `TBD` |
| PSRAM type | `TBD` |
| PSRAM line mode | `TBD` |
| PSRAM frequency | `TBD` |
| PSRAM pins, if configurable | `TBD` |
| Partition table | Default / custom CSV / `TBD` |
| OTA required? | Yes / No / `TBD` |

Do not enable a memory type or capacity until it is confirmed against the exact module documentation.

## 4. GPIO and peripheral mapping

| Function | Peripheral/device | GPIO or bus | Direction / mode | Voltage | Confirmed? |
|---|---|---|---|---|---|
| `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | No |

Also record any reserved pins, boot-strapping pins, flash/PSRAM pins, USB pins, and pins already used by the board.

## 5. External modules and electrical details

| Device | Exact model | Interface | Supply voltage | Logic voltage | Datasheet/link |
|---|---|---|---|---|---|
| `TBD` | `TBD` | I2C / SPI / UART / GPIO / other | `TBD` | `TBD` | `TBD` |

State current limits, pull-up requirements, level shifting, grounding, cable length, and power sequencing where relevant.

## 6. Functional requirements

### Required behavior

1. `TBD`
2. `TBD`
3. `TBD`

### Explicitly excluded behavior

- `TBD`

### Operating conditions

- Update period: `TBD`
- Maximum response latency: `TBD`
- Expected uptime: `TBD`
- Ambient/environment constraints: `TBD`

## 7. Resource constraints

| Resource | Target / limit |
|---|---|
| Maximum heap use | `TBD` |
| Maximum PSRAM use | `TBD` |
| Task count | `TBD` |
| Task stack constraints | `TBD` |
| CPU utilization target | `TBD` |
| Log verbosity | `TBD` |
| Power budget | `TBD` |

If no limits are known, ask the AI to estimate and explain them rather than presenting guessed values as hardware facts.

## 8. Network and security

| Field | Value |
|---|---|
| Wi-Fi required? | Yes / No |
| Bluetooth required? | Yes / No |
| Internet service required? | Yes / No |
| Credentials source | `TBD` |
| TLS/authentication requirements | `TBD` |
| Local control interface | `TBD` |
| Data sensitivity | `TBD` |

Never put real credentials into this contract if it will be shared with an AI service. Use placeholders and provision secrets separately.

## 9. Build and acceptance criteria

- [ ] The project configures with ESP-IDF 6.1.1.
- [ ] ESP Native selects the correct target.
- [ ] ESP Native Build completes.
- [ ] Application and bootloader fit the partition table.
- [ ] Flash completes on the specified board.
- [ ] Serial monitor shows the expected boot/application logs.
- [ ] Main functions are tested on the physical hardware.
- [ ] Error and recovery behavior is tested.
- [ ] Memory and power behavior are acceptable.

## 10. Unknowns requiring user confirmation

List only unknowns that materially affect correctness, safety, or the ability to build:

1. `TBD`
2. `TBD`
