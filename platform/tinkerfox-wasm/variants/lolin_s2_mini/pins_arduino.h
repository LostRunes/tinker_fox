// WEMOS LOLIN S2 Mini pin map (Arduino-ESP32's "lolin_s2_mini" variant).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-S2"
#ifndef F_CPU
#define F_CPU 240000000L
#endif
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 47
#define NUM_ANALOG_INPUTS 20
#define EXTERNAL_NUM_INTERRUPTS 47
#define digitalPinIsValid(p) ((p) < 47 && ((p) < 22 || (p) > 25) && ((p) < 27 || (p) > 32))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

// Blue LED on GPIO15.
static const uint8_t LED_BUILTIN = 15;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 43;
static const uint8_t RX = 44;
static const uint8_t SDA = 33;
static const uint8_t SCL = 35;
static const uint8_t SS = 12;
static const uint8_t MOSI = 11;
static const uint8_t MISO = 9;
static const uint8_t SCK = 7;

static const uint8_t A0 = 1;
static const uint8_t A1 = 2;
static const uint8_t A2 = 3;
static const uint8_t A3 = 4;
static const uint8_t A4 = 5;
static const uint8_t A5 = 6;
static const uint8_t A6 = 7;
static const uint8_t A7 = 8;
static const uint8_t A8 = 9;
static const uint8_t A9 = 10;
static const uint8_t A10 = 11;
static const uint8_t A11 = 12;
static const uint8_t A12 = 13;
static const uint8_t A13 = 14;
static const uint8_t A14 = 15;
static const uint8_t A15 = 16;
static const uint8_t A16 = 17;
static const uint8_t A17 = 18;
static const uint8_t A18 = 19;
static const uint8_t A19 = 20;
