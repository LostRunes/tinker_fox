// Arduino Nano ESP32 (ESP32-S3) with Arduino pin numbering: D0–D13 are 0–13, the RGB LED is 14–16,
// A0–A7 are 17–24; variant.cpp translates them to GPIO numbers (TF_PIN_REMAP).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP32-S3"
#ifndef F_CPU
#define F_CPU 240000000L
#endif
#define ADC_FULL_SCALE_MV 3100

#define NUM_DIGITAL_PINS 25
#define NUM_ANALOG_INPUTS 8
#define EXTERNAL_NUM_INTERRUPTS 25
#define digitalPinIsValid(p) ((p) < 25)
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinCanOutput(p)

static const uint8_t D0 = 0;
static const uint8_t D1 = 1;
static const uint8_t D2 = 2;
static const uint8_t D3 = 3;
static const uint8_t D4 = 4;
static const uint8_t D5 = 5;
static const uint8_t D6 = 6;
static const uint8_t D7 = 7;
static const uint8_t D8 = 8;
static const uint8_t D9 = 9;
static const uint8_t D10 = 10;
static const uint8_t D11 = 11;
static const uint8_t D12 = 12;
static const uint8_t D13 = 13;

// Orange LED on D13; the RGB LED's colours are active LOW.
static const uint8_t LED_BUILTIN = 13;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN
static const uint8_t LED_RED = 14;
static const uint8_t LED_GREEN = 15;
static const uint8_t LED_BLUE = 16;

static const uint8_t A0 = 17;
static const uint8_t A1 = 18;
static const uint8_t A2 = 19;
static const uint8_t A3 = 20;
static const uint8_t A4 = 21;
static const uint8_t A5 = 22;
static const uint8_t A6 = 23;
static const uint8_t A7 = 24;

static const uint8_t TX = 1;
static const uint8_t RX = 0;
static const uint8_t SDA = A4;
static const uint8_t SCL = A5;
static const uint8_t SS = 10;
static const uint8_t MOSI = 11;
static const uint8_t MISO = 12;
static const uint8_t SCK = 13;

// Arduino core name for the D0/D1 hardware UART.
#define Serial0 Serial1
