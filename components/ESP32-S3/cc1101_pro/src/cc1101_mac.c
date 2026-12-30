/*
 * cc1101_mac.c - Paket motoru: Auto-CCA/LBT, 64 byte ustu sonsuz paket
 * akisi (FIFO streaming), FIFO hata kurtarma, ham asenkron OOK/ASK
 * yakalama/replay ve RSSI/LQI spektrum tarayici.
 *
 * Bekleme dongulerinde vTaskDelay yok: GDO kesme semaforlari ve
 * esp_timer_get_time() tabanli sinirli polling kullanilir.
 */
#include <string.h>

#include "cc1101_pro.h"
#include "esp_timer.h"
#include "freertos/semphr.h"

/* ------------------------------------------------------------------ */
/* Dahil bekleme yardimcilari (kilit tutulurken cagrilir)              */
/* ------------------------------------------------------------------ */
static void drain_sem(SemaphoreHandle_t sem)
{
    while (xSemaphoreTake(sem, 0) == pdTRUE) {
    }
}

/* Verilen mutlak son tarihe kadar semafor bekler (us hassasiyeti). */
static bool wait_sem_until(SemaphoreHandle_t sem, int64_t deadline_us)
{
    int64_t remain = deadline_us - esp_timer_get_time();
    if (remain <= 0) {
        return xSemaphoreTake(sem, 0) == pdTRUE;
    }
    uint64_t ms = (uint64_t)((remain + 999) / 1000);
    TickType_t ticks = pdMS_TO_TICKS(ms);
    if (ticks == 0) {
        ticks = 1;
    }
    return xSemaphoreTake(sem, ticks) == pdTRUE;
}

static void busy_until_us(int64_t deadline_us)
{
    while (esp_timer_get_time() < deadline_us) {
    }
}

static esp_err_t wait_marc_locked(cc1101_dev_t *dev, uint8_t want,
                                  int64_t deadline_us)
{
    uint8_t raw = 0;
    do {
        esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &raw);
        if (err != ESP_OK) {
            return err;
        }
        if ((raw & 0x1Fu) == want) {
            return ESP_OK;
        }
    } while (esp_timer_get_time() < deadline_us);
    return ESP_ERR_TIMEOUT;
}

/* ------------------------------------------------------------------ */
/* Auto-CCA / LBT ile sabit paket gonderimi (1..64 byte)               */
/* MCSM1.CCA_MODE=3: RSSI esik altinda VE paket alinmiyorsa TX baslar. */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_send_packet(cc1101_dev_t *dev, const uint8_t *data,
                                size_t len, uint32_t timeout_ms)
{
    if (data == NULL || len == 0 || len > CC1101_MAX_BURST) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    int64_t deadline = esp_timer_get_time() + (int64_t)timeout_ms * 1000;

    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SFTX, NULL);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0, 0x04); /* sabit+CRC */
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_PKTLEN, (uint8_t)len);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_PKT_SYNC);
    }
    if (err == ESP_OK) {
        /* CCA_MODE=3, RXOFF=RX, TXOFF=RX */
        err = cc1101_hal_write_reg(dev, CC1101_REG_MCSM1, 0x3F);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_fifo(dev, data, len);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
    }
    if (err == ESP_OK) {
        err = wait_marc_locked(dev, CC1101_MARC_RX,
                               esp_timer_get_time() + 5000);
    }
    if (err == ESP_OK) {
        /* CCA karar icin RSSI olcumunun yerlesmesi gerekir (~0.9 ms) */
        busy_until_us(esp_timer_get_time() + 900);
        drain_sem(dev->gdo0_sem);
        err = cc1101_hal_strobe(dev, CC1101_STROBE_STX, NULL);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    /* Kanal doluysa CCA_MODE=3 STX'i yok sayar ve RX'te kalir. */
    uint8_t raw = 0;
    int64_t cca_deadline = esp_timer_get_time() + 3000;
    bool tx_started = false;
    do {
        err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &raw);
        if (err != ESP_OK) {
            cc1101_unlock(dev);
            return cc1101_err_from_esp(err);
        }
        uint8_t marc = raw & 0x1Fu;
        if (marc == CC1101_MARC_TX || marc == CC1101_MARC_FSTXON ||
            marc == CC1101_MARC_TX_END) {
            tx_started = true;
            break;
        }
    } while (esp_timer_get_time() < cca_deadline);

    if (!tx_started) {
        cc1101_unlock(dev);
        return CC1101_ERR_CHANNEL_BUSY; /* LBT: carpisma onlendi, RX'te */
    }

    /* Paket sonunu bekle: GDO0 (0x06) paket sonunda duser, TXOFF=RX. */
    cc1101_err_t result = CC1101_OK;
    for (;;) {
        if (esp_timer_get_time() >= deadline) {
            result = CC1101_ERR_TIMEOUT;
            break;
        }
        (void)wait_sem_until(dev->gdo0_sem, deadline);
        err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &raw);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        uint8_t marc = raw & 0x1Fu;
        if (marc == CC1101_MARC_TXFIFO_UNDERFLOW) {
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFTX, NULL);
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
            result = CC1101_ERR_FIFO_UNDERFLOW;
            break;
        }
        if (marc == CC1101_MARC_RX || marc == CC1101_MARC_IDLE) {
            uint8_t txbytes = 0;
            (void)cc1101_hal_read_status(dev, CC1101_SREG_TXBYTES, &txbytes);
            if ((txbytes & CC1101_FIFO_BYTES_MASK) == 0) {
                break; /* Gonderim tamamlandi */
            }
        }
    }

    cc1101_unlock(dev);
    return result;
}

/* ------------------------------------------------------------------ */
/* Sabit uzunlukta paket alma (PKTLEN kadar + 2 durum byte)            */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_recv_packet(cc1101_dev_t *dev, uint8_t *buf, size_t max_len,
                                uint32_t timeout_ms, size_t *out_len,
                                int16_t *rssi_dbm, uint8_t *lqi)
{
    if (buf == NULL || out_len == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    uint8_t pktlen = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_PKTLEN, &pktlen);
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }
    if (pktlen == 0 || pktlen > CC1101_MAX_BURST - 2) {
        cc1101_unlock(dev);
        return CC1101_ERR_INVALID_ARG; /* >62 byte icin recv_stream kullanin */
    }
    if ((size_t)pktlen > max_len) {
        cc1101_unlock(dev);
        return CC1101_ERR_BUFFER_TOO_SMALL;
    }

    err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0, 0x04);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL1,
                                   CC1101_PKTCTRL1_APPEND_STATUS);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_PKT_SYNC);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    drain_sem(dev->gdo0_sem);
    int64_t deadline = esp_timer_get_time() + (int64_t)timeout_ms * 1000;
    size_t expect = (size_t)pktlen + 2; /* payload + RSSI/LQI durum ekleri */
    cc1101_err_t result = CC1101_ERR_TIMEOUT;
    uint8_t frame[CC1101_MAX_BURST];

    while (esp_timer_get_time() < deadline) {
        (void)wait_sem_until(dev->gdo0_sem, deadline);
        uint8_t rxbytes = 0;
        err = cc1101_hal_read_status(dev, CC1101_SREG_RXBYTES, &rxbytes);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        if ((rxbytes & CC1101_RXBYTES_OVERFLOW) != 0) {
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
            result = CC1101_ERR_FIFO_OVERFLOW;
            break;
        }
        size_t avail = rxbytes & CC1101_FIFO_BYTES_MASK;
        if (avail < expect) {
            continue; /* Paket henuz tamamlanmadi */
        }
        err = cc1101_hal_read_fifo(dev, frame, expect);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        memcpy(buf, frame, (size_t)pktlen);
        *out_len = (size_t)pktlen;
        if (rssi_dbm != NULL) {
            *rssi_dbm = cc1101_rssi_raw_to_dbm(frame[pktlen]);
        }
        if (lqi != NULL) {
            *lqi = frame[pktlen + 1] & 0x7Fu;
        }
        result = ((frame[pktlen + 1] & 0x80u) != 0) ? CC1101_OK : CC1101_ERR_CRC;

        /* Kalan byte varsa FIFO'yu temizleyip RX'e geri don */
        uint8_t left = 0;
        (void)cc1101_hal_read_status(dev, CC1101_SREG_RXBYTES, &left);
        if ((left & CC1101_FIFO_BYTES_MASK) != 0) {
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
            (void)cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
        }
        break;
    }

    cc1101_unlock(dev);
    return result;
}

/* ------------------------------------------------------------------ */
/* Sonsuz uzunluk modunda TX akisi (>64 byte dahil, sinirsiz)          */
/* IOCFG2=0x02 TX FIFO esik kesmesi; son parca oncesi LENGTH_CONFIG=0  */
/* yapilarak paket donanim tarafindan sonlandirilir.                   */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_send_stream(cc1101_dev_t *dev, const uint8_t *data,
                                size_t len, uint32_t timeout_ms)
{
    if (data == NULL || len == 0) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    int64_t deadline = esp_timer_get_time() + (int64_t)timeout_ms * 1000;

    /* Onceki yapilandirmayi golgeden sakla */
    uint8_t sv_pktctrl0 = 0, sv_pktlen = 0, sv_iocfg2 = 0, sv_iocfg0 = 0;
    uint8_t sv_mcsm1 = 0, sv_fifothr = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_PKTCTRL0, &sv_pktctrl0);
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_PKTLEN, &sv_pktlen);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_IOCFG2, &sv_iocfg2);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_IOCFG0, &sv_iocfg0);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_MCSM1, &sv_mcsm1);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FIFOTHR, &sv_fifothr);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SFTX, NULL);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0, CC1101_LENGTH_INFINITE);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_FIFOTHR, 0x07);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG2, CC1101_IOCFG_TX_FIFO_THR);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_PKT_SYNC);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_MCSM1, 0x0F); /* TXOFF=RX */
    }

    size_t first = (len > CC1101_MAX_BURST) ? CC1101_MAX_BURST : len;
    size_t sent = 0;
    cc1101_err_t result = CC1101_OK;
    if (err == ESP_OK) {
        err = cc1101_hal_write_fifo(dev, data, first);
    }
    if (err == ESP_OK) {
        drain_sem(dev->gdo2_sem);
        drain_sem(dev->gdo0_sem);
        err = cc1101_hal_strobe(dev, CC1101_STROBE_STX, NULL);
    }
    if (err != ESP_OK) {
        result = cc1101_err_from_esp(err);
        goto stream_restore;
    }
    sent = first;

    while (sent < len) {
        if (esp_timer_get_time() >= deadline) {
            result = CC1101_ERR_TIMEOUT;
            break;
        }
        (void)wait_sem_until(dev->gdo2_sem, deadline);
        uint8_t txbytes = 0;
        err = cc1101_hal_read_status(dev, CC1101_SREG_TXBYTES, &txbytes);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        if ((txbytes & CC1101_TXBYTES_UNDERFLOW) != 0) {
            result = CC1101_ERR_FIFO_UNDERFLOW;
            break;
        }
        size_t used = txbytes & CC1101_FIFO_BYTES_MASK;
        size_t space = CC1101_MAX_BURST - used;
        size_t remaining = len - sent;
        size_t chunk = (space < remaining) ? space : remaining;
        if (chunk == 0) {
            continue;
        }
        if (chunk == remaining) {
            /* Son parca: sabit moda don, PKTLEN=kalan; FIFO bitince paket biter */
            err = cc1101_hal_write_reg(dev, CC1101_REG_PKTLEN, (uint8_t)remaining);
            if (err == ESP_OK) {
                err = cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0,
                                           CC1101_LENGTH_FIXED);
            }
            if (err != ESP_OK) {
                result = cc1101_err_from_esp(err);
                break;
            }
        }
        err = cc1101_hal_write_fifo(dev, &data[sent], chunk);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        sent += chunk;
    }

    /* Radyonun FIFO'yu bosaltip paketi bitirmesini bekle */
    while (result == CC1101_OK) {
        if (esp_timer_get_time() >= deadline) {
            result = CC1101_ERR_TIMEOUT;
            break;
        }
        (void)wait_sem_until(dev->gdo0_sem, deadline);
        uint8_t raw = 0;
        err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &raw);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        uint8_t marc = raw & 0x1Fu;
        if (marc == CC1101_MARC_TXFIFO_UNDERFLOW) {
            result = CC1101_ERR_FIFO_UNDERFLOW;
            break;
        }
        if (marc == CC1101_MARC_RX || marc == CC1101_MARC_IDLE) {
            uint8_t txbytes = 0;
            (void)cc1101_hal_read_status(dev, CC1101_SREG_TXBYTES, &txbytes);
            if ((txbytes & CC1101_FIFO_BYTES_MASK) == 0) {
                break;
            }
        }
    }

    if (result == CC1101_ERR_FIFO_UNDERFLOW || result == CC1101_ERR_TIMEOUT) {
        (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
        (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFTX, NULL);
    }

stream_restore:
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0, sv_pktctrl0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_PKTLEN, sv_pktlen);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_IOCFG2, sv_iocfg2);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, sv_iocfg0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_MCSM1, sv_mcsm1);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_FIFOTHR, sv_fifothr);
    cc1101_unlock(dev);
    return result;
}

/* ------------------------------------------------------------------ */
/* Sonsuz uzunluk modunda RX akisi: IOCFG0=0x00 RX FIFO esik kesmesi   */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_recv_stream(cc1101_dev_t *dev, uint8_t *buf, size_t max_len,
                                uint32_t timeout_ms, size_t *received)
{
    if (buf == NULL || max_len == 0 || received == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }
    *received = 0;

    cc1101_lock(dev);
    int64_t deadline = esp_timer_get_time() + (int64_t)timeout_ms * 1000;

    uint8_t sv_pktctrl0 = 0, sv_iocfg0 = 0, sv_fifothr = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_PKTCTRL0, &sv_pktctrl0);
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_IOCFG0, &sv_iocfg0);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FIFOTHR, &sv_fifothr);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0, CC1101_LENGTH_INFINITE);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_FIFOTHR, 0x07);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_RX_FIFO_THR);
    }
    if (err == ESP_OK) {
        drain_sem(dev->gdo0_sem);
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    size_t got = 0;
    cc1101_err_t result = CC1101_OK;

    while (got < max_len) {
        if (!wait_sem_until(dev->gdo0_sem, deadline)) {
            break; /* Zaman asimi: kismi veri varsa basari sayilir */
        }
        uint8_t rxbytes = 0;
        err = cc1101_hal_read_status(dev, CC1101_SREG_RXBYTES, &rxbytes);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        if ((rxbytes & CC1101_RXBYTES_OVERFLOW) != 0) {
            result = CC1101_ERR_FIFO_OVERFLOW;
            break;
        }
        size_t avail = rxbytes & CC1101_FIFO_BYTES_MASK;
        size_t room = max_len - got;
        size_t chunk = (avail < room) ? avail : room;
        if (chunk == 0) {
            continue;
        }
        err = cc1101_hal_read_fifo(dev, &buf[got], chunk);
        if (err != ESP_OK) {
            result = cc1101_err_from_esp(err);
            break;
        }
        got += chunk;
    }

    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_PKTCTRL0, sv_pktctrl0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, sv_iocfg0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_FIFOTHR, sv_fifothr);
    cc1101_unlock(dev);

    *received = got;
    if (result != CC1101_OK) {
        return result;
    }
    return (got > 0) ? CC1101_OK : CC1101_ERR_TIMEOUT;
}

/* ------------------------------------------------------------------ */
/* Ham asenkron OOK/ASK yakalama                                       */
/* GDO0 kenar ISR'i +HIGH_us / -LOW_us surelerini yazar; sessizlik     */
/* (idle_gap_us) veya gptimer zaman asimi yakalamayi bitirir.          */
/* ------------------------------------------------------------------ */
static bool IRAM_ATTR ook_timeout_cb(gptimer_handle_t timer,
                                     const gptimer_alarm_event_data_t *edata,
                                     void *user_data)
{
    (void)timer;
    (void)edata;
    cc1101_dev_t *dev = (cc1101_dev_t *)user_data;
    if (dev->ook_active && !dev->ook_done) {
        dev->ook_done = true;
    }
    BaseType_t hp = pdFALSE;
    (void)xSemaphoreGiveFromISR(dev->gdo0_sem, &hp);
    return hp == pdTRUE;
}

static esp_err_t ook_timer_setup(cc1101_dev_t *dev, uint32_t timeout_ms)
{
    if (dev->ook_timer == NULL) {
        gptimer_config_t cfg = {
            .clk_src = GPTIMER_CLK_SRC_DEFAULT,
            .direction = GPTIMER_COUNT_UP,
            .resolution_hz = 1000000, /* 1 us cozunurluk */
            .intr_priority = 0,
            .flags = { 0 },
        };
        esp_err_t err = gptimer_new_timer(&cfg, &dev->ook_timer);
        if (err != ESP_OK) {
            return err;
        }
        gptimer_event_callbacks_t cbs = { .on_alarm = ook_timeout_cb };
        err = gptimer_register_event_callbacks(dev->ook_timer, &cbs, dev);
        if (err == ESP_OK) {
            err = gptimer_enable(dev->ook_timer);
        }
        if (err != ESP_OK) {
            (void)gptimer_del_timer(dev->ook_timer);
            dev->ook_timer = NULL;
            return err;
        }
    }
    gptimer_alarm_config_t alarm = {
        .alarm_count = (uint64_t)timeout_ms * 1000u,
        .reload_count = 0,
        .flags = { .auto_reload_on_alarm = false },
    };
    esp_err_t err = gptimer_set_alarm_action(dev->ook_timer, &alarm);
    if (err == ESP_OK) {
        err = gptimer_set_raw_count(dev->ook_timer, 0);
    }
    if (err == ESP_OK) {
        err = gptimer_start(dev->ook_timer);
    }
    return err;
}

cc1101_err_t cc1101_ook_capture(cc1101_dev_t *dev, int32_t *pulses,
                                size_t max_pulses, uint32_t idle_gap_us,
                                uint32_t timeout_ms, size_t *out_count)
{
    if (pulses == NULL || max_pulses == 0 || out_count == NULL ||
        idle_gap_us == 0 || timeout_ms == 0) {
        return CC1101_ERR_INVALID_ARG;
    }
    *out_count = 0;

    cc1101_lock(dev);
    uint8_t pktctrl0 = 0, mdmcfg2 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_PKTCTRL0, &pktctrl0);
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_MDMCFG2, &mdmcfg2);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }
    if ((pktctrl0 & CC1101_PKTCTRL0_PKT_FORMAT_MASK) !=
            (CC1101_PKT_FORMAT_ASYNC << CC1101_PKTCTRL0_PKT_FORMAT_POS) ||
        ((mdmcfg2 & CC1101_MDMCFG2_MOD_MASK) >> CC1101_MDMCFG2_MOD_POS) !=
            CC1101_MOD_OOK) {
        cc1101_unlock(dev);
        return CC1101_ERR_INVALID_STATE; /* Once OOK_433_RAW preset uygulayin */
    }

    dev->ook_buf = pulses;
    dev->ook_max = max_pulses;
    dev->ook_count = 0;
    dev->ook_gap_us = idle_gap_us;
    dev->ook_started = false;
    dev->ook_done = false;
    dev->ook_active = true;

    err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_ASYNC_SERIAL);
    if (err == ESP_OK) {
        err = ook_timer_setup(dev, timeout_ms);
    }
    if (err == ESP_OK) {
        drain_sem(dev->gdo0_sem);
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
    }
    if (err != ESP_OK) {
        dev->ook_active = false;
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    int64_t deadline = esp_timer_get_time() +
                       (int64_t)timeout_ms * 1000 + 100000;
    while (!dev->ook_done && esp_timer_get_time() < deadline) {
        (void)wait_sem_until(dev->gdo0_sem, deadline);
    }

    dev->ook_active = false;
    (void)gptimer_stop(dev->ook_timer);
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
    *out_count = dev->ook_count;
    cc1101_unlock(dev);
    return (*out_count > 0) ? CC1101_OK : CC1101_ERR_TIMEOUT;
}

/* ------------------------------------------------------------------ */
/* Ham OOK/ASK replay: ayni zamanlama dizisini GDO0'dan RF olarak basar*/
/* Asenkron TX'te GDO0 veri GIRISIDIR; ESP32 pini cikis yapilir.       */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_ook_replay(cc1101_dev_t *dev, const int32_t *pulses,
                               size_t count, uint8_t repeats)
{
    if (pulses == NULL || count == 0 || repeats == 0) {
        return CC1101_ERR_INVALID_ARG;
    }
    for (size_t i = 0; i < count; i++) {
        int32_t p = pulses[i];
        if (p == 0 || p > 1000000 || p < -1000000) {
            return CC1101_ERR_INVALID_ARG;
        }
    }

    cc1101_lock(dev);
    uint8_t pktctrl0 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_PKTCTRL0, &pktctrl0);
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }
    if ((pktctrl0 & CC1101_PKTCTRL0_PKT_FORMAT_MASK) !=
            (CC1101_PKT_FORMAT_ASYNC << CC1101_PKTCTRL0_PKT_FORMAT_POS)) {
        cc1101_unlock(dev);
        return CC1101_ERR_INVALID_STATE;
    }

    uint8_t sv_iocfg0 = 0, sv_mcsm1 = 0;
    (void)cc1101_hal_read_reg(dev, CC1101_REG_IOCFG0, &sv_iocfg0);
    (void)cc1101_hal_read_reg(dev, CC1101_REG_MCSM1, &sv_mcsm1);

    /* GDO0'i ESP32 tarafindan surulen veri girisine cevir */
    (void)cc1101_hal_gdo0_detach(dev);
    (void)gpio_set_direction(dev->pin_gdo0, GPIO_MODE_INPUT_OUTPUT);
    (void)gpio_set_level(dev->pin_gdo0, 0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, CC1101_IOCFG_HIGHZ);
    /* TXOFF_MODE=TX: paket sonunda TX'te kal (replay surekliligi) */
    (void)cc1101_hal_write_reg(dev, CC1101_REG_MCSM1,
                               (uint8_t)((sv_mcsm1 & ~CC1101_MCSM1_TXOFF_MASK) |
                                         CC1101_TXOFF_TX));
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SFTX, NULL);
    err = cc1101_hal_strobe(dev, CC1101_STROBE_STX, NULL);
    if (err == ESP_OK) {
        err = wait_marc_locked(dev, CC1101_MARC_TX,
                               esp_timer_get_time() + 5000);
    }
    if (err != ESP_OK) {
        (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
        (void)cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, sv_iocfg0);
        (void)cc1101_hal_write_reg(dev, CC1101_REG_MCSM1, sv_mcsm1);
        (void)gpio_set_direction(dev->pin_gdo0, GPIO_MODE_INPUT);
        (void)cc1101_hal_gdo0_attach(dev);
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    /* Darbe zamanlamasi: esp_timer_get_time() ile us hassasiyetli spin.
     * vTaskDelay yok; cagiran gorevin Core 1'e pinlenmesi onerilir. */
    for (uint8_t r = 0; r < repeats; r++) {
        for (size_t i = 0; i < count; i++) {
            int32_t p = pulses[i];
            uint32_t dur = (uint32_t)((p > 0) ? p : -p);
            int64_t end = esp_timer_get_time() + (int64_t)dur;
            (void)gpio_set_level(dev->pin_gdo0, (p > 0) ? 1 : 0);
            busy_until_us(end);
        }
        if (r + 1 < repeats) {
            (void)gpio_set_level(dev->pin_gdo0, 0);
            busy_until_us(esp_timer_get_time() +
                          (int64_t)dev->ook_gap_us);
        }
    }

    (void)gpio_set_level(dev->pin_gdo0, 0);
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0, sv_iocfg0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_MCSM1, sv_mcsm1);
    (void)gpio_set_direction(dev->pin_gdo0, GPIO_MODE_INPUT);
    (void)cc1101_hal_gdo0_attach(dev);
    cc1101_unlock(dev);
    return CC1101_OK;
}

/* ------------------------------------------------------------------ */
/* Spektrum analizoru / RSSI tarayici                                  */
/* ------------------------------------------------------------------ */
static int band_id(uint32_t freq_hz)
{
    if (freq_hz >= 300000000u && freq_hz <= 348000000u) {
        return 0;
    }
    if (freq_hz >= 387000000u && freq_hz <= 464000000u) {
        return 1;
    }
    if (freq_hz >= 779000000u && freq_hz <= 928000000u) {
        return 2;
    }
    return -1;
}

cc1101_err_t cc1101_spectrum_scan(cc1101_dev_t *dev, uint32_t start_hz,
                                  uint32_t end_hz, uint32_t step_hz,
                                  cc1101_scan_point_t *out, size_t max_points,
                                  size_t *out_points)
{
    if (out == NULL || out_points == NULL || step_hz == 0 ||
        start_hz >= end_hz) {
        return CC1101_ERR_INVALID_ARG;
    }
    if (band_id(start_hz) < 0 || band_id(start_hz) != band_id(end_hz)) {
        return CC1101_ERR_INVALID_ARG;
    }
    size_t points = (size_t)((end_hz - start_hz) / step_hz) + 1;
    if (points > max_points) {
        return CC1101_ERR_BUFFER_TOO_SMALL;
    }

    cc1101_lock(dev);
    uint8_t sv_f2 = 0, sv_f1 = 0, sv_f0 = 0, sv_channr = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_FREQ2, &sv_f2);
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FREQ1, &sv_f1);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FREQ0, &sv_f0);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_CHANNR, &sv_channr);
    }
    if (err != ESP_OK) {
        cc1101_unlock(dev);
        return cc1101_err_from_esp(err);
    }

    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_CHANNR, 0);

    size_t n = 0;
    for (uint32_t f = start_hz; ; f += step_hz) {
        uint64_t word = ((uint64_t)f << 16) / dev->crystal_hz;
        err = cc1101_hal_write_reg(dev, CC1101_REG_FREQ2, (uint8_t)(word >> 16));
        if (err == ESP_OK) {
            err = cc1101_hal_write_reg(dev, CC1101_REG_FREQ1, (uint8_t)(word >> 8));
        }
        if (err == ESP_OK) {
            err = cc1101_hal_write_reg(dev, CC1101_REG_FREQ0, (uint8_t)word);
        }
        if (err == ESP_OK) {
            err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
        }
        if (err == ESP_OK) {
            err = wait_marc_locked(dev, CC1101_MARC_RX,
                                   esp_timer_get_time() + 5000);
        }
        if (err != ESP_OK) {
            break;
        }
        /* RSSI ortalamasinin yerlesmesi icin kisa bekleme (bloklayan delay yok) */
        busy_until_us(esp_timer_get_time() + 1000);

        uint8_t rssi = 0, lqi = 0, pktstatus = 0;
        err = cc1101_hal_read_status(dev, CC1101_SREG_RSSI, &rssi);
        if (err == ESP_OK) {
            err = cc1101_hal_read_status(dev, CC1101_SREG_LQI, &lqi);
        }
        if (err == ESP_OK) {
            err = cc1101_hal_read_status(dev, CC1101_SREG_PKTSTATUS, &pktstatus);
        }
        if (err != ESP_OK) {
            break;
        }
        out[n].freq_hz = f;
        out[n].rssi_dbm = cc1101_rssi_raw_to_dbm(rssi);
        out[n].lqi = lqi & 0x7Fu;
        out[n].carrier_sense = (pktstatus & CC1101_PKTSTATUS_CS) != 0;
        n++;
        (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
        if (f >= end_hz || end_hz - f < step_hz) {
            break;
        }
    }

    /* Frekans ve kanali geri yukle */
    (void)cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_FREQ2, sv_f2);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_FREQ1, sv_f1);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_FREQ0, sv_f0);
    (void)cc1101_hal_write_reg(dev, CC1101_REG_CHANNR, sv_channr);
    cc1101_unlock(dev);

    *out_points = n;
    if (err != ESP_OK) {
        return cc1101_err_from_esp(err);
    }
    return CC1101_OK;
}
