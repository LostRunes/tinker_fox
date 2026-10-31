// Seeed Studio XIAO ESP32C3 pin map (Arduino-ESP32's "XIAO_ESP32C3" variant).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-C3"
#ifndef F_CPU
#define F_CPU 160000000L
#endif
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 22
#define NUM_ANALOG_INPUTS 4
#define EXTERNAL_NUM_INTERRUPTS 22
#define digitalPinIsValid(p) ((p) < 22 && ((p) < 11 || (p) > 19))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

static const uint8_t TX = 21;
static const uint8_t RX = 20;
static const uint8_t SDA = 6;
static const uint8_t SCL = 7;
static const uint8_t SS = 20;
static const uint8_t MOSI = 10;
static const uint8_t MISO = 9;
static const uint8_t SCK = 8;

static const uint8_t A0 = 2;
static const uint8_t A1 = 3;
static const uint8_t A2 = 4;
static const uint8_t A3 = 5;

static const uint8_t D0 = 2;
static const uint8_t D1 = 3;
static const uint8_t D2 = 4;
static const uint8_t D3 = 5;
static const uint8_t D4 = 6;
static const uint8_t D5 = 7;
static const uint8_t D6 = 21;
static const uint8_t D7 = 20;
static const uint8_t D8 = 8;
static const uint8_t D9 = 9;
static const uint8_t D10 = 10;
