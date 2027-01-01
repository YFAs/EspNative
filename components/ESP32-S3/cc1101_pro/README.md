# CC1101 Pro

ESP32-S3 için CC1101 sub-GHz transceiver sürücüsü. Bu paket ESP-IDF 6.1.1 bileşen yapısını ve C API'sini kullanır.

## Türkçe

### Kapsam

Bu bileşen, CC1101 radyo yongasına SPI üzerinden erişim sağlayan bir C sürücüsü içerir. Genel API aşağıdaki işlev gruplarını sunar:

- Başlatma, kapatma, sıfırlama ve yonga kimliği okuma.
- Register, burst, status ve FIFO erişimi.
- RF preset, frekans, veri hızı, RX bant genişliği, modülasyon, kanal ve TX güç ayarları.
- RX/TX/IDLE/SLEEP durum geçişleri, RSSI/LQI okuma ve toparlanma.
- Paket ve akış gönderme/alma.
- OOK darbe yakalama/tekrar oynatma ve spektrum taraması.

Gerçek destek ve parametre sınırları için include/cc1101_pro.h dosyasındaki bildirimleri inceleyin.

### Uyumluluk

| Alan | Değer |
|---|---|
| Hedef | ESP32-S3 |
| Framework | ESP-IDF |
| ESP-IDF sürümü | 6.1.1 veya uyumlu sürüm |
| Kaynak dili | C |
| Bağımlılıklar | esp_driver_spi, esp_driver_gpio, esp_driver_gptimer, esp_timer, esp_rom, freertos |
| Lisans | MIT |

### Donanım bağlantısı

Başlık dosyasında tanımlı örnek varsayılanlar SPI2, MOSI GPIO11, MISO GPIO13, SCLK GPIO12, CS GPIO10, GDO0 GPIO4 ve GDO2 GPIO5 değerlerini kullanır. Bunlar her geliştirme kartı için garanti edilen pinler değildir. Kart şemasını kontrol edin ve cc1101_config_t ile kendi pinlerinizi açıkça verin.

Sürücü başlık dosyasında 26 MHz kristal ve 433.92 MHz varsayılan frekans sabitleri bulunur. Modülünüzün kristal frekansını, RF donanımını, antenini ve izin verilen frekans/güç sınırlarını doğrulamadan varsayılanları kullanmayın.

### Projeye ekleme

Bileşeni ESP Native Component Marketplace üzerinden yükleyin. Daha sonra Components görünümünden Add to Application seçeneğini kullanarak cc1101_pro bileşenini main/CMakeLists.txt dosyasına REQUIRES veya PRIV_REQUIRES olarak ekleyin.

Uygulama bileşeninin kaynak kodunda:

~~~c
#include "cc1101_pro.h"
~~~

Başlatma, hata yönetimi ve sürücü yaşam döngüsü için API bildirimlerini inceleyin. SPI host ve GPIO kaynaklarının başka sürücülerle çakışmadığını doğrulayın.

### Önemli notlar

- Marketplace kurulumu kaynak dosyaları kopyalar; kart bağlantılarını veya uygulama mantığını kendiliğinden yapılandırmaz.
- Varsayılan pinleri doğrudan kullanmadan önce kartınızda kullanılabilir olduklarını doğrulayın.
- RF kullanımını bulunduğunuz ülkenin frekans, güç, anten ve görev döngüsü düzenlemelerine uygun yapılandırın.
- Bu README tek başına gerçek donanım üzerinde test edildiğini veya bütün RF profillerinin her modülle doğrulandığını göstermez.

## English

### Overview

CC1101 Pro is a C driver component for accessing the CC1101 sub-GHz transceiver over SPI on ESP32-S3 with ESP-IDF.

Its public API includes device lifecycle and identity checks, register/burst/FIFO access, RF configuration, RX/TX state transitions, packet and stream operations, OOK pulse capture/replay, and spectrum scanning. Consult include/cc1101_pro.h for the exact declarations and parameter contracts.

### Compatibility and dependencies

- Target: ESP32-S3 (esp32s3).
- Framework: ESP-IDF 6.1.1.
- Source language: C.
- Required components: esp_driver_spi, esp_driver_gpio, esp_driver_gptimer, esp_timer, esp_rom, and freertos.
- License: MIT.

### Hardware configuration

The header defines example ESP32-S3 defaults for SPI2 and GPIO11/13/12/10 plus GDO0/GDO2 on GPIO4/5. These are not guaranteed to be free on every board. Check the board schematic and pass an explicit cc1101_config_t when needed.

The driver header defines a 26 MHz crystal default and a 433.92 MHz frequency constant. Confirm the module's actual crystal and local RF requirements before using these values.

### Installation

Install the package through the ESP Native Component Marketplace, then use Add to Application to add cc1101_pro to the main component's CMake dependency list. Include cc1101_pro.h in application code and review the public header before initializing the device.

### Limitations

Installing the component does not configure board wiring, RF compliance, or application behavior. This document does not claim complete hardware validation across all CC1101 modules or ESP32-S3 boards.
