// ESP8266 NodeMCU (ESP-12E) pin map, matching the ESP8266 Arduino core's "nodemcu" variant.
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP8266EX"
#ifndef F_CPU
#define F_CPU 80000000L
#endif
/** The chip's ADC reads 0–1.0 V; boards add their own divider in front of A0. */
#define ADC_FULL_SCALE_MV 1000
#define ADC_DEFAULT_BITS 10
#define TF_ADC_PIN 17

#define NUM_DIGITAL_PINS 17
#define NUM_ANALOG_INPUTS 1
#define EXTERNAL_NUM_INTERRUPTS 16
#define digitalPinIsValid(p) ((p) <= 17 && ((p) < 6 || (p) > 11))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) ((p) < 16)

// Blue LED on GPIO2 (D4), lit when LOW.
static const uint8_t LED_BUILTIN = 2;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t D0 = 16;
static const uint8_t D1 = 5;
static const uint8_t D2 = 4;
static const uint8_t D3 = 0;
static const uint8_t D4 = 2;
static const uint8_t D5 = 14;
static const uint8_t D6 = 12;
static const uint8_t D7 = 13;
static const uint8_t D8 = 15;
static const uint8_t D9 = 3;
static const uint8_t D10 = 1;

static const uint8_t TX = 1;
static const uint8_t RX = 3;
static const uint8_t SDA = 4;
static const uint8_t SCL = 5;
static const uint8_t SS = 15;
static const uint8_t MOSI = 13;
static const uint8_t MISO = 12;
static const uint8_t SCK = 14;
static const uint8_t A0 = 17;
