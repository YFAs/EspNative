cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS
    "${CMAKE_CURRENT_LIST_DIR}/../../components/ESP32-S3/ds18b20"
)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(ds18b20_compile_test)
