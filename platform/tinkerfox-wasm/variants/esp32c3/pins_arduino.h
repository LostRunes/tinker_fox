// ESP32-C3 SuperMini pin map (Arduino-ESP32's "nologo_esp32c3_super_mini" variant).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-C3"
#ifndef F_CPU
#define F_CPU 160000000L
#endif
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 22
#define NUM_ANALOG_INPUTS 6
#define EXTERNAL_NUM_INTERRUPTS 22
#define digitalPinIsValid(p) ((p) < 22 && ((p) < 11 || (p) > 19))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

// Blue LED on GPIO8, lit when the pin is LOW.
static const uint8_t LED_BUILTIN = 8;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 21;
static const uint8_t RX = 20;
static const uint8_t SDA = 8;
static const uint8_t SCL = 9;
static const uint8_t SS = 7;
static const uint8_t MOSI = 6;
static const uint8_t MISO = 5;
static const uint8_t SCK = 4;

static const uint8_t A0 = 0;
static const uint8_t A1 = 1;
static const uint8_t A2 = 2;
static const uint8_t A3 = 3;
static const uint8_t A4 = 4;
static const uint8_t A5 = 5;
