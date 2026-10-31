// Arduino-ESP32 (3.x) compatibility: the parts of esp32-hal and ESP-IDF that sketches and libraries
// commonly reach for, implemented on the Tinker Fox HAL. Included by Arduino.h on ESP32 boards.
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

#include "esp_idf_version.h"
#include "esp_arduino_version.h"
#include "esp32-hal-log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "freertos/queue.h"
#include "esp32-hal-rmt.h"
#include "esp32-hal-timer.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_sleep.h"
#include "driver/gpio.h"

#ifndef ARDUINO_RUNNING_CORE
#define ARDUINO_RUNNING_CORE 1
#endif
#ifndef ARDUINO_EVENT_RUNNING_CORE
#define ARDUINO_EVENT_RUNNING_CORE 1
#endif
#ifndef CONFIG_FREERTOS_HZ
#define CONFIG_FREERTOS_HZ 1000
#endif
#ifndef SOC_GPIO_PIN_COUNT
#define SOC_GPIO_PIN_COUNT 40
#endif

#ifdef __cplusplus
extern "C" {
#endif
/** Drives a WS2812 RGB LED (the S3/C6 boards' on-board one: pass RGB_BUILTIN or its GPIO). */
void rgbLedWrite(uint8_t pin, uint8_t red, uint8_t green, uint8_t blue);
#define neopixelWrite rgbLedWrite
#ifdef __cplusplus
}
#endif
#ifndef ESP_REG
#define ESP_REG(addr) (*((volatile uint32_t *)(addr)))
#endif

#ifdef __cplusplus
extern "C" {
#endif
/** Pins where ESP32 only reads (34–39). */
static inline bool digitalPinCanOnlyInput(uint8_t pin) { return pin >= 34 && pin <= 39; }
#ifdef __cplusplus
}
#endif
