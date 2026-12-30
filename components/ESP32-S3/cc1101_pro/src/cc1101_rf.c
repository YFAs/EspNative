/*
 * cc1101_rf.c - Fixed-point RF motoru: PLL/VCO frekans cozucu, hazir
 * profiller, DRATE/CHANBW/DEVIATN/CHANSPC matematigi, 433 MHz PATABLE,
 * FHSS kanal atlama ve Wake-on-Radio.
 *
 * Sifir kayan nokta: tum hesaplar uint64_t ve bit kaydirma ile yapilir.
 */
#include <string.h>

#include "cc1101_pro.h"
#include "esp_timer.h"

/* ------------------------------------------------------------------ */
/* Yardimcilar                                                         */
/* ------------------------------------------------------------------ */
int16_t cc1101_rssi_raw_to_dbm(uint8_t raw)
{
    int16_t dec = (int16_t)raw;
    if (dec >= 128) {
        dec -= 256; /* isaretli 8-bit donusum */
    }
    return (int16_t)(dec / 2 - 74); /* datasheet: RSSI_dBm = dec/2 - 74 */
}

static uint64_t abs_diff_u64(uint64_t a, uint64_t b)
{
    return (a > b) ? (a - b) : (b - a);
}

/* ------------------------------------------------------------------ */
/* Frekans: FREQ = floor(f_hz * 2^16 / f_xtal), 24-bit kelime          */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_frequency_hz(cc1101_dev_t *dev, uint32_t freq_hz)
{
    /* CC1101 VCO bantlari: 300-348, 387-464, 779-928 MHz */
    bool in_band = (freq_hz >= 300000000u && freq_hz <= 348000000u) ||
                   (freq_hz >= 387000000u && freq_hz <= 464000000u) ||
                   (freq_hz >= 779000000u && freq_hz <= 928000000u);
    if (!in_band) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    uint64_t word = ((uint64_t)freq_hz << 16) / dev->crystal_hz;
    if (word > 0xFFFFFFu) {
        cc1101_unlock(dev);
        return CC1101_ERR_INVALID_ARG;
    }
    esp_err_t err = cc1101_hal_write_reg(dev, CC1101_REG_FREQ2,
                                         (uint8_t)(word >> 16));
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_FREQ1,
                                   (uint8_t)(word >> 8));
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_FREQ0, (uint8_t)word);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_get_frequency_hz(cc1101_dev_t *dev, uint32_t *freq_hz)
{
    if (freq_hz == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    uint8_t f2 = 0, f1 = 0, f0 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_FREQ2, &f2);
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FREQ1, &f1);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FREQ0, &f0);
    }
    if (err == ESP_OK) {
        uint64_t word = ((uint64_t)f2 << 16) | ((uint64_t)f1 << 8) | f0;
        *freq_hz = (uint32_t)((word * dev->crystal_hz) >> 16);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* Veri hizi: R = (256+M) * 2^E * f_xtal / 2^28                        */
/* (256+M)*2^E hedefine en yakin E/M ikilisi bit kaydirma ile aranir.  */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_datarate_bps(cc1101_dev_t *dev, uint32_t bps,
                                     uint32_t *actual_bps)
{
    if (bps < 600u || bps > 500000u) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    uint64_t target = ((uint64_t)bps << 28) / dev->crystal_hz;
    uint64_t best_err = UINT64_MAX;
    uint32_t best_e = 0, best_m = 0;

    for (uint32_t e = 0; e <= 15; e++) {
        /* Yuvarlamali bolme: m_full = round(target / 2^e) */
        uint64_t m_full = (target + ((uint64_t)1 << e >> 1)) >> e;
        uint64_t m;
        if (m_full < 256) {
            m = 0;
        } else if (m_full > 511) {
            m = 255;
        } else {
            m = m_full - 256;
        }
        uint64_t actual = ((uint64_t)(256 + m)) << e;
        uint64_t err64 = abs_diff_u64(actual, target);
        if (err64 < best_err) {
            best_err = err64;
            best_e = e;
            best_m = (uint32_t)m;
        }
    }

    uint8_t mdmcfg4 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_MDMCFG4, &mdmcfg4);
    if (err == ESP_OK) {
        mdmcfg4 = (uint8_t)((mdmcfg4 & CC1101_MDMCFG4_CHANBW_MASK) | best_e);
        err = cc1101_hal_write_reg(dev, CC1101_REG_MDMCFG4, mdmcfg4);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_MDMCFG3, (uint8_t)best_m);
    }
    if (err == ESP_OK && actual_bps != NULL) {
        uint64_t act = (((uint64_t)(256 + best_m)) << best_e) * dev->crystal_hz;
        *actual_bps = (uint32_t)(act >> 28);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* RX bant genisligi: BW = f_xtal / (8 * (4+M) * 2^E), 58-812 kHz      */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_rxbw_hz(cc1101_dev_t *dev, uint32_t bw_hz,
                                uint32_t *actual_bw_hz)
{
    if (bw_hz < 58000u || bw_hz > 812500u) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    uint64_t best_err = UINT64_MAX;
    uint32_t best_e = 0, best_m = 0, best_bw = 0;

    for (uint32_t e = 0; e <= 3; e++) {
        for (uint32_t m = 0; m <= 3; m++) {
            uint32_t bw = (uint32_t)(((uint64_t)dev->crystal_hz >> (3 + e)) /
                                     (4 + m));
            uint64_t err64 = abs_diff_u64(bw, bw_hz);
            if (err64 < best_err) {
                best_err = err64;
                best_e = e;
                best_m = m;
                best_bw = bw;
            }
        }
    }

    uint8_t mdmcfg4 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_MDMCFG4, &mdmcfg4);
    if (err == ESP_OK) {
        mdmcfg4 = (uint8_t)((mdmcfg4 & CC1101_MDMCFG4_DRATE_E_MASK) |
                            ((best_e << 6) | (best_m << 4)));
        err = cc1101_hal_write_reg(dev, CC1101_REG_MDMCFG4, mdmcfg4);
    }
    /* Datasheet: BW < 325 kHz icin TEST0=0x0B, aksi halde 0x09;
     * genis bantta FREND1=0xB6 optimizasyonu. */
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_TEST0,
                                   (best_bw < 325000u) ? 0x0B : 0x09);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_FREND1,
                                   (best_bw < 325000u) ? 0x56 : 0xB6);
    }
    if (err == ESP_OK && actual_bw_hz != NULL) {
        *actual_bw_hz = best_bw;
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* Frekans sapmasi: f_dev = f_xtal * (8+M) * 2^E / 2^17                */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_deviation_hz(cc1101_dev_t *dev, uint32_t dev_hz,
                                     uint32_t *actual_dev_hz)
{
    if (dev_hz < 1586u || dev_hz > 380859u) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    uint64_t target = ((uint64_t)dev_hz << 17) / dev->crystal_hz;
    uint64_t best_err = UINT64_MAX;
    uint32_t best_e = 0, best_m = 0;

    for (uint32_t e = 0; e <= 7; e++) {
        for (uint32_t m = 0; m <= 7; m++) {
            uint64_t val = ((uint64_t)(8 + m)) << e;
            uint64_t err64 = abs_diff_u64(val, target);
            if (err64 < best_err) {
                best_err = err64;
                best_e = e;
                best_m = m;
            }
        }
    }

    esp_err_t err = cc1101_hal_write_reg(dev, CC1101_REG_DEVIATN,
                                         (uint8_t)((best_e << 4) | best_m));
    if (err == ESP_OK && actual_dev_hz != NULL) {
        uint64_t act = (((uint64_t)(8 + best_m)) << best_e) * dev->crystal_hz;
        *actual_dev_hz = (uint32_t)(act >> 17);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* Modulasyon                                                          */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_modulation(cc1101_dev_t *dev, cc1101_modulation_t mod)
{
    if (mod != CC1101_MOD_2FSK && mod != CC1101_MOD_GFSK &&
        mod != CC1101_MOD_OOK && mod != CC1101_MOD_4FSK &&
        mod != CC1101_MOD_MSK) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    uint8_t mdmcfg2 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_MDMCFG2, &mdmcfg2);
    if (err == ESP_OK) {
        mdmcfg2 = (uint8_t)((mdmcfg2 & ~CC1101_MDMCFG2_MOD_MASK) |
                            ((uint8_t)mod << CC1101_MDMCFG2_MOD_POS));
        err = cc1101_hal_write_reg(dev, CC1101_REG_MDMCFG2, mdmcfg2);
    }
    int8_t power = dev->tx_power_dbm;
    cc1101_unlock(dev);
    if (err != ESP_OK) {
        return cc1101_err_from_esp(err);
    }
    /* OOK'a geciste PATABLE[0]=0 / PATABLE[1]=guc kuralini yeniden uygula */
    return cc1101_set_tx_power_dbm(dev, power);
}

/* ------------------------------------------------------------------ */
/* 433 MHz PATABLE (TI datasheet / DN013 degerleri)                    */
/* ------------------------------------------------------------------ */
typedef struct {
    int8_t dbm;
    uint8_t pa;
} pa_entry_t;

static const pa_entry_t s_pa_table_433[] = {
    { -30, 0x12 },
    { -20, 0x0E },
    { -15, 0x1D },
    { -10, 0x34 },
    {   0, 0x60 },
    {   5, 0x84 },
    {   7, 0xC8 },
    {  10, 0xC0 },
};

cc1101_err_t cc1101_set_tx_power_dbm(cc1101_dev_t *dev, int8_t dbm)
{
    /* En yakin desteklenen guc kademesini sec */
    const pa_entry_t *best = &s_pa_table_433[0];
    int32_t best_d = 255;
    for (size_t i = 0; i < sizeof(s_pa_table_433) / sizeof(s_pa_table_433[0]); i++) {
        int32_t d = (int32_t)dbm - (int32_t)s_pa_table_433[i].dbm;
        if (d < 0) {
            d = -d;
        }
        if (d < best_d) {
            best_d = d;
            best = &s_pa_table_433[i];
        }
    }

    cc1101_lock(dev);
    uint8_t mdmcfg2 = 0, frend0 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_MDMCFG2, &mdmcfg2);
    if (err == ESP_OK) {
        err = cc1101_hal_read_reg(dev, CC1101_REG_FREND0, &frend0);
    }
    if (err == ESP_OK) {
        bool ook = ((mdmcfg2 & CC1101_MDMCFG2_MOD_MASK) >>
                    CC1101_MDMCFG2_MOD_POS) == CC1101_MOD_OOK;
        if (ook) {
            /* OOK: PATABLE[0]=0 (LOW), PATABLE[1]=guc (HIGH), PA_POWER=1 */
            uint8_t pat[2] = { 0x00, best->pa };
            err = cc1101_hal_write_patable(dev, pat, 2);
            if (err == ESP_OK) {
                frend0 = (uint8_t)((frend0 & ~CC1101_FREND0_PA_POWER_MASK) | 1);
                err = cc1101_hal_write_reg(dev, CC1101_REG_FREND0, frend0);
            }
        } else {
            uint8_t pat[1] = { best->pa };
            err = cc1101_hal_write_patable(dev, pat, 1);
            if (err == ESP_OK) {
                frend0 = (uint8_t)(frend0 & ~CC1101_FREND0_PA_POWER_MASK);
                err = cc1101_hal_write_reg(dev, CC1101_REG_FREND0, frend0);
            }
        }
    }
    if (err == ESP_OK) {
        dev->tx_power_dbm = best->dbm;
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* FHSS: CHANNR + CHANSPC. f_ch = f_base + spacing * CHANNR            */
/* spacing = f_xtal * (256+M) * 2^E / 2^18                             */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_channel(cc1101_dev_t *dev, uint8_t channel)
{
    cc1101_lock(dev);
    /* FS_AUTOCAL=1 (IDLE->RX/TX) sayesinde atlama sonrasi otomatik
     * kalibrasyon yapilir; CHANNR yazimi tek SPI islemidir (~us). */
    esp_err_t err = cc1101_hal_write_reg(dev, CC1101_REG_CHANNR, channel);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_set_channel_spacing_hz(cc1101_dev_t *dev, uint32_t spacing_hz)
{
    if (spacing_hz < 25390u || spacing_hz > 405000u) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    uint64_t target = ((uint64_t)spacing_hz << 18) / dev->crystal_hz;
    uint64_t best_err = UINT64_MAX;
    uint32_t best_e = 0, best_m = 0;

    for (uint32_t e = 0; e <= 3; e++) {
        uint64_t m_full = (target + (((uint64_t)1 << e) >> 1)) >> e;
        uint64_t m;
        if (m_full < 256) {
            m = 0;
        } else if (m_full > 511) {
            m = 255;
        } else {
            m = m_full - 256;
        }
        uint64_t actual = ((uint64_t)(256 + m)) << e;
        uint64_t err64 = abs_diff_u64(actual, target);
        if (err64 < best_err) {
            best_err = err64;
            best_e = e;
            best_m = (uint32_t)m;
        }
    }

    uint8_t mdmcfg1 = 0;
    esp_err_t err = cc1101_hal_read_reg(dev, CC1101_REG_MDMCFG1, &mdmcfg1);
    if (err == ESP_OK) {
        mdmcfg1 = (uint8_t)((mdmcfg1 & ~CC1101_MDMCFG1_CHANSPC_E_MASK) | best_e);
        err = cc1101_hal_write_reg(dev, CC1101_REG_MDMCFG1, mdmcfg1);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_MDMCFG0, (uint8_t)best_m);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_calibrate(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SCAL, NULL);
    }
    if (err == ESP_OK) {
        int64_t deadline = esp_timer_get_time() + 2000; /* ~734 us kalibrasyon */
        uint8_t marc = 0;
        do {
            err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &marc);
            if (err != ESP_OK) {
                break;
            }
            if ((marc & 0x1Fu) == CC1101_MARC_IDLE) {
                break;
            }
        } while (esp_timer_get_time() < deadline);
        if (err == ESP_OK && (marc & 0x1Fu) != CC1101_MARC_IDLE) {
            err = ESP_ERR_TIMEOUT;
        }
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* Hazir profiller: 47 register'in tamami (0x00..0x2E sirasiyla)       */
/* 26 MHz kristal, 433.92 MHz (FREQ=0x10B071) icin hesaplanmistir.     */
/* ------------------------------------------------------------------ */
static const uint8_t s_preset_regs[CC1101_PRESET_COUNT][CC1101_NUM_CONFIG_REGS] = {
    /* CC1101_PRESET_LONG_RANGE_1K2: 1.2 kBaud 2-FSK, 58 kHz BW,
     * dev 5.2 kHz, ~-110 dBm hassasiyet, +10 dBm */
    [CC1101_PRESET_LONG_RANGE_1K2] = {
        0x2E, 0x2E, 0x06, 0x07,             /* IOCFG2/1/0, FIFOTHR      */
        0xD3, 0x91, 0x40, 0x04, 0x04,       /* SYNC1/0, PKTLEN, CTRL1/0 */
        0x00, 0x00, 0x06, 0x00,             /* ADDR, CHANNR, FSCTRL1/0  */
        0x10, 0xB0, 0x71,                   /* FREQ2/1/0 = 433.92 MHz   */
        0xF5, 0x83, 0x13, 0x22, 0xF8,       /* MDMCFG4..0 (58k/1.2k)    */
        0x15,                               /* DEVIATN ~5.2 kHz         */
        0x07, 0x3F, 0x18,                   /* MCSM2/1/0 (CCA mode 3)   */
        0x16, 0x6C, 0x03, 0x40, 0x91,       /* FOCCFG, BSCFG, AGCCTRL   */
        0x87, 0x6B, 0xF8,                   /* WOREVT1/0 (~1 s), WORCTRL*/
        0x56, 0x10,                         /* FREND1/0                 */
        0xE9, 0x2A, 0x00, 0x1F,             /* FSCAL3..0                */
        0x41, 0x00, 0x59, 0x7F, 0x3F,       /* RCCTRL1/0, FSTEST, PTEST, AGCTEST */
        0x35, 0x31, 0x0B                    /* TEST2/1/0                */
    },
    /* CC1101_PRESET_HIGH_SPEED_500K: 500 kBaud MSK, 812 kHz BW */
    [CC1101_PRESET_HIGH_SPEED_500K] = {
        0x2E, 0x2E, 0x06, 0x07,
        0xD3, 0x91, 0x40, 0x04, 0x04,
        0x00, 0x00, 0x0E, 0x00,
        0x10, 0xB0, 0x71,
        0x0E, 0x3B, 0x73, 0x02, 0xF8,       /* 812 kHz BW, 500k MSK     */
        0x62,
        0x07, 0x3F, 0x18,
        0x1D, 0x1C, 0xC7, 0x00, 0xB0,
        0x87, 0x6B, 0xF8,
        0xB6, 0x10,
        0xEA, 0x2A, 0x00, 0x1F,
        0x41, 0x00, 0x59, 0x7F, 0x3F,
        0x35, 0x31, 0x09
    },
    /* CC1101_PRESET_BALANCED_38K4: 38.4 kBaud GFSK, ~100 kHz BW, Auto-CCA */
    [CC1101_PRESET_BALANCED_38K4] = {
        0x2E, 0x2E, 0x06, 0x07,
        0xD3, 0x91, 0x40, 0x04, 0x04,
        0x00, 0x00, 0x08, 0x00,
        0x10, 0xB0, 0x71,
        0xCA, 0x83, 0x13, 0x22, 0xF8,       /* 101.6 kHz BW, 38.4k GFSK */
        0x35,                               /* dev ~20.6 kHz            */
        0x07, 0x3F, 0x18,                   /* CCA_MODE=3, TXOFF/RXOFF=RX */
        0x16, 0x6C, 0x43, 0x40, 0x91,
        0x87, 0x6B, 0xF8,
        0x56, 0x10,
        0xE9, 0x2A, 0x00, 0x1F,
        0x41, 0x00, 0x59, 0x7F, 0x3F,
        0x35, 0x31, 0x0B
    },
    /* CC1101_PRESET_OOK_433_RAW: OOK asenkron seri (PKT_FORMAT=3),
     * sonsuz uzunluk, ~10 kBaud ornekleme, 325 kHz BW */
    [CC1101_PRESET_OOK_433_RAW] = {
        0x2E, 0x2E, 0x0D, 0x07,             /* GDO0 = asenkron seri veri */
        0xD3, 0x91, 0xFF, 0x00, 0x32,       /* PKTCTRL0: async+infinite  */
        0x00, 0x00, 0x06, 0x00,
        0x10, 0xB0, 0x71,
        0x58, 0x93, 0x30, 0x02, 0xF8,       /* OOK, sync yok, 325 kHz BW */
        0x00,
        0x07, 0x0F, 0x18,                   /* TXOFF=TX, RXOFF=RX        */
        0x00, 0x6C, 0xC7, 0x00, 0xB2,       /* OOK AGC ayarlari          */
        0x87, 0x6B, 0xF8,
        0xB6, 0x11,                         /* FREND0: PA_POWER=1 (OOK)  */
        0xE9, 0x2A, 0x00, 0x1F,
        0x41, 0x00, 0x59, 0x7F, 0x3F,
        0x35, 0x31, 0x09
    },
};

cc1101_err_t cc1101_apply_preset(cc1101_dev_t *dev, cc1101_preset_t preset)
{
    if ((int)preset < 0 || (int)preset >= (int)CC1101_PRESET_COUNT) {
        return CC1101_ERR_INVALID_ARG;
    }
    if (dev->crystal_hz != CC1101_XTAL_HZ_DEFAULT) {
        return CC1101_ERR_NOT_SUPPORTED; /* Profiller 26 MHz icin uretildi */
    }

    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_write_burst(dev, CC1101_REG_IOCFG2,
                                     s_preset_regs[preset],
                                     CC1101_NUM_CONFIG_REGS);
    }
    cc1101_unlock(dev);
    if (err != ESP_OK) {
        return cc1101_err_from_esp(err);
    }

    /* 433.92 MHz merkez + +10 dBm (OOK'ta PATABLE[0]=0/[1]=0xC0 otomatik) */
    cc1101_err_t r = cc1101_set_frequency_hz(dev, CC1101_FREQ_HZ_DEFAULT);
    if (r != CC1101_OK) {
        return r;
    }
    r = cc1101_set_tx_power_dbm(dev, 10);
    if (r != CC1101_OK) {
        return r;
    }
    r = cc1101_calibrate(dev);
    if (r != CC1101_OK) {
        return r;
    }
    dev->preset = (int)preset;
    return CC1101_OK;
}

/* ------------------------------------------------------------------ */
/* Durum makinesi yardimcilari                                         */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_set_rx(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_set_tx(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_STX, NULL);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_set_idle(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_sleep(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SPWD, NULL);
    }
    /* SPWD sonrasi register erisimi icin CS toggle ile uyanma gerekir;
     * golge onbellek gecerli kalir (SPWD register'lari korur). */
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_wakeup(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_wait_ready(dev, 10000);
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_get_marcstate(cc1101_dev_t *dev, cc1101_marcstate_t *state)
{
    if (state == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    uint8_t raw = 0;
    esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &raw);
    cc1101_unlock(dev);
    if (err == ESP_OK) {
        *state = (cc1101_marcstate_t)(raw & 0x1Fu);
    }
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_get_rssi_dbm(cc1101_dev_t *dev, int16_t *rssi_dbm)
{
    if (rssi_dbm == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    uint8_t raw = 0;
    esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_RSSI, &raw);
    cc1101_unlock(dev);
    if (err == ESP_OK) {
        *rssi_dbm = cc1101_rssi_raw_to_dbm(raw);
    }
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_get_lqi(cc1101_dev_t *dev, uint8_t *lqi)
{
    if (lqi == NULL) {
        return CC1101_ERR_INVALID_ARG;
    }
    cc1101_lock(dev);
    uint8_t raw = 0;
    esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_LQI, &raw);
    cc1101_unlock(dev);
    if (err == ESP_OK) {
        *lqi = raw & 0x7Fu;
    }
    return cc1101_err_from_esp(err);
}

/* RXFIFO_OVERFLOW / TXFIFO_UNDERFLOW otomatik kurtarma */
cc1101_err_t cc1101_recover(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    uint8_t raw = 0;
    esp_err_t err = cc1101_hal_read_status(dev, CC1101_SREG_MARCSTATE, &raw);
    if (err == ESP_OK) {
        uint8_t marc = raw & 0x1Fu;
        if (marc == CC1101_MARC_RXFIFO_OVERFLOW ||
            marc == CC1101_MARC_TXFIFO_UNDERFLOW) {
            err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
            if (err == ESP_OK && marc == CC1101_MARC_RXFIFO_OVERFLOW) {
                err = cc1101_hal_strobe(dev, CC1101_STROBE_SFRX, NULL);
            }
            if (err == ESP_OK && marc == CC1101_MARC_TXFIFO_UNDERFLOW) {
                err = cc1101_hal_strobe(dev, CC1101_STROBE_SFTX, NULL);
            }
            if (err == ESP_OK) {
                err = cc1101_hal_strobe(dev, CC1101_STROBE_SRX, NULL);
            }
        }
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

/* ------------------------------------------------------------------ */
/* Wake-on-Radio                                                       */
/* t_event0 = 750/f_xtal * EVENT0 * 2^(5*WOR_RES)                      */
/* ------------------------------------------------------------------ */
cc1101_err_t cc1101_wor_start(cc1101_dev_t *dev, uint32_t interval_ms)
{
    if (interval_ms == 0 || interval_ms > 60000u) {
        return CC1101_ERR_INVALID_ARG;
    }

    uint32_t res = 0;
    uint64_t event0 = 0;
    for (res = 0; res <= 3; res++) {
        /* EVENT0 = (ms/1000) * f_xtal / (750 * 2^(5*res)) */
        uint64_t denom = 750u * 1000u * ((uint64_t)1 << (5 * res));
        event0 = ((uint64_t)interval_ms * dev->crystal_hz) / denom;
        if (event0 <= 0xFFFFu) {
            break;
        }
    }
    if (res > 3 || event0 == 0) {
        return CC1101_ERR_INVALID_ARG;
    }

    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_WOREVT1,
                                   (uint8_t)(event0 >> 8));
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_WOREVT0,
                                   (uint8_t)event0);
    }
    if (err == ESP_OK) {
        /* EVENT1=7 (48 XO periyodu RC kalibrasyon suresi), RC_CAL=1 */
        err = cc1101_hal_write_reg(dev, CC1101_REG_WORCTRL,
                                   (uint8_t)(0xF8u | res));
    }
    if (err == ESP_OK) {
        /* RX_TIME=0: WOR tabanli RX zaman asimi, sync beklenir */
        err = cc1101_hal_write_reg(dev, CC1101_REG_MCSM2, 0x00);
    }
    if (err == ESP_OK) {
        /* FS_AUTOCAL=1: her IDLE->RX gecisinde otomatik PLL kalibrasyonu */
        uint8_t mcsm0 = 0;
        err = cc1101_hal_read_reg(dev, CC1101_REG_MCSM0, &mcsm0);
        if (err == ESP_OK) {
            mcsm0 = (uint8_t)((mcsm0 & ~CC1101_MCSM0_FS_AUTOCAL_MASK) |
                              CC1101_MCSM0_AUTOCAL_IDLE_TO_RXTX);
            err = cc1101_hal_write_reg(dev, CC1101_REG_MCSM0, mcsm0);
        }
    }
    if (err == ESP_OK) {
        /* GDO0=0x06: paket algilandiginda ESP32-S3'u kesmeyle uyandirir */
        err = cc1101_hal_write_reg(dev, CC1101_REG_IOCFG0,
                                   CC1101_IOCFG_PKT_SYNC);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SWORRST, NULL);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_strobe(dev, CC1101_STROBE_SWOR, NULL);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}

cc1101_err_t cc1101_wor_stop(cc1101_dev_t *dev)
{
    cc1101_lock(dev);
    esp_err_t err = cc1101_hal_strobe(dev, CC1101_STROBE_SIDLE, NULL);
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_MCSM2, 0x07);
    }
    if (err == ESP_OK) {
        err = cc1101_hal_write_reg(dev, CC1101_REG_WORCTRL, 0xF8);
    }
    cc1101_unlock(dev);
    return cc1101_err_from_esp(err);
}
