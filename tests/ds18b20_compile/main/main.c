#include <assert.h>
#include <stdint.h>

#include "ds18b20.h"

void app_main(void)
{
    /* Dallas/Maxim datasheet scratchpad example: +85.0 C, CRC = 0x1C. */
    const uint8_t scratchpad[DS18B20_SCRATCHPAD_SIZE] = {
        0x50U, 0x05U, 0x4BU, 0x46U, 0x7FU, 0xFFU, 0x0CU, 0x10U, 0x1CU
    };

    assert(ds18b20_crc8(scratchpad, DS18B20_SCRATCHPAD_SIZE - 1U, 0U) == scratchpad[8]);
    assert(ds18b20_scratchpad_to_celsius(scratchpad) == 85.0f);

    /* Signed two's-complement temperature path: -10.125 C at 12-bit resolution. */
    const uint8_t negative_scratchpad[DS18B20_SCRATCHPAD_SIZE] = {
        0x5EU, 0xFFU, 0x4BU, 0x46U, 0x7FU, 0xFFU, 0x0CU, 0x10U, 0x00U
    };
    assert(ds18b20_scratchpad_to_celsius(negative_scratchpad) == -10.125f);
}
