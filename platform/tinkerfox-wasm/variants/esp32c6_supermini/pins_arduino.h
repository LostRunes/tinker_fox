// ESP32-C6 SuperMini pin map (GPIO0–23; LED on GPIO15, RGB LED on GPIO8).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-C6"
#ifndef F_CPU
#define F_CPU 160000000L
#endif
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 31
#define NUM_ANALOG_INPUTS 7
#define EXTERNAL_NUM_INTERRUPTS 31
#define digitalPinIsValid(p) ((p) < 31 && ((p) < 24 || (p) > 30))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

// Yellow LED on GPIO15 (lit HIGH) and a WS2812 on GPIO8.
#define PIN_RGB_LED 8
#define RGB_BUILTIN (PIN_RGB_LED + 31)
#define RGB_BRIGHTNESS 64
static const uint8_t LED_BUILTIN = 15;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 16;
static const uint8_t RX = 17;
static const uint8_t SDA = 20;
static const uint8_t SCL = 19;
static const uint8_t SS = 18;
static const uint8_t MOSI = 22;
static const uint8_t MISO = 21;
static const uint8_t SCK = 23;

static const uint8_t A0 = 0;
static const uint8_t A1 = 1;
static const uint8_t A2 = 2;
static const uint8_t A3 = 3;
static const uint8_t A4 = 4;
static const uint8_t A5 = 5;
static const uint8_t A6 = 6;
