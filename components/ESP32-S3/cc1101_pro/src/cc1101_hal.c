/*
 * cc1101_hal.c - ESP32-S3 SPI2 (FSPI/IOMUX) hibrit polling+DMA HAL,
 * golge register onbellegi, Core 1 kesme izolasyonu, guvenli reset.
 *
 * - Tekil (<=4 byte) islemler: spi_device_polling_transmit, 10 MHz
 * - Burst (>4 byte) islemler: SPI_DMA_CH_AUTO + queue/get_result, 6.5 MHz
 * - SPI bus ISR: isr_cpu_id = ESP_INTR_CPU_AFFINITY_1 (Core 1)
 * - GDO0/GDO2 ISR servisi Core 1'e sabitlenmis gorevden kurulur
 * - Tum ISR'ler ve ISR'den cagrilan yardimcilar IRAM_ATTR
 */
#include <string.h>

#include "cc1101_pro.h"
#include "esp_timer.h"
#include "esp_rom_sys.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

/* Tek statik cihaz ornegi: runtime malloc yok, DMA tamponlari iceride. */
static DMA_ATTR cc1101_dev_t s_dev;

/* ------------------------------------------------------------------ */
/* Kilit                                                               */
/* ------------------------------------------------------------------ */
void cc1101_lock(cc1101_dev_t *dev)
{
    (void)xSemaphoreTake(dev->lock, portMAX_DELAY);
}

void cc1101_unlock(cc1101_dev_t *dev)
{
    (void)xSemaphoreGive(dev->lock);
}

cc1101_err_t cc1101_err_from_esp(esp_err_t err)
{
    if (err == ESP_OK) {
        return CC1101_OK;
    }
    if (err == ESP_ERR_TIMEOUT) {
        return CC1101_ERR_TIMEOUT;
    }
    if (err == ESP_ERR_INVALID_ARG) {
        return CC1101_ERR_INVALID_ARG;
    }
    if (err == ESP_ERR_INVALID_STATE) {
        return CC1101_ERR_INVALID_STATE;
    }
    return CC1101_ERR_SPI;
}

/* ------------------------------------------------------------------ */
/* Cekirdek SPI transferi: header + n byte, full-duplex.               */
/* rx_dma[0] her zaman CC1101 durum byte'ini icerir.                   */
/* Caller kilidi tutar; DMA tamponlari yalnizca kilit altinda kullanilir. */
/* ------------------------------------------------------------------ */
esp_err_t cc1101_hal_xfer(cc1101_dev_t *dev, uint8_t header,
                          const uint8_t *tx, uint8_t *rx, size_t n)
{
    if (n > CC1101_MAX_BURST) {
        return ESP_ERR_INVALID_ARG;
    }

    dev->tx_dma[0] = header;
    if (n > 0) {
        if (tx != NULL) {
            memcpy(&dev->tx_dma[1], tx, n);
        } else {
            memset(&dev->tx_dma[1], 0, n);
        }
    }
    memset(dev->rx_dma, 0, n + 1);

    spi_transaction_t t = {
        .flags = 0,
        .length = (n + 1) * 8,
        .rxlength = (n + 1) * 8,
        .tx_buffer = dev->tx_dma,
        .rx_buffer = dev->rx_dma,
        .user = NULL,
    };

    esp_err_t err;
    if (n <= CC1101_POLLING_MAX_LEN) {
        err = spi_device_polling_transmit(dev->spi_fast, &t);
    } else {
        err = spi_device_queue_trans(dev->spi_burst, &t, portMAX_DELAY);
        if (err == ESP_OK) {
            spi_transaction_t *done = NULL;
            err = spi_device_get_trans_result(dev->spi_burst, &done,
                                              portMAX_DELAY);
        }
    }

    if (err == ESP_OK && rx != NULL && n > 0) {
        memcpy(rx, &dev->rx_dma[1], n);
    }
    return err;
}

/* ------------------------------------------------------------------ */
/* Golge onbellek yardimcilari                                         */
/* ------------------------------------------------------------------ */
static inline void shadow_set(cc1101_dev_t *dev, uint8_t reg, uint8_t val)
{
    if (reg < CC1101_NUM_CONFIG_REGS) {
        dev->shadow_regs[reg] = val;
        dev->valid_mask |= (uint64_t)1 << reg;
    }
}

static inline bool shadow_get(cc1101_dev_t *dev, uint8_t reg, uint8_t *val)
{
    if (reg < CC1101_NUM_CONFIG_REGS &&
        (dev->valid_mask & ((uint64_t)1 << reg)) != 0) {
        *val = dev->shadow_regs[reg];
        return true;
    }
    return false;
}

/* ------------------------------------------------------------------ */
/* Register / strobe / FIFO erisimi (kilitli cagrilir)                 */
/* ------------------------------------------------------------------ */
esp_err_t cc1101_hal_write_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t val)
{
    if (reg > CC1101_REG_TEST0) {
        return ESP_ERR_INVALID_ARG;
    }
    uint8_t cached;
    if (shadow_get(dev, reg, &cached) && cached == val) {
        return ESP_OK; /* Deger degismedi: gereksiz SPI yazma yok */
    }
    esp_err_t err = cc1101_hal_xfer(dev, reg | CC1101_SPI_WRITE_BIT,
                                    &val, NULL, 1);
    if (err == ESP_OK) {
        shadow_set(dev, reg, val);
    }
    return err;
}

esp_err_t cc1101_hal_read_reg_hw(cc1101_dev_t *dev, uint8_t reg, uint8_t *val)
{
    if (reg > CC1101_REG_TEST0 || val == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    esp_err_t err = cc1101_hal_xfer(dev, reg | CC1101_SPI_READ_BIT,
                                    NULL, val, 1);
    if (err == ESP_OK) {
        shadow_set(dev, reg, *val);
    }
    return err;
}

esp_err_t cc1101_hal_read_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t *val)
{
    if (val == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    if (shadow_get(dev, reg, val)) {
        return ESP_OK; /* O(1) RAM okuma */
    }
    return cc1101_hal_read_reg_hw(dev, reg, val);
}

esp_err_t cc1101_hal_write_burst(cc1101_dev_t *dev, uint8_t reg,
                                 const uint8_t *data, size_t len)
{
    if (data == NULL || len == 0 || len > CC1101_MAX_BURST) {
        return ESP_ERR_INVALID_ARG;
    }
    esp_err_t err = cc1101_hal_xfer(dev, reg | CC1101_SPI_BURST_BIT,
                                    data, NULL, len);
    if (err == ESP_OK && reg < CC1101_NUM_CONFIG_REGS) {
        for (size_t i = 0; i < len && (reg + i) < CC1101_NUM_CONFIG_REGS; i++) {
            shadow_set(dev, (uint8_t)(reg + i), data[i]);
        }
    }
    return err;
}

esp_err_t cc1101_hal_read_burst(cc1101_dev_t *dev, uint8_t reg,
                                uint8_t *data, size_t len)
{
    if (data == NULL || len == 0 || len > CC1101_MAX_BURST) {
        return ESP_ERR_INVALID_ARG;
    }
    esp_err_t err = cc1101_hal_xfer(dev,
                                    reg | CC1101_SPI_READ_BIT | CC1101_SPI_BURST_BIT,
                                    NULL, data, len);
    if (err == ESP_OK && reg < CC1101_NUM_CONFIG_REGS) {
        for (size_t i = 0; i < len && (reg + i) < CC1101_NUM_CONFIG_REGS; i++) {
            shadow_set(dev, (uint8_t)(reg + i), data[i]);
        }
    }
    return err;
}

esp_err_t cc1101_hal_strobe(cc1101_dev_t *dev, uint8_t cmd, uint8_t *status)
{
    esp_err_t err = cc1101_hal_xfer(dev, cmd, NULL, NULL, 0);
    if (err == ESP_OK && status != NULL) {
        *status = dev->rx_dma[0];
    }
    return err;
}

esp_err_t cc1101_hal_read_status(cc1101_dev_t *dev, uint8_t sreg, uint8_t *val)
{
    if (sreg < CC1101_SREG_PARTNUM || sreg > CC1101_SREG_RCCTRL0_STATUS ||
        val == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    return cc1101_hal_xfer(dev,
                           sreg | CC1101_SPI_READ_BIT | CC1101_SPI_BURST_BIT,
                           NULL, val, 1);
}

esp_err_t cc1101_hal_write_fifo(cc1101_dev_t *dev, const uint8_t *data, size_t len)
{
    return cc1101_hal_write_burst(dev, CC1101_REG_FIFO, data, len);
}

esp_err_t cc1101_hal_read_fifo(cc1101_dev_t *dev, uint8_t *data, size_t len)
{
    return cc1101_hal_read_burst(dev, CC1101_REG_FIFO, data, len);
}

esp_err_t cc1101_hal_write_patable(cc1101_dev_t *dev, const uint8_t *data, size_t len)
{
    if (len > 8) {
        return ESP_ERR_INVALID_ARG;
    }
    return cc1101_hal_xfer(dev,
                           CC1101_REG_PATABLE | CC1101_SPI_BURST_BIT,
                           data, NULL, len);
}

/* ------------------------------------------------------------------ */
/* MISO / CHIP_RDYn hazirlik kontrolu                                  */
/* ------------------------------------------------------------------ */
esp_err_t cc1101_hal_wait_ready(cc1101_dev_t *dev, uint32_t timeout_us)
{
    int64_t deadline = esp_timer_get_time() + (int64_t)timeout_us;
    uint8_t status = 0xFF;
    do {
        esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SNOP, &status);
        if (err != ESP_OK) {
            return err;
        }
        if ((status & CC1101_STATUS_CHIP_RDYn) == 0) {
            return ESP_OK;
        }
    } while (esp_timer_get_time() < deadline);
    return ESP_ERR_TIMEOUT;
}

/*
 * CS'yi aktif tutup MISO pininin LOW olmasini dogrudan GPIO'dan dogrular.
 * SRES sonrasi chip MISO'yu birakana kadar SPI islemi baslatilmamalidir.
 */
static esp_err_t hal_check_miso_low(cc1101_dev_t *dev)
{
    esp_err_t err = spi_device_acquire_bus(dev->spi_fast, portMAX_DELAY);
    if (err != ESP_OK) {
        return err;
    }

    spi_transaction_t t = {
        .flags = SPI_TRANS_CS_KEEP_ACTIVE,
        .length = 8,
        .rxlength = 8,
        .tx_buffer = dev->tx_dma,
        .rx_buffer = dev->rx_dma,
        .user = NULL,
    };
    dev->tx_dma[0] = CC1101_STROBE_SNOP;
    err = spi_device_polling_transmit(dev->spi_fast, &t);

    if (err == ESP_OK) {
        int64_t deadline = esp_timer_get_time() + 10000; /* 10 ms koruma */
        while (gpio_get_level(dev->pin_miso) != 0) {
            if (esp_timer_get_time() >= deadline) {
                err = ESP_ERR_TIMEOUT;
                break;
            }
        }
    }

    /* CS'yi birak: keep-active bayragi olmadan son islem */
    dev->tx_dma[0] = CC1101_STROBE_SNOP;
    t.flags = 0;
    esp_err_t rel_err = spi_device_polling_transmit(dev->spi_fast, &t);
    spi_device_release_bus(dev->spi_fast);
    return (err != ESP_OK) ? err : rel_err;
}

esp_err_t cc1101_hal_reset(cc1101_dev_t *dev)
{
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SRES, NULL);
    if (err != ESP_OK) {
        return err;
    }
    err = hal_check_miso_low(dev);
    if (err != ESP_OK) {
        return err;
    }
    err = cc1101_hal_wait_ready(dev, 10000);
    if (err == ESP_OK) {
        dev->valid_mask = 0; /* Tum golge kayitlar gecersiz */
        memset(dev->shadow_regs, 0, sizeof(dev->shadow_regs));
    }
    return err;
}

/* ------------------------------------------------------------------ */
/* Core 1'e sabitlenmis GDO ISR'leri (IRAM)                            */
/* ------------------------------------------------------------------ */
static void IRAM_ATTR gdo0_isr(void *arg)
{
    cc1101_dev_t *dev = (cc1101_dev_t *)arg;
    int level = gpio_get_level(dev->pin_gdo0);
    int64_t now = esp_timer_get_time();

    if (dev->ook_active && !dev->ook_done) {
        if (dev->ook_started) {
            int64_t delta = now - dev->ook_last_us;
            if (delta >= (int64_t)dev->ook_gap_us) {
                dev->ook_done = true; /* Sessizlik: yakalama tamamlandi */
            } else if (dev->ook_count < dev->ook_max) {
                dev->ook_buf[dev->ook_count] = dev->ook_last_level
                    ? (int32_t)delta : -(int32_t)delta;
                dev->ook_count++;
                if (dev->ook_count == dev->ook_max) {
                    dev->ook_done = true;
                }
            } else {
                dev->ook_done = true;
            }
        }
        dev->ook_started = true;
        dev->ook_last_level = level;
        dev->ook_last_us = now;
    }

    dev->gdo0_events++;
    BaseType_t hp = pdFALSE;
    (void)xSemaphoreGiveFromISR(dev->gdo0_sem, &hp);
    if (hp == pdTRUE) {
        portYIELD_FROM_ISR();
    }
}

static void IRAM_ATTR gdo2_isr(void *arg)
{
    cc1101_dev_t *dev = (cc1101_dev_t *)arg;
    dev->gdo2_events++;
    BaseType_t hp = pdFALSE;
    (void)xSemaphoreGiveFromISR(dev->gdo2_sem, &hp);
    if (hp == pdTRUE) {
        portYIELD_FROM_ISR();
    }
}

esp_err_t cc1101_hal_gdo0_detach(cc1101_dev_t *dev)
{
    return gpio_isr_handler_remove(dev->pin_gdo0);
}

esp_err_t cc1101_hal_gdo0_attach(cc1101_dev_t *dev)
{
    return gpio_isr_handler_add(dev->pin_gdo0, gdo0_isr, dev);
}

/*
 * GPIO ISR servisi, cagiran cekirdege kurulur. Core 1'e sabitlemek icin
 * kurulumu Core 1'e pinlenmis statik bir gorevde yapariz.
 */
static void isr_install_task(void *arg)
{
    cc1101_dev_t *dev = (cc1101_dev_t *)arg;
    esp_err_t err = gpio_install_isr_service(ESP_INTR_FLAG_IRAM |
                                             ESP_INTR_FLAG_LEVEL3);
    if (err == ESP_ERR_INVALID_STATE) {
        err = ESP_OK; /* Servis zaten kurulu (uygulama tarafindan) */
    }
    if (err == ESP_OK) {
        gpio_config_t gdo_cfg = {
            .pin_bit_mask = (1ULL << dev->pin_gdo0) | (1ULL << dev->pin_gdo2),
            .mode = GPIO_MODE_INPUT,
            .pull_up_en = GPIO_PULLUP_DISABLE,
            .pull_down_en = GPIO_PULLDOWN_DISABLE,
            .intr_type = GPIO_INTR_ANYEDGE,
        };
        err = gpio_config(&gdo_cfg);
    }
    if (err == ESP_OK) {
        err = gpio_isr_handler_add(dev->pin_gdo0, gdo0_isr, dev);
    }
    if (err == ESP_OK) {
        err = gpio_isr_handler_add(dev->pin_gdo2, gdo2_isr, dev);
    }
    dev->install_result = err;
    (void)xSemaphoreGive(dev->init_sem);
    vTaskDelete(NULL);
}

/* ------------------------------------------------------------------ */
/* Baslatma / kapatma                                                  */
/* ------------------------------------------------------------------ */
static spi_device_handle_t add_spi_device(cc1101_dev_t *dev, int clock_hz,
                                          int queue_size)
{
    spi_device_interface_config_t dcfg = {
        .command_bits = 0,
        .address_bits = 0,
        .dummy_bits = 0,
        .mode = 0,
        .clock_source = SPI_CLK_SRC_DEFAULT,
        .duty_cycle_pos = 0,
        .cs_ena_pretrans = 0,
        .cs_ena_posttrans = 2,
        .clock_speed_hz = clock_hz,
        .input_delay_ns = 0,
        .spics_io_num = dev->pin_cs,
        .flags = 0, /* Full-duplex: durum byte'i header ile birlikte alinir */
        .queue_size = queue_size,
        .pre_cb = NULL,
        .post_cb = NULL,
    };
    spi_device_handle_t handle = NULL;
    esp_err_t err = spi_bus_add_device(dev->host, &dcfg, &handle);
    return (err == ESP_OK) ? handle : NULL;
}

static void hal_spi_cleanup(cc1101_dev_t *dev)
{
    if (dev->spi_fast != NULL) {
        (void)spi_bus_remove_device(dev->spi_fast);
        dev->spi_fast = NULL;
    }
    if (dev->spi_burst != NULL) {
        (void)spi_bus_remove_device(dev->spi_burst);
        dev->spi_burst = NULL;
    }
    (void)spi_bus_free(dev->host);
}

cc1101_err_t cc1101_init(const cc1101_config_t *cfg, cc1101_dev_t **out_dev)
{
    if (cfg == NULL || out_dev == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }
    if (cfg->pin_mosi < 0 || cfg->pin_miso < 0 || cfg->pin_sclk < 0 ||
        cfg->pin_cs < 0 || cfg->pin_gdo0 < 0 || cfg->pin_gdo2 < 0) {
        return CC1101_ERR_INVALID_ARG;
    }
    if (s_dev.initialized) {
        return CC1101_ERR_INVALID_STATE;
    }

    cc1101_dev_t *dev = &s_dev;
    memset(dev, 0, sizeof(*dev));
    dev->pin_mosi = cfg->pin_mosi;
    dev->pin_miso = cfg->pin_miso;
    dev->pin_sclk = cfg->pin_sclk;
    dev->pin_cs = cfg->pin_cs;
    dev->pin_gdo0 = cfg->pin_gdo0;
    dev->pin_gdo2 = cfg->pin_gdo2;
    dev->host = cfg->host;
    dev->crystal_hz = (cfg->crystal_hz != 0) ? cfg->crystal_hz
                                             : CC1101_XTAL_HZ_DEFAULT;
    dev->preset = -1;
    dev->tx_power_dbm = 10;

    dev->lock = xSemaphoreCreateMutexStatic(&dev->lock_buf);
    dev->gdo0_sem = xSemaphoreCreateBinaryStatic(&dev->gdo0_sem_buf);
    dev->gdo2_sem = xSemaphoreCreateBinaryStatic(&dev->gdo2_sem_buf);
    dev->init_sem = xSemaphoreCreateBinaryStatic(&dev->init_sem_buf);
    if (dev->lock == NULL || dev->gdo0_sem == NULL ||
        dev->gdo2_sem == NULL || dev->init_sem == NULL) {
        return CC1101_ERR_SPI;
    }

    bool iomux = (dev->pin_mosi == CC1101_PIN_IOMUX_MOSI) &&
                 (dev->pin_miso == CC1101_PIN_IOMUX_MISO) &&
                 (dev->pin_sclk == CC1101_PIN_IOMUX_SCLK) &&
                 (dev->pin_cs == CC1101_PIN_IOMUX_CS);

    spi_bus_config_t bcfg = {
        .mosi_io_num = dev->pin_mosi,
        .miso_io_num = dev->pin_miso,
        .sclk_io_num = dev->pin_sclk,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .data4_io_num = -1,
        .data5_io_num = -1,
        .data6_io_num = -1,
        .data7_io_num = -1,
        .max_transfer_sz = 1024,
        .flags = SPICOMMON_BUSFLAG_MASTER |
                 (iomux ? SPICOMMON_BUSFLAG_IOMUX_PINS : 0),
        .isr_cpu_id = ESP_INTR_CPU_AFFINITY_1, /* SPI ISR Core 1 */
        .intr_flags = ESP_INTR_FLAG_IRAM,
    };
    esp_err_t err = spi_bus_initialize(dev->host, &bcfg, SPI_DMA_CH_AUTO);
    if (err != ESP_OK) {
        return cc1101_err_from_esp(err);
    }

    dev->spi_fast = add_spi_device(dev, CC1101_SPI_SINGLE_HZ, 1);
    dev->spi_burst = add_spi_device(dev, CC1101_SPI_BURST_HZ, 4);
    if (dev->spi_fast == NULL || dev->spi_burst == NULL) {
        hal_spi_cleanup(dev);
        return CC1101_ERR_SPI;
    }

    cc1101_lock(dev);

    /* Guvenli reset + MISO LOW dogrulamasi */
    err = cc1101_hal_reset(dev);
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        hal_spi_cleanup(dev);
        return CC1101_ERR_NO_DEVICE;
    }

    /* Fiziksel saglik: PARTNUM=0x00, VERSION=0x14 (veya eski 0x04) */
    uint8_t partnum = 0xFF;
    uint8_t version = 0xFF;
    err = cc1101_hal_read_status(dev, CC1101_SREG_PARTNUM, &partnum);
    if (err == ESP_OK) {
        err = cc1101_hal_read_status(dev, CC1101_SREG_VERSION, &version);
    }
    if (err != ESP_OK || partnum != 0x00 ||
        (version != 0x14 && version != 0x04)) {
        cc1101_unlock(dev);
        hal_spi_cleanup(dev);
        return CC1101_ERR_NO_DEVICE;
    }

    /* GDO varsayilanlari: GDO0 paket IRQ, GDO1/GDO2 uc durumlu */
    err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_PKT_SYNC);
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG1, CC1101_IOCFG_HIGHZ);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG2, CC1101_IOCFG_HIGHZ);
    }
    cc1101_unlock(dev);
    if (err != ESP_OK) {
        hal_spi_cleanup(dev);
        return cc1101_err_from_esp(err);
    }

    /* GDO ISR servisini Core 1'e sabitlenmis gorevde kur */
    TaskHandle_t task = xTaskCreateStaticPinnedToCore(
        isr_install_task, "cc1101_isr_init",
        sizeof(dev->install_task_stack) / sizeof(dev->install_task_stack[0]),
        dev, 5, dev->install_task_stack, &dev->install_task_buf, 1);
    if (task == NULL) {
        hal_spi_cleanup(dev);
        return CC1101_ERR_SPI;
    }
    if (xSemaphoreTake(dev->init_sem, pdMS_TO_TICKS(2000)) != pdTRUE ||
        dev->install_result != ESP_OK) {
        hal_spi_cleanup(dev);
        return CC1101_ERR_SPI;
    }

    dev->initialized = true;
    *out_dev = dev;
    return CC1101_OK;
}

cc1101_err_t cc1101_deinit(cc1101_dev_t *dev)
{
    if (dev == NULL || !dev->initialized) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    dev->ook_active = false;
    (void)gpio_isr_handler_remove(dev->pin_gdo0);
    (void)gpio_isr_handler_remove(dev->pin_gdo2);
    if (dev->ook_timer != NULL) {
        (void)gptimer_disable(dev->ook_timer);
        (void)gptimer_del_timer(dev->ook_timer);
        dev->ook_timer = NULL;
    }
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SPWD, NULL);
    if (dev->spi_fast != NULL) {
        (void)spi_bus_remove_device(dev->spi_fast);
        dev->spi_fast = NULL;
    }
    if (dev->spi_burst != NULL) {
        (void)spi_bus_remove_device(dev->spi_burst);
        dev->spi_burst = NULL;
    }
    (void)spi_bus_free(dev->host);
    dev->initialized = false;
    cc1101_unlock(dev);
    return CC1101_OK;
}

/* ------------------------------------------------------------------ */
/* Kilitli public sarmalayicilar                                       */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_reset(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_reset(dev);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_get_partnum(cc1101_dev_t *dev, uint8_t *partnum)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_PARTNUM, partnum);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_get_version(cc1101_dev_t *dev, uint8_t *version)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_VERSION, version);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_write_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t val)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_write_reg(dev, reg, val);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_read_reg(cc1101_dev_t *dev, uint8_t reg, uint8_t *val)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_read_reg(dev, reg, val);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_read_reg_hw(cc1101_dev_t *dev, uint8_t reg, uint8_t *val)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_read_reg_hw(dev, reg, val);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_write_burst(cc1101_dev_t *dev, uint8_t reg,
                                const uint8_t *data, size_t len)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_write_burst(dev, reg, data, len);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_read_burst(cc1101_dev_t *dev, uint8_t reg,
                               uint8_t *data, size_t len)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_read_burst(dev, reg, data, len);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_strobe(cc1101_dev_t *dev, uint8_t cmd, uint8_t *status)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, cmd, status);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_read_status(cc1101_dev_t *dev, uint8_t sreg, uint8_t *val)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_read_status(dev, sreg, val);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}
