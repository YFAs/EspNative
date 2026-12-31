# DS18B20 ESP32-S3 smoke test

This project is both a compile test for ESP-IDF 6.1.1 and a small hardware test.

## Wiring

The current test uses **GPIO 4** (the DS18B20_TEST_GPIO constant in main/main.c).

Use the externally powered, three-wire connection:

- DS18B20 VDD → 3.3 V
- DS18B20 GND → ESP32-S3 GND
- DS18B20 DQ → GPIO 4
- 4.7 kΩ pull-up resistor between DQ and 3.3 V

Change DS18B20_TEST_GPIO before building if GPIO 4 is already occupied on your board. Do not use parasite-power (two-wire) mode; the driver detects it but intentionally rejects conversions until strong pull-up control is implemented.

## Build and run

From an ESP-IDF 6.1.1 PowerShell environment:

```powershell
cd tests/ds18b20_compile
idf.py set-target esp32s3
idf.py build
idf.py -p COMx flash monitor
```

Replace COMx with the board's serial port.

The app first checks the CRC and positive/negative temperature conversion helpers, then scans the 1-Wire bus and logs each sensor ROM code and temperature. CI only builds this application; actual 1-Wire timing and sensor readings must be verified on hardware.
