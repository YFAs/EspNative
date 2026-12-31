idf_component_register(
    SRCS "ds18b20.c"
    INCLUDE_DIRS "include"
    REQUIRES
        esp_driver_gpio
        esp_common
    PRIV_REQUIRES
        esp_driver_rmt
        esp_timer
        freertos
        heap
        log
        soc
)
