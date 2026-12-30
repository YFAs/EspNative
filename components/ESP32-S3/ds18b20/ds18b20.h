/**
 * @file ds18b20.h
 * @brief Endüstriyel sınıf DS18B20 1-Wire sürücüsü (ESP-IDF v6.1.1, RMT tabanlı)
 *
 * Tüm 1-Wire işlemleri RMT TX/RX donanımı üzerinden yürütülür.
 * Bit-banging, ets_delay_us, portENTER_CRITICAL kullanılmaz.
 */

#ifndef DS18B20_H
#define DS18B20_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include "esp_err.h"
#include "driver/gpio.h"
#include "driver/rmt_tx.h"
#include "driver/rmt_rx.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

#ifdef __cplusplus
extern "C" {
#endif

/* ── Hata Kodları ─────────────────────────────────────────────────────── */
#define DS18B20_ERR_BASE                (0x10000)
#define DS18B20_ERR_NO_PRESENCE         (DS18B20_ERR_BASE + 1)   /* Sensör bağlı değil */
#define DS18B20_ERR_BUS_STUCK_LOW       (DS18B20_ERR_BASE + 2)   /* Hat kısa devre / sürekli Low */
#define DS18B20_ERR_TIMEOUT             (DS18B20_ERR_BASE + 3)   /* RMT zaman aşımı */
#define DS18B20_ERR_CRC                 (DS18B20_ERR_BASE + 4)   /* Scratchpad CRC hatası */
#define DS18B20_ERR_INVALID_ROM         (DS18B20_ERR_BASE + 5)   /* Geçersiz ROM kodu */
#define DS18B20_ERR_NO_DEVICE           (DS18B20_ERR_BASE + 6)   /* Search ROM'da cihaz bulunamadı */

/* ── Çözünürlük Seçenekleri ───────────────────────────────────────────── */
typedef enum {
    DS18B20_RES_9BIT  = 0x1F,  /* 9 bit,  93.75 ms  */
    DS18B20_RES_10BIT = 0x3F,  /* 10 bit, 187.5 ms  */
    DS18B20_RES_11BIT = 0x5F,  /* 11 bit, 375 ms    */
    DS18B20_RES_12BIT = 0x7F,  /* 12 bit, 750 ms    */
} ds18b20_resolution_t;

/* ── ROM Kodu (64-bit) ────────────────────────────────────────────────── */
typedef struct {
    uint8_t rom[8];  /* 8 byte, LSB first */
} ds18b20_rom_t;

/* ── Sürücü Yapılandırması ────────────────────────────────────────────── */
typedef struct {
    gpio_num_t  pin;                 /* 1-Wire veri hattı GPIO numarası */
    uint8_t     max_retries;         /* CRC/zamanlama hatasında otomatik retry sayısı (0 = kapalı) */
    bool        use_skip_rom;        /* true: tek sensör için SKIP ROM (0xCC) kullan */
    uint32_t    rmt_resolution_hz;   /* RMT çözünürlüğü, varsayılan 1 MHz */
} ds18b20_config_t;

/* ── Sürücü Handle'ı ──────────────────────────────────────────────────── */
typedef struct ds18b20_dev *ds18b20_handle_t;

/* ── Başlatma / Serbest Bırakma ───────────────────────────────────────── */
/**
 * @brief DS18B20 sürücüsünü başlatır. RMT TX/RX kanallarını ve GPIO'yu yapılandırır.
 * @param config  Yapılandırma yapısı
 * @param ret_handle Başarılıysa sürücü handle'ını döndürür
 * @return ESP_OK, hata kodu
 */
esp_err_t ds18b20_init(const ds18b20_config_t *config, ds18b20_handle_t *ret_handle);

/**
 * @brief Sürücüyü kapatır, RMT kanallarını ve mutex'i serbest bırakır.
 */
void ds18b20_deinit(ds18b20_handle_t handle);

/* ── Reset / Presence ─────────────────────────────────────────────────── */
/**
 * @brief 1-Wire reset darbesi gönderir ve presence darbesini dinler.
 * @return ESP_OK: sensör mevcut; DS18B20_ERR_NO_PRESENCE: sensör yok;
 *         DS18B20_ERR_BUS_STUCK_LOW: hat sürekli Low
 */
esp_err_t ds18b20_reset(ds18b20_handle_t handle);

/* ── Byte Yazma / Okuma (RMT donanımsal) ──────────────────────────────── */
/**
 * @brief Tek bir byte'ı 1-Wire hattına yazar (LSB first).
 */
esp_err_t ds18b20_write_byte(ds18b20_handle_t handle, uint8_t byte);

/**
 * @brief Tek bir byte'ı 1-Wire hattından okur (LSB first).
 */
esp_err_t ds18b20_read_byte(ds18b20_handle_t handle, uint8_t *byte);

/**
 * @brief Birden fazla byte yazar.
 */
esp_err_t ds18b20_write_bytes(ds18b20_handle_t handle, const uint8_t *data, size_t len);

/**
 * @brief Birden fazla byte okur.
 */
esp_err_t ds18b20_read_bytes(ds18b20_handle_t handle, uint8_t *data, size_t len);

/* ── SKIP ROM / MATCH ROM ─────────────────────────────────────────────── */
/**
 * @brief SKIP ROM (0xCC) komutu gönderir (tek sensörlü hatlar için).
 */
esp_err_t ds18b20_skip_rom(ds18b20_handle_t handle);

/**
 * @brief MATCH ROM (0x55) komutu ve 64-bit ROM kodu gönderir.
 */
esp_err_t ds18b20_match_rom(ds18b20_handle_t handle, const ds18b20_rom_t *rom);

/* ── Search ROM (0xF0) ────────────────────────────────────────────────── */
/**
 * @brief 1-Wire Search ROM algoritmasını başlatır.
 * @param handle Sürücü handle'ı
 * @param search_state Çağıran tarafından sağlanan arama durumu (opak, boyut: 32 byte)
 * @return ESP_OK: arama başlatıldı
 */
esp_err_t ds18b20_search_start(ds18b20_handle_t handle, void *search_state);

/**
 * @brief Search ROM algoritmasında bir sonraki cihazı bulur.
 * @param handle Sürücü handle'ı
 * @param search_state Aynı arama durumu
 * @param rom Bulunan cihazın ROM kodu (NULL ise arama bitti)
 * @return ESP_OK: cihaz bulundu; DS18B20_ERR_NO_DEVICE: başka cihaz yok
 */
esp_err_t ds18b20_search_next(ds18b20_handle_t handle, void *search_state, ds18b20_rom_t *rom);

/* ── Sıcaklık Dönüşümü (Asenkron) ─────────────────────────────────────── */
/**
 * @brief Convert T (0x44) komutunu gönderir ve hemen döner (non-blocking).
 * Dönüşüm süresi çözünürlüğe bağlıdır: 9-bit 93.75ms … 12-bit 750ms.
 */
esp_err_t ds18b20_trigger_conversion(ds18b20_handle_t handle, const ds18b20_rom_t *rom);

/**
 * @brief Scratchpad'i okur, CRC doğrular ve sıcaklığı °C olarak döndürür.
 * Dönüşümün tamamlanmış olması beklenir (trigger_conversion'dan sonra yeterli süre geçmiş olmalı).
 */
esp_err_t ds18b20_read_temperature(ds18b20_handle_t handle, const ds18b20_rom_t *rom, float *temp_c);

/**
 * @brief Read Time Slot polling ile dönüşüm bitişini yoklar (opsiyonel).
 * @return ESP_OK: dönüşüm tamamlandı; DS18B20_ERR_TIMEOUT: hâlâ devam ediyor
 */
esp_err_t ds18b20_poll_conversion_done(ds18b20_handle_t handle, const ds18b20_rom_t *rom);

/* ── Konfigürasyon (TH, TL, Çözünürlük) ───────────────────────────────── */
/**
 * @brief Scratchpad'deki TH, TL ve çözünürlük bitlerini ayarlar.
 * @param th Alarm üst eşiği (int8_t, °C)
 * @param tl Alarm alt eşiği (int8_t, °C)
 * @param res Çözünürlük
 */
esp_err_t ds18b20_set_config(ds18b20_handle_t handle, const ds18b20_rom_t *rom,
                             int8_t th, int8_t tl, ds18b20_resolution_t res);

/**
 * @brief Scratchpad'i EEPROM'a kopyalar (Copy Scratchpad 0x48).
 */
esp_err_t ds18b20_copy_scratchpad(ds18b20_handle_t handle, const ds18b20_rom_t *rom);

/* ── Parazit Güç Tespiti ──────────────────────────────────────────────── */
/**
 * @brief READ POWER SUPPLY (0xB4) komutu ile parazit güç tespiti yapar.
 * @param parasite true: parazit güç, false: harici güç
 */
esp_err_t ds18b20_read_power_supply(ds18b20_handle_t handle, const ds18b20_rom_t *rom, bool *parasite);

/* ── CRC-8 (Dallas/Maxim) ─────────────────────────────────────────────── */
/**
 * @brief 256 elemanlı LUT tabanlı Dallas/Maxim CRC-8 hesaplar.
 */
uint8_t ds18b20_crc8(const uint8_t *data, size_t len);

#ifdef __cplusplus
}
#endif

#endif /* DS18B20_H */