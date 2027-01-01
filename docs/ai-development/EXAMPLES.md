# ESP Native — Example AI requests

These examples show how to describe a firmware task so an AI assistant can start implementation without repeatedly asking how ESP Native works. Provide `AI_PROMPT.md` first. Attach a completed project contract whenever board-specific wiring or memory configuration matters.

## Example 1 — Wi-Fi environment scanner

```text
Ben ESP Native kullanıyorum. ESP-IDF 6.1.1 ve ESP32-S3 için Wi-Fi çevre tarama uygulaması yaz.

İşlevler:
- Yakındaki erişim noktalarını periyodik olarak tara.
- SSID, BSSID, kanal, RSSI ve güvenlik türünü göster.
- Son tarama sonuçlarını güvenli biçimde güncelle.
- Sonuçları ESP-IDF log sistemiyle seri monitöre yazdır.
- Tarama hatalarında uygulamayı gereksiz yere yeniden başlatma; kontrollü toparlanma uygula.
- Bellek kullanımını sınırlı tut; tarama listesi için üst sınır belirle.

Donanım:
- Hedef ESP32-S3.
- Wi-Fi anteni ve RF bağlantısı kartın üretici tasarımına uygun.
- Harici sensör yok.

Bana eksiksiz ESP-IDF proje ağacını, tüm C/CMake dosyalarını, gerekli sdkconfig varsayılanlarını, ESP Native kullanım adımlarını ve beklenen seri monitör çıktısını ver. Wi-Fi API'lerini ESP-IDF 6.1.1'e göre doğrula.
```

## Example 2 — I2C sensor monitor

```text
ESP Native ile ESP32-C3 üzerinde I2C sensör izleme firmware'i oluştur.

Sensör: [tam model ve veri sayfası]
I2C adresi: [veri sayfasıyla doğrulanmış adres]
SDA: [kart şemasıyla doğrulanmış GPIO]
SCL: [kart şemasıyla doğrulanmış GPIO]
Ölçüm periyodu: 1000 ms

İstekler:
- I2C bus ve sensör başlatmasını ayrı modüllerde tut.
- Sensör kimliği veya başlangıç kontrolü varsa uygula.
- Ölçüm hatalarını logla ve sınırlı yeniden deneme uygula.
- Ham değerleri ve dönüştürülmüş fiziksel birimleri yazdır.
- Birim dönüşümlerini ayrı ve test edilebilir fonksiyonlarda tut.
- Sensör yokken uygulama kontrolsüz biçimde reset döngüsüne girmesin.

Tam proje dosyalarını ve CMake bağımlılıklarını üret. GPIO bilgileri doğrulanmadıysa pin uydurma.
```

## Example 3 — UART protocol bridge

```text
ESP Native / ESP-IDF 6.1.1 kullanarak ESP32-S3 için UART protokol köprüsü yaz.

İşlevler:
- UART RX verisini bounded ring buffer veya uygun ESP-IDF mekanizmasıyla al.
- Çerçeve biçimi: [header][length][payload][checksum] (ayrıntılar aşağıda).
- Paket uzunluğu doğrulaması ve checksum kontrolü yap.
- Eksik veya bozuk pakette parser durumunu kontrollü biçimde sıfırla.
- RX ve TX görevlerini birbirinden ayır.
- Taşma, timeout ve hatalı çerçeveler için sayaç/log üret.

UART portu, pinler ve baud rate: [kart ve çevre cihaz verisiyle doğrulanmış değerler]

Tam ESP-IDF projesi, tüm dosyalar, CMake ayarları ve seri monitör test senaryolarını ver.
```

## Example 4 — LED status controller

```text
ESP Native ile ESP32-S3 için LED durum kontrol uygulaması oluştur.

Durumlar:
- Başlangıç: mavi LED açık, kırmızı ve yeşil kapalı.
- Wi-Fi bağlantısı: [istenen LED davranışı].
- Hata: [istenen LED davranışı].

LED GPIO numaraları henüz verilmedi. Önce kartın şemasına göre hangi pinlerin güvenle kullanılabileceğini belirt; pinleri tahmin ederek kodlama.

LED polarity (active-high/active-low) ve akım sınırlama dirençlerini de açıkla. Sonra pinler doğrulanınca tam proje dosyalarını üret.
```

## Example 5 — Persistent configuration

```text
ESP Native ve ESP-IDF 6.1.1 ile ESP32-C3 için NVS tabanlı ayar saklama modülü yaz.

Ayarlar:
- Cihaz adı
- Ölçüm periyodu
- Kullanıcı tarafından seçilen çalışma modu

Gereksinimler:
- İlk açılış varsayılanları.
- Sürüm alanı içeren yapılandırma modeli.
- Okuma/yazma hatası yönetimi.
- Gelecekteki şema değişiklikleri için kontrollü migrasyon stratejisi.
- Geçersiz veya eksik değerler için sınır doğrulaması.

NVS partition gereksinimini belirt. Gizli bilgileri seri loga yazdırma. Tam CMake ve kaynak dosyalarını ver.
```

## Prompt quality checklist

A good request contains the exact chip target, board/module, external component model, confirmed wiring, expected behavior, timing, error handling, and required output files. If a hardware fact is unknown, say it is unknown. The AI should not fill missing facts with made-up pin numbers or memory specifications.
