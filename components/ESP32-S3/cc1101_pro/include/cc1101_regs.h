/*
 * cc1101_regs.h - Texas Instruments CC1101 tam donanim register haritasi
 * Kaynak: TI CC1101 Datasheet (SWRS061I), Tablo 41-43.
 * 47 konfigürasyon register'i (0x00-0x2E), 14 komut strobe adresi (0x30-0x3D),
 * 14 durum register'i (burst bit ile 0x30-0x3D), MARCSTATE durumlari.
 */
#ifndef CC1101_REGS_H
#define CC1101_REGS_H

#ifdef __cplusplus
extern "C" {
#endif

/* ------------------------------------------------------------------ */
/* SPI erisim bitleri                                                  */
/* ------------------------------------------------------------------ */
#define CC1101_SPI_WRITE_BIT        0x00u
#define CC1101_SPI_READ_BIT         0x80u
#define CC1101_SPI_BURST_BIT        0x40u

/* ------------------------------------------------------------------ */
/* Konfigürasyon register'lari 0x00 - 0x2E (47 adet)                   */
/* ------------------------------------------------------------------ */
#define CC1101_REG_IOCFG2           0x00u /* GDO2 cikis yapilandirmasi        */
#define CC1101_REG_IOCFG1           0x01u /* GDO1 cikis yapilandirmasi        */
#define CC1101_REG_IOCFG0           0x02u /* GDO0 cikis yapilandirmasi        */
#define CC1101_REG_FIFOTHR          0x03u /* RX/TX FIFO esik ayarlari         */
#define CC1101_REG_SYNC1            0x04u /* Sync kelimesi ust byte           */
#define CC1101_REG_SYNC0            0x05u /* Sync kelimesi alt byte           */
#define CC1101_REG_PKTLEN           0x06u /* Paket uzunlugu                   */
#define CC1101_REG_PKTCTRL1         0x07u /* Paket otomasyon kontrolu 1       */
#define CC1101_REG_PKTCTRL0         0x08u /* Paket otomasyon kontrolu 0       */
#define CC1101_REG_ADDR             0x09u /* Cihaz adresi                     */
#define CC1101_REG_CHANNR           0x0Au /* Kanal numarasi                   */
#define CC1101_REG_FSCTRL1          0x0Bu /* Frekans sentezleyici kontrolu 1  */
#define CC1101_REG_FSCTRL0          0x0Cu /* Frekans sentezleyici kontrolu 0  */
#define CC1101_REG_FREQ2            0x0Du /* Frekans kelimesi [23:16]         */
#define CC1101_REG_FREQ1            0x0Eu /* Frekans kelimesi [15:8]          */
#define CC1101_REG_FREQ0            0x0Fu /* Frekans kelimesi [7:0]           */
#define CC1101_REG_MDMCFG4          0x10u /* Modem yapilandirmasi 4 (BW+DRATE_E) */
#define CC1101_REG_MDMCFG3          0x11u /* Modem yapilandirmasi 3 (DRATE_M) */
#define CC1101_REG_MDMCFG2          0x12u /* Modem yapilandirmasi 2 (modulasyon/sync) */
#define CC1101_REG_MDMCFG1          0x13u /* Modem yapilandirmasi 1 (preamble/CHANSPC_E) */
#define CC1101_REG_MDMCFG0          0x14u /* Modem yapilandirmasi 0 (CHANSPC_M) */
#define CC1101_REG_DEVIATN          0x15u /* Modem frekans sapmasi            */
#define CC1101_REG_MCSM2            0x16u /* Ana radyo durum makinesi 2 (RX timeout) */
#define CC1101_REG_MCSM1            0x17u /* Ana radyo durum makinesi 1 (CCA/TXOFF/RXOFF) */
#define CC1101_REG_MCSM0            0x18u /* Ana radyo durum makinesi 0 (FS_AUTOCAL) */
#define CC1101_REG_FOCCFG           0x19u /* Frekans offset kompensasyonu     */
#define CC1101_REG_BSCFG            0x1Au /* Bit senkronizasyon yapilandirmasi */
#define CC1101_REG_AGCCTRL2         0x1Bu /* AGC kontrolu 2                   */
#define CC1101_REG_AGCCTRL1         0x1Cu /* AGC kontrolu 1                   */
#define CC1101_REG_AGCCTRL0         0x1Du /* AGC kontrolu 0                   */
#define CC1101_REG_WOREVT1          0x1Eu /* WOR EVENT0 ust byte              */
#define CC1101_REG_WOREVT0          0x1Fu /* WOR EVENT0 alt byte              */
#define CC1101_REG_WORCTRL          0x20u /* Wake-on-Radio kontrolu           */
#define CC1101_REG_FREND1           0x21u /* RF on uc ayari 1                 */
#define CC1101_REG_FREND0           0x22u /* RF on uc ayari 0 (PA_POWER/LO)   */
#define CC1101_REG_FSCAL3           0x23u /* Frekans sentezleyici kalibrasyon 3 */
#define CC1101_REG_FSCAL2           0x24u /* Frekans sentezleyici kalibrasyon 2 */
#define CC1101_REG_FSCAL1           0x25u /* Frekans sentezleyici kalibrasyon 1 */
#define CC1101_REG_FSCAL0           0x26u /* Frekans sentezleyici kalibrasyon 0 */
#define CC1101_REG_RCCTRL1          0x27u /* RC osilator yapilandirmasi 1     */
#define CC1101_REG_RCCTRL0          0x28u /* RC osilator yapilandirmasi 0     */
#define CC1101_REG_FSTEST           0x29u /* Frekans sentezleyici kalibrasyon testi */
#define CC1101_REG_PTEST            0x2Au /* Uretim testi                     */
#define CC1101_REG_AGCTEST          0x2Bu /* AGC testi                        */
#define CC1101_REG_TEST2            0x2Cu /* Cesitli test ayarlari 2          */
#define CC1101_REG_TEST1            0x2Du /* Cesitli test ayarlari 1          */
#define CC1101_REG_TEST0            0x2Eu /* Cesitli test ayarlari 0          */

#define CC1101_NUM_CONFIG_REGS      47u   /* 0x00..0x2E dahil                 */

/* ------------------------------------------------------------------ */
/* Komut strobe'lari 0x30 - 0x3D (14 adres; 0x3C ayrilmistir)          */
/* ------------------------------------------------------------------ */
#define CC1101_STROBE_SRES          0x30u /* Sifirlama                        */
#define CC1101_STROBE_SFSTXON       0x31u /* Frekans sentezleyici kalibrasyon + TX hazirlik */
#define CC1101_STROBE_SXOFF         0x32u /* Kristal osilatoru kapat          */
#define CC1101_STROBE_SCAL          0x33u /* Frekans sentezleyici kalibrasyonu */
#define CC1101_STROBE_SRX           0x34u /* RX'e gec (CCA_MODE'e gore)       */
#define CC1101_STROBE_STX           0x35u /* TX'e gec (CCA_MODE'e gore)       */
#define CC1101_STROBE_SIDLE         0x36u /* IDLE durumuna gec                */
#define CC1101_STROBE_SWOR          0x37u /* Otomatik RX polled uyku (WOR)    */
#define CC1101_STROBE_SPWD          0x38u /* Tam guc dusurme (power down)     */
#define CC1101_STROBE_SFRX          0x39u /* RX FIFO temizle                  */
#define CC1101_STROBE_SFTX          0x3Au /* TX FIFO temizle                  */
#define CC1101_STROBE_SWORRST       0x3Bu /* WOR timer'i EVENT0+1'e sifirla   */
#define CC1101_STROBE_RESERVED_3C   0x3Cu /* Ayrilmis (kullanilmaz)           */
#define CC1101_STROBE_SNOP          0x3Du /* Islem yok (durum byte okuma)     */

#define CC1101_NUM_STROBE_ADDRS     14u   /* 0x30..0x3D dahil                 */

/* ------------------------------------------------------------------ */
/* Durum register'lari (burst bit = 1 ile okunur: adres | 0xC0)        */
/* ------------------------------------------------------------------ */
#define CC1101_SREG_PARTNUM         0x30u /* Chip ID bolum numarasi (0x00)    */
#define CC1101_SREG_VERSION         0x31u /* Chip ID versiyonu (0x14 / 0x04)  */
#define CC1101_SREG_FREQEST         0x32u /* Frekans offset tahmini           */
#define CC1101_SREG_LQI             0x33u /* Demodulator link kalitesi        */
#define CC1101_SREG_RSSI            0x34u /* Alinan sinyal gucu (ham)         */
#define CC1101_SREG_MARCSTATE       0x35u /* Ana radyo durum makinesi         */
#define CC1101_SREG_WORTIME1        0x36u /* WOR timer ust byte               */
#define CC1101_SREG_WORTIME0        0x37u /* WOR timer alt byte               */
#define CC1101_SREG_PKTSTATUS       0x38u /* GDOx durumu ve paket durumu      */
#define CC1101_SREG_VCO_VC_DAC      0x39u /* PLL kalibrasyon akim DAC degeri  */
#define CC1101_SREG_TXBYTES         0x3Au /* TX FIFO doluluk + underflow      */
#define CC1101_SREG_RXBYTES         0x3Bu /* RX FIFO doluluk + overflow       */
#define CC1101_SREG_RCCTRL1_STATUS  0x3Cu /* Son RC kalibrasyon sonucu 1      */
#define CC1101_SREG_RCCTRL0_STATUS  0x3Du /* Son RC kalibrasyon sonucu 0      */

/* FIFO ve PATABLE burst adresleri */
#define CC1101_REG_PATABLE          0x3Eu /* 8 byte PA guc tablosu            */
#define CC1101_REG_FIFO             0x3Fu /* TX/RX FIFO (64 byte ayri)        */
#define CC1101_FIFO_SIZE            64u

/* ------------------------------------------------------------------ */
/* MARCSTATE durum kodlari (SLEEP .. TXFIFO_UNDERFLOW, 23 durum)       */
/* ------------------------------------------------------------------ */
typedef enum {
    CC1101_MARC_SLEEP             = 0x00,
    CC1101_MARC_IDLE              = 0x01,
    CC1101_MARC_XOFF              = 0x02,
    CC1101_MARC_VCOON_MC          = 0x03,
    CC1101_MARC_REGON_MC          = 0x04,
    CC1101_MARC_MANCAL            = 0x05,
    CC1101_MARC_VCOON             = 0x06,
    CC1101_MARC_REGON             = 0x07,
    CC1101_MARC_STARTCAL          = 0x08,
    CC1101_MARC_BWBOOST           = 0x09,
    CC1101_MARC_FS_LOCK           = 0x0A,
    CC1101_MARC_IFADCON           = 0x0B,
    CC1101_MARC_ENDCAL            = 0x0C,
    CC1101_MARC_RX                = 0x0D,
    CC1101_MARC_RX_END            = 0x0E,
    CC1101_MARC_RX_RST            = 0x0F,
    CC1101_MARC_TXRX_SWITCH       = 0x10,
    CC1101_MARC_RXFIFO_OVERFLOW   = 0x11,
    CC1101_MARC_FSTXON            = 0x12,
    CC1101_MARC_TX                = 0x13,
    CC1101_MARC_TX_END            = 0x14,
    CC1101_MARC_RXTX_SWITCH       = 0x15,
    CC1101_MARC_TXFIFO_UNDERFLOW  = 0x16
} cc1101_marcstate_t;

/* ------------------------------------------------------------------ */
/* Bit maskeleri / alan konumlari                                      */
/* ------------------------------------------------------------------ */
/* Durum byte (her SPI isleminde MISO'dan gelen ilk byte) */
#define CC1101_STATUS_CHIP_RDYn     0x80u
#define CC1101_STATUS_STATE_MASK    0x70u
#define CC1101_STATUS_FIFO_BYTES_MASK 0x0Fu

/* IOCFGx degerleri */
#define CC1101_IOCFG_RX_FIFO_THR    0x00u /* RX FIFO esik ustunde             */
#define CC1101_IOCFG_TX_FIFO_THR    0x02u /* TX FIFO esik ustunde             */
#define CC1101_IOCFG_PKT_SYNC       0x06u /* Sync alindi/gonderildi, paket sonunda duser */
#define CC1101_IOCFG_ASYNC_SERIAL   0x0Du /* Asenkron seri veri (OOK)         */
#define CC1101_IOCFG_CARRIER_SENSE  0x0Eu /* Carrier sense                    */
#define CC1101_IOCFG_HIGHZ          0x2Eu /* Yuksek empedans (uc durumlu)     */
#define CC1101_IOCFG_CHIP_RDYN      0x29u /* Chip ready (aktif dusuk)         */
#define CC1101_IOCFG_GDO_INV        0x40u /* Cikis tersleme biti              */

/* PKTCTRL1 */
#define CC1101_PKTCTRL1_PQT_MASK    0xE0u
#define CC1101_PKTCTRL1_CRC_AUTOFLUSH 0x08u
#define CC1101_PKTCTRL1_APPEND_STATUS 0x04u
#define CC1101_PKTCTRL1_ADR_CHK_MASK 0x03u

/* PKTCTRL0 */
#define CC1101_PKTCTRL0_WHITE_DATA  0x40u
#define CC1101_PKTCTRL0_PKT_FORMAT_MASK 0x30u
#define CC1101_PKTCTRL0_PKT_FORMAT_POS  4
#define CC1101_PKTCTRL0_CRC_EN      0x04u
#define CC1101_PKTCTRL0_LENGTH_MASK 0x03u
#define CC1101_PKT_FORMAT_NORMAL    0x00u
#define CC1101_PKT_FORMAT_ASYNC     0x03u
#define CC1101_LENGTH_FIXED         0x00u
#define CC1101_LENGTH_VARIABLE      0x01u
#define CC1101_LENGTH_INFINITE      0x02u

/* MDMCFG2 */
#define CC1101_MDMCFG2_DEM_DCFILT_OFF 0x80u
#define CC1101_MDMCFG2_MOD_MASK     0x70u
#define CC1101_MDMCFG2_MOD_POS      4
#define CC1101_MDMCFG2_MANCHESTER   0x08u
#define CC1101_MDMCFG2_SYNC_MASK    0x07u
#define CC1101_MOD_FORMAT_2FSK             0x00u
#define CC1101_MOD_FORMAT_GFSK             0x01u
#define CC1101_MOD_FORMAT_OOK              0x03u
#define CC1101_MOD_FORMAT_4FSK             0x04u
#define CC1101_MOD_FORMAT_MSK              0x07u

/* MDMCFG4: CHANBW_E[7:6], CHANBW_M[5:4], DRATE_E[3:0] */
#define CC1101_MDMCFG4_CHANBW_MASK  0xF0u
#define CC1101_MDMCFG4_DRATE_E_MASK 0x0Fu

/* MDMCFG1: FEC[7], NUM_PREAMBLE[6:4], CHANSPC_E[1:0] */
#define CC1101_MDMCFG1_FEC_EN       0x80u
#define CC1101_MDMCFG1_PREAMBLE_MASK 0x70u
#define CC1101_MDMCFG1_CHANSPC_E_MASK 0x03u

/* DEVIATN: E[6:4], M[2:0] */
#define CC1101_DEVIATN_E_POS        4
#define CC1101_DEVIATN_M_MASK       0x07u

/* MCSM2 */
#define CC1101_MCSM2_RX_TIME_RSSI   0x10u
#define CC1101_MCSM2_RX_TIME_QUAL   0x08u
#define CC1101_MCSM2_RX_TIME_MASK   0x07u

/* MCSM1: CCA_MODE[5:4], RXOFF_MODE[3:2], TXOFF_MODE[1:0] */
#define CC1101_MCSM1_CCA_MASK       0x30u
#define CC1101_MCSM1_CCA_POS        4
#define CC1101_MCSM1_RXOFF_MASK     0x0Cu
#define CC1101_MCSM1_RXOFF_POS      2
#define CC1101_MCSM1_TXOFF_MASK     0x03u
#define CC1101_CCA_ALWAYS           0x00u
#define CC1101_CCA_RSSI_BELOW       0x01u
#define CC1101_CCA_UNLESS_RX        0x02u
#define CC1101_CCA_RSSI_AND_NOT_RX  0x03u
#define CC1101_TXOFF_IDLE           0x00u
#define CC1101_TXOFF_FSTXON         0x01u
#define CC1101_TXOFF_TX             0x02u
#define CC1101_TXOFF_RX             0x03u

/* MCSM0: FS_AUTOCAL[5:4], PO_TIMEOUT[3:2] */
#define CC1101_MCSM0_FS_AUTOCAL_MASK 0x30u
#define CC1101_MCSM0_AUTOCAL_IDLE_TO_RXTX 0x10u

/* PKTSTATUS */
#define CC1101_PKTSTATUS_CRC_OK     0x80u
#define CC1101_PKTSTATUS_CS         0x40u
#define CC1101_PKTSTATUS_PQT        0x20u
#define CC1101_PKTSTATUS_CCA        0x10u
#define CC1101_PKTSTATUS_SFD        0x08u

/* TXBYTES / RXBYTES */
#define CC1101_FIFO_BYTES_MASK      0x7Fu
#define CC1101_TXBYTES_UNDERFLOW    0x80u
#define CC1101_RXBYTES_OVERFLOW     0x80u

/* WORCTRL: EVENT1[6:4], RC_CAL[3], WOR_RES[1:0] */
#define CC1101_WORCTRL_EVENT1_MASK  0x70u
#define CC1101_WORCTRL_RC_PD        0x08u
#define CC1101_WORCTRL_RC_CAL       0x08u
#define CC1101_WORCTRL_WOR_RES_MASK 0x03u

/* FREND0: PA_POWER[2:0] */
#define CC1101_FREND0_PA_POWER_MASK 0x07u

#ifdef __cplusplus
}
#endif

#endif /* CC1101_REGS_H */
