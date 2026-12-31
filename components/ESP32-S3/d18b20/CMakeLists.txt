# ds18b20: RMT-based DS18B20 1-Wire temperature sensor driver for ESP-IDF v6.x
#
# esp_driver_rmt  : RMT TX/RX channels and encoders (driver/rmt_tx.h, rmt_rx.h, rmt_encoder.h)
# esp_driver_gpio : open-drain / pull-up configuration of the 1-Wire GPIO
# esp_timer       : conversion timing (esp_timer_get_time)
idf_component_register(
    SRCS "ds18b20.c"
    INCLUDE_DIRS "include"
    REQUIRES esp_driver_rmt esp_driver_gpio esp_timer
)
