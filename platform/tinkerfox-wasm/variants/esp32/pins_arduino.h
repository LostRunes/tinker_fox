// ESP32 (WROOM-32 DevKit) pin map, matching Arduino-ESP32's "esp32" variant.
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-D0WD-V3"
#ifndef F_CPU
#define F_CPU 240000000L
#endif
/** analogRead full scale with the default 11 dB attenuation. */
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 40
#define NUM_ANALOG_INPUTS 16
#define EXTERNAL_NUM_INTERRUPTS 40
#define digitalPinIsValid(p) ((p) < 40 && (p) != 20 && (p) != 24 && ((p) < 28 || (p) > 31))
#define digitalPinCanOutput(p) ((p) < 34 && digitalPinIsValid(p))
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

static const uint8_t LED_BUILTIN = 2;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 1;
static const uint8_t RX = 3;
static const uint8_t SDA = 21;
static const uint8_t SCL = 22;
static const uint8_t SS = 5;
static const uint8_t MOSI = 23;
static const uint8_t MISO = 19;
static const uint8_t SCK = 18;

static const uint8_t A0 = 36;
static const uint8_t A3 = 39;
static const uint8_t A4 = 32;
static const uint8_t A5 = 33;
static const uint8_t A6 = 34;
static const uint8_t A7 = 35;
static const uint8_t A10 = 4;
static const uint8_t A11 = 0;
static const uint8_t A12 = 2;
static const uint8_t A13 = 15;
static const uint8_t A14 = 13;
static const uint8_t A15 = 12;
static const uint8_t A16 = 14;
static const uint8_t A17 = 27;
static const uint8_t A18 = 25;
static const uint8_t A19 = 26;

static const uint8_t T0 = 4;
static const uint8_t T1 = 0;
static const uint8_t T2 = 2;
static const uint8_t T3 = 15;
static const uint8_t T4 = 13;
static const uint8_t T5 = 12;
static const uint8_t T6 = 14;
static const uint8_t T7 = 27;
static const uint8_t T8 = 33;
static const uint8_t T9 = 32;

static const uint8_t DAC1 = 25;
static const uint8_t DAC2 = 26;
