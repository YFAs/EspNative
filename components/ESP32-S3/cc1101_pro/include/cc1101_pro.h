/*
 * cc1101_pro.h - ESP32-S3 / ESP-IDF v6.1.1 icin CC1101 433 MHz pro surucu API
 *
 * - SPI2 (FSPI) IOMUX, tekil islem 10 MHz polling, burst 6.5 MHz DMA
 * - SPI ve GDO kesmeleri Core 1'e sabitlenir (Core 0 Wi-Fi/BLE'ye ayrilir)
 * - Sifir kayan nokta: tum RF matematigi uint64_t / bit kaydirma
 * - Dinamik malloc yok: tek statik cihaz ornegi, DMA hizali statik tamponlar
 * - Tum ISR'ler IRAM_ATTR
 */
#ifndef CC1101_PRO_H
#define CC1101_PRO_H

#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>

#include "esp_err.h"
#include "esp_attr.h"
#include "driver/spi_master.h"
#include "driver/gpio.h"
#include "driver/gptimer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#include "cc1101_regs.h"

#ifdef __cplusplus
extern "C" {
#endif

/* ------------------------------------------------------------------ */
/* Sabitler                                                            */
/* ------------------------------------------------------------------ */
#define CC1101_XTAL_HZ_DEFAULT      26000000u  /* Modul uzerindeki 26 MHz kristal */
#define CC1101_FREQ_HZ_DEFAULT      433920000u /* 433.92 MHz ISM merkezi          */
#define CC1101_SPI_SINGLE_HZ        10000000   /* Tekil register/strobe: 10 MHz   */
#define CC1101_SPI_BURST_HZ         6500000    /* Burst/FIFO: 6.5 MHz (datasheet) */
#define CC1101_MAX_BURST            64u        /* FIFO boyutu                     */
#define CC1101_DMA_BUF_SIZE         68u        /* 64 + header, 4 byte hizali      */
#define CC1101_POLLING_MAX_LEN      4u         /* <=4 byte polling, >4 byte DMA   */

/* ESP32-S3 SPI2 (FSPI) IOMUX varsayilan pinleri */
#define CC1101_PIN_IOMUX_MOSI       11
#define CC1101_PIN_IOMUX_MISO       13
#define CC1101_PIN_IOMUX_SCLK       12
#define CC1101_PIN_IOMUX_CS         10
#define CC1101_PIN_DEFAULT_GDO0     4
#define CC1101_PIN_DEFAULT_GDO2     5

/* ------------------------------------------------------------------ */
/* Hata kodlari                                                        */
/* ------------------------------------------------------------------ */
typedef enum {
    CC1101_OK = 0,
    CC1101_ERR_INVALID_ARG,        /* Gecersiz parametre / pin / aralik     */
    CC1101_ERR_INVALID_STATE,      /* Islem mevcut durumla uyumsuz          */
    CC1101_ERR_SPI,                /* SPI bus / transfer hatasi             */
    CC1101_ERR_TIMEOUT,            /* Zaman asimi                           */
    CC1101_ERR_NO_DEVICE,          /* PARTNUM/VERSION dogrulamasi basarisiz */
    CC1101_ERR_CHANNEL_BUSY,       /* Auto-CCA: kanal dolu, TX iptal        */
    CC1101_ERR_FIFO_OVERFLOW,      /* RX FIFO overflow (kurtarildi)         */
    CC1101_ERR_FIFO_UNDERFLOW,     /* TX FIFO underflow (kurtarildi)        */
    CC1101_ERR_CRC,                /* Alinan pakette CRC hatasi             */
    CC1101_ERR_BUFFER_TOO_SMALL,   /* Kullanici tamponu yetersiz            */
    CC1101_ERR_NOT_SUPPORTED       /* Bu yapilandirmada desteklenmiyor      */
} cc1101_err_t;

/* ------------------------------------------------------------------ */
/* Hazir donanim performans profilleri                                 */
/* ------------------------------------------------------------------ */
typedef enum {
    /* 1.2 kBaud 2-FSK, 58 kHz RxBW, ~-110 dBm hassasiyet, +10 dBm */
    CC1101_PRESET_LONG_RANGE_1K2 = 0,
    /* 500 kBaud MSK, 812 kHz RxBW, maksimum FIFO throughput */
    CC1101_PRESET_HIGH_SPEED_500K,
    /* 38.4 kBaud GFSK, 100 kHz RxBW, Auto-CCA aktif */
    CC1101_PRESET_BALANCED_38K4,
    /* 433.92 MHz OOK/ASK asenkron seri yakalama/replay */
    CC1101_PRESET_OOK_433_RAW,
    CC1101_PRESET_COUNT
} cc1101_preset_t;

/* Modulasyon secenekleri (MDMCFG2.MOD_FORMAT degerleri) */
typedef enum {
    CC1101_MOD_2FSK = 0,
    CC1101_MOD_GFSK = 1,
    CC1101_MOD_OOK  = 3,
    CC1101_MOD_4FSK = 4,
    CC1101_MOD_MSK  = 7
} cc1101_modulation_t;

/* ------------------------------------------------------------------ */
/* Yapilandirma                                                        */
/* ------------------------------------------------------------------ */
typedef struct {
    int pin_mosi;                  /* Onerilen: GPIO11 (IOMUX)  */
    int pin_miso;                  /* Onerilen: GPIO13 (IOMUX)  */
    int pin_sclk;                  /* Onerilen: GPIO12 (IOMUX)  */
    int pin_cs;                    /* Onerilen: GPIO10 (IOMUX)  */
    int pin_gdo0;                  /* Onerilen: GPIO4           */
    int pin_gdo2;                  /* Onerilen: GPIO5           */
    spi_host_device_t host;        /* SPI2_HOST onerilir        */
    uint32_t crystal_hz;           /* 0 => 26000000             */
} cc1101_config_t;

/* Varsayilan IOMUX yapilandirmasi (designated initializer, C11) */
#define CC1101_CONFIG_DEFAULT() {            \
    .pin_mosi   = CC1101_PIN_IOMUX_MOSI,     \
    .pin_miso   = CC1101_PIN_IOMUX_MISO,     \
    .pin_sclk   = CC1101_PIN_IOMUX_SCLK,     \
    .pin_cs     = CC1101_PIN_IOMUX_CS,       \
    .pin_gdo0   = CC1101_PIN_DEFAULT_GDO0,   \
    .pin_gdo2   = CC1101_PIN_DEFAULT_GDO2,   \
    .host       = SPI2_HOST,                 \
    .crystal_hz = CC1101_XTAL_HZ_DEFAULT     \
}

/* Spektrum tarama noktasi */
typedef struct {
    uint32_t freq_hz;              /* Olculen frekans           */
    int16_t  rssi_dbm;             /* Gercek RSSI (dBm)         */
    uint8_t  lqi;                  /* Link kalitesi (0-127)     */
    bool     carrier_sense;        /* PKTSTATUS.CS              */
} cc1101_scan_point_t;

/* ------------------------------------------------------------------ */
/* Cihaz nesnesi - tek statik ornek surucu icinde tutulur.             */
/* Kullanici bu yapiyi kendisi ayirmaz; cc1101_init isaretcisini verir.*/
/* ------------------------------------------------------------------ */
typedef struct cc1101_dev_s {
    spi_device_handle_t spi_fast;      /* 10 MHz polling cihazi   */
    spi_device_handle_t spi_burst;     /* 6.5 MHz DMA cihazi      */
    spi_host_device_t host;
    int pin_mosi, pin_miso, pin_sclk, pin_cs, pin_gdo0, pin_gdo2;
    uint32_t crystal_hz;
    bool initialized;
    int preset;                        /* Son uygulanan preset (-1: yok) */
    int8_t tx_power_dbm;               /* Son ayarlanan TX gucu          */

    /* Golge register onbellegi: 47 byte + 64-bit gecerlilik maskesi */
    uint8_t shadow_regs[CC1101_NUM_CONFIG_REGS];
    uint64_t valid_mask;

    /* Statik RTOS nesneleri (malloc yok) */
    SemaphoreHandle_t lock;
    StaticSemaphore_t lock_buf;
    SemaphoreHandle_t gdo0_sem;
    StaticSemaphore_t gdo0_sem_buf;
    SemaphoreHandle_t gdo2_sem;
    StaticSemaphore_t gdo2_sem_buf;
    SemaphoreHandle_t init_sem;
    StaticSemaphore_t init_sem_buf;
    StaticTask_t install_task_buf;
    StackType_t install_task_stack[2048];
    esp_err_t install_result;

    /* ISR tarafindan guncellenen olay sayaclari */
    volatile uint32_t gdo0_events;
    volatile uint32_t gdo2_events;

    /* OOK yakalama durumu (ISR yazar, gorev okur) */
    int32_t *ook_buf;                  /* +HIGH_us / -LOW_us dizisi */
    size_t ook_max;
    volatile size_t ook_count;
    volatile bool ook_active;
    volatile bool ook_done;
    volatile bool ook_started;
    volatile int ook_last_level;
    int64_t ook_last_us;
    uint32_t ook_gap_us;
    gptimer_handle_t ook_timer;        /* Ilk kullanimda olusturulur, saklanir */

    /* DMA hizali statik SPI tamponlari (4-byte aligned) */
    WORD_ALIGNED_ATTR uint8_t tx_dma[CC1101_DMA_BUF_SIZE];
    WORD_ALIGNED_ATTR uint8_t rx_dma[CC1101_DMA_BUF_SIZE];
} cc1101_dev_t;

/* ------------------------------------------------------------------ */
/* Cekirdek API                                                        */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_init(const cc1101_config_t *cfg, cc1101_dev_t **out_dev);
cc1101_err_t cc1101_deinit(cc1101_dev_t *dev);
cc1101_err_t cc1101_reset(cc1101_dev_t *dev);
cc1101_err_t cc1101_get_partnum(cc1101_dev_t *dev, uint8_t *partnum);
cc1101_err_t cc1101_get_version(cc1101_dev_t *dev, uint8_t *version);

/* Register erisimi (kilitli public sarmalayicilar) */
cc1101_err_t cc1101_write_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t val);
cc1101_err_t cc1101_read_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t *val);
cc1101_err_t cc1101_read_reg_hw(cc1101_dev_t *dev, uint8_t reg, uint8_t *val);
cc1101_err_t cc1101_write_burst(cc1101_dev_t *dev, uint8_t reg,
                                const uint8_t *data, size_t len);
cc1101_err_t cc1101_read_burst(cc1101_dev_t *dev, uint8_t reg,
                               uint8_t *data, size_t len);
cc1101_err_t cc1101_strobe(cc1101_dev_t *dev, uint8_t cmd, uint8_t *status);
cc1101_err_t cc1101_read_status(cc1101_dev_t *dev, uint8_t sreg, uint8_t *val);

/* RF katmani */
cc1101_err_t cc1101_apply_preset(cc1101_dev_t *dev, cc1101_preset_t preset);
cc1101_err_t cc1101_set_frequency_hz(cc1101_dev_t *dev, uint32_t freq_hz);
cc1101_err_t cc1101_get_frequency_hz(cc1101_dev_t *dev, uint32_t *freq_hz);
cc1101_err_t cc1101_set_datarate_bps(cc1101_dev_t *dev, uint32_t bps,
                                     uint32_t *actual_bps);
cc1101_err_t cc1101_set_rxbw_hz(cc1101_dev_t *dev, uint32_t bw_hz,
                                uint32_t *actual_bw_hz);
cc1101_err_t cc1101_set_deviation_hz(cc1101_dev_t *dev, uint32_t dev_hz,
                                     uint32_t *actual_dev_hz);
cc1101_err_t cc1101_set_modulation(cc1101_dev_t *dev, cc1101_modulation_t mod);
cc1101_err_t cc1101_set_tx_power_dbm(cc1101_dev_t *dev, int8_t dbm);
cc1101_err_t cc1101_set_channel(cc1101_dev_t *dev, uint8_t channel);
cc1101_err_t cc1101_set_channel_spacing_hz(cc1101_dev_t *dev, uint32_t spacing_hz);
cc1101_err_t cc1101_calibrate(cc1101_dev_t *dev);

/* Durum makinesi */
cc1101_err_t cc1101_set_rx(cc1101_dev_t *dev);
cc1101_err_t cc1101_set_tx(cc1101_dev_t *dev);
cc1101_err_t cc1101_set_idle(cc1101_dev_t *dev);
cc1101_err_t cc1101_sleep(cc1101_dev_t *dev);
cc1101_err_t cc1101_wakeup(cc1101_dev_t *dev);
cc1101_err_t cc1101_get_marcstate(cc1101_dev_t *dev, cc1101_marcstate_t *state);
cc1101_err_t cc1101_get_rssi_dbm(cc1101_dev_t *dev, int16_t *rssi_dbm);
cc1101_err_t cc1101_get_lqi(cc1101_dev_t *dev, uint8_t *lqi);
cc1101_err_t cc1101_recover(cc1101_dev_t *dev);

/* Wake-on-Radio */
cc1101_err_t cc1101_wor_start(cc1101_dev_t *dev, uint32_t interval_ms);
cc1101_err_t cc1101_wor_stop(cc1101_dev_t *dev);

/* MAC katmani */
cc1101_err_t cc1101_send_packet(cc1101_dev_t *dev, const uint8_t *data,
                                size_t len, uint32_t timeout_ms);
cc1101_err_t cc1101_recv_packet(cc1101_dev_t *dev, uint8_t *buf, size_t max_len,
                                uint32_t timeout_ms, size_t *out_len,
                                int16_t *rssi_dbm, uint8_t *lqi);
cc1101_err_t cc1101_send_stream(cc1101_dev_t *dev, const uint8_t *data,
                                size_t len, uint32_t timeout_ms);
cc1101_err_t cc1101_recv_stream(cc1101_dev_t *dev, uint8_t *buf, size_t max_len,
                                uint32_t timeout_ms, size_t *received);
cc1101_err_t cc1101_ook_capture(cc1101_dev_t *dev, int32_t *pulses, size_t max_pulses,
                                uint32_t idle_gap_us, uint32_t timeout_ms,
                                size_t *out_count);
cc1101_err_t cc1101_ook_replay(cc1101_dev_t *dev, const int32_t *pulses,
                               size_t count, uint8_t repeats);
cc1101_err_t cc1101_spectrum_scan(cc1101_dev_t *dev, uint32_t start_hz,
                                  uint32_t end_hz, uint32_t step_hz,
                                  cc1101_scan_point_t *out, size_t max_points,
                                  size_t *out_points);

/* ------------------------------------------------------------------ */
/* Dahil HAL API - kilit TUTULARAK cagrilir (surucu ici kullanim).     */
/* ------------------------------------------------------------------ */
void cc1101_lock(cc1101_dev_t *dev);
void cc1101_unlock(cc1101_dev_t *dev);
esp_err_t cc1101_hal_xfer(cc1101_dev_t *dev, uint8_t header,
                          const uint8_t *tx, uint8_t *rx, size_t n);
esp_err_t cc1101_hal_write_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t val);
esp_err_t cc1101_hal_read_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t *val);
esp_err_t cc1101_hal_read_reg_hw(cc1101_dev_t *dev, uint8_t reg, uint8_t *val);
esp_err_t cc1101_hal_write_burst(cc1101_dev_t *dev, uint8_t reg,
                                 const uint8_t *data, size_t len);
esp_err_t cc1101_hal_read_burst(cc1101_dev_t *dev, uint8_t reg,
                                uint8_t *data, size_t len);
esp_err_t cc1101_hal_strobe(cc1101_dev_t *dev, uint8_t cmd, uint8_t *status);
esp_err_t cc1101_hal_read_status(cc1101_dev_t *dev, uint8_t sreg, uint8_t *val);
esp_err_t cc1101_hal_write_fifo(cc1101_dev_t *dev, const uint8_t *data, size_t len);
esp_err_t cc1101_hal_read_fifo(cc1101_dev_t *dev, uint8_t *data, size_t len);
esp_err_t cc1101_hal_write_patable(cc1101_dev_t *dev, const uint8_t *data, size_t len);
esp_err_t cc1101_hal_wait_ready(cc1101_dev_t *dev, uint32_t timeout_us);
esp_err_t cc1101_hal_reset(cc1101_dev_t *dev);
esp_err_t cc1101_hal_gdo0_detach(cc1101_dev_t *dev);
esp_err_t cc1101_hal_gdo0_attach(cc1101_dev_t *dev);

/* Dahil yardimcilar (rf/mac paylasir) */
int16_t cc1101_rssi_raw_to_dbm(uint8_t raw);
cc1101_err_t cc1101_err_from_esp(esp_err_t err);

#ifdef __cplusplus
}
#endif

#endif /* CC1101_PRO_H */
