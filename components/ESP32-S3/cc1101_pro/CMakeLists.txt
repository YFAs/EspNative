idf_component_register(
    SRCS
        "src/cc1101_hal.c"
        "src/cc1101_rf.c"
        "src/cc1101_mac.c"
    INCLUDE_DIRS
        "include"
    REQUIRES
        esp_driver_spi
        esp_driver_gpio
        esp_driver_gptimer
        esp_timer
        esp_rom
        freertos
)

target_compile_options(${COMPONENT_LIB} PRIVATE -Wall -Wextra -Werror)
