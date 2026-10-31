// ESP32-H2-DevKitM-1 pin map (Arduino-ESP32's "esp32h2" variant). No Wi-Fi radio.
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-H2"
#ifndef F_CPU
#define F_CPU 96000000L
#endif
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 28
#define NUM_ANALOG_INPUTS 5
#define EXTERNAL_NUM_INTERRUPTS 28
#define digitalPinIsValid(p) ((p) < 28 && ((p) < 15 || (p) > 21))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

// WS2812 RGB LED on GPIO8.
#define PIN_RGB_LED 8
#define RGB_BUILTIN (PIN_RGB_LED + 28)
#define RGB_BRIGHTNESS 64
static const uint8_t LED_BUILTIN = PIN_RGB_LED;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 24;
static const uint8_t RX = 23;
static const uint8_t SDA = 12;
static const uint8_t SCL = 22;
static const uint8_t SS = 0;
static const uint8_t MOSI = 25;
static const uint8_t MISO = 11;
static const uint8_t SCK = 10;

static const uint8_t A0 = 1;
static const uint8_t A1 = 2;
static const uint8_t A2 = 3;
static const uint8_t A3 = 4;
static const uint8_t A4 = 5;
