# ESP Native — Example AI requests

These examples show how to describe firmware work so an AI assistant can generate a complete project for the correct ESP Native backend.

Provide the matching prompt first:
- [AI_PROMPT.md](AI_PROMPT.md) for ESP-IDF C/C++.
- [RUST_ESP_HAL_PROMPT.md](RUST_ESP_HAL_PROMPT.md) for Rust ESP-HAL.

Attach [PROJECT_CONTRACT_TEMPLATE.md](PROJECT_CONTRACT_TEMPLATE.md) when board wiring, memory, or external hardware details matter.

## Example 1 — ESP-IDF Wi-Fi environment scanner

~~~text
Ben ESP Native kullanıyorum. ESP-IDF 6.1.1 ve ESP32-S3 için Wi-Fi çevre tarama uygulaması yaz.

İşlevler:
- Yakındaki erişim noktalarını belirli aralıklarla tara.
- SSID, BSSID, kanal, RSSI ve güvenlik türünü göster.
- Son tarama sonuçlarını güvenli biçimde güncelle.
- Sonuçları ESP-IDF log sistemiyle seri monitöre yazdır.
- Tarama hatalarında kontrollü toparlanma uygula; gereksiz reset döngüsü oluşturma.
- Tarama listesi ve bellek kullanımına üst sınır koy.

Donanım:
- Hedef ESP32-S3.
- Harici sensör yok.
- GPIO veya kart özelliği uydurma.

Eksiksiz ESP-IDF proje ağacını, tüm C/CMake dosyalarını, gerekli sdkconfig ayarlarını, ESP Native kullanım adımlarını ve beklenen seri monitör çıktısını ver. Wi-Fi API'lerini ESP-IDF 6.1.1'e göre doğrula.
~~~

## Example 2 — ESP-IDF I2C sensor monitor

~~~text
ESP Native ile ESP32-C3 üzerinde ESP-IDF 6.1.1 tabanlı I2C sensör izleme firmware'i oluştur.

Sensör: [tam model ve veri sayfası]
I2C adresi: [doğrulanmış adres]
SDA: [kart şemasıyla doğrulanmış GPIO]
SCL: [kart şemasıyla doğrulanmış GPIO]
Ölçüm periyodu: 1000 ms

İstekler:
- I2C bus ve sensör başlatmasını ayrı modüllerde tut.
- Sensör kimliği kontrolü varsa uygula.
- Ölçüm hatalarını logla ve sınırlı yeniden deneme uygula.
- Ham değerleri ve dönüştürülmüş birimleri yazdır.
- Sensör yokken kontrolsüz reset döngüsüne girme.

Tam proje dosyalarını ve CMake bağımlılıklarını üret. GPIO bilgileri doğrulanmadıysa pin uydurma.
~~~

## Example 3 — ESP-IDF UART protocol bridge

~~~text
ESP Native / ESP-IDF 6.1.1 ile ESP32-S3 için UART protokol köprüsü yaz.

İşlevler:
- RX verisini bounded ring buffer veya uygun ESP-IDF mekanizmasıyla al.
- Çerçeve biçimi: [header][length][payload][checksum].
- Paket uzunluğu doğrulaması ve checksum kontrolü yap.
- Eksik veya bozuk pakette parser durumunu kontrollü sıfırla.
- RX ve TX görevlerini birbirinden ayır.
- Taşma, timeout ve hatalı çerçeveler için sayaç/log üret.

UART portu, pinler ve baud rate: [kart verisiyle doğrulanmış değerler]

Tam ESP-IDF projesi, tüm dosyalar, CMake ayarları ve seri monitör test senaryolarını ver.
~~~

## Example 4 — Rust ESP-HAL Embassy sensor node

~~~text
ESP Native kullanıyorum. ESP32-S3 için Rust ESP-HAL tabanlı Embassy async sensör düğümü oluştur.

Proje:
- Framework: ESP-HAL
- Target: ESP32-S3
- Runtime: Embassy async
- Rust toolchain: Espressif esp toolchain
- Generator: esp-generate

İşlevler:
- [Sensör modeli] üzerinden [I2C/SPI] ile ölçüm al.
- Ölçümü [periyot] aralığında güncelle.
- Async task'ları görevlerine göre ayır; blocking çağrıları executor içinde çalıştırma.
- Sensör hatalarında Result tabanlı hata yönetimi ve sınırlı retry/backoff uygula.
- Loglarda gizli veri gösterme.

Donanım:
- SDA/SCL veya SPI pinleri: [şemayla doğrulanmış değerler]
- Besleme/logic voltage: [veri sayfasıyla doğrulanmış değerler]
- Kart/module revision: [tam model]

esp-generate tarafından üretilen uyumlu crate sürümlerini koru. Cargo.toml, Cargo.lock, target/linker yapılandırmasını gereksiz yere değiştirme. Tam Rust proje ağacını, dosya içeriklerini, Cargo bağımlılıklarını, ESP Native Build/Flash/Monitor adımlarını ve test planını ver. Donanım pinlerini tahmin etme.
~~~

## Example 5 — Rust bare-metal LED controller

~~~text
ESP Native ve Rust ESP-HAL ile ESP32-C3 için bare-metal LED durum uygulaması oluştur.

Durumlar:
- Başlangıç: [istenen LED davranışı].
- Çalışma: [istenen LED davranışı].
- Hata: [istenen LED davranışı].

LED GPIO numarası henüz doğrulanmadı. Önce kart şemasına göre kullanılabilir pini belirle; pin tahmin ederek kodlama.

Gereksinimler:
- Generated ESP-HAL template ve crate sürümlerini koru.
- Kaynak kodunu küçük ve tek sorumluluklu fonksiyonlara ayır.
- Gereksiz heap allocation yapma.
- GPIO polarity ve akım sınırlama gereksinimlerini açıkla.
- Cargo build ve ESP Native flash/monitor doğrulamasını tarif et.
~~~

## Prompt quality checklist

A useful request contains the framework, language, chip target, exact board/module, selected runtime, external device model, confirmed wiring, expected behavior, timing, error handling, and deliverables.

Unknown hardware facts must stay unknown. The assistant must not fabricate pin numbers, memory capacity, peripheral availability, or crate APIs.
