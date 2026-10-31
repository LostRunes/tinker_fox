// STM32F411CE "Black Pill" (WeAct) pin map in STM32duino's style: PA0–PA15 are 0–15, PB0–PB15 are 16–31,
// PC13–PC15 are 45–47 (the simulator's GPIO numbers).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "STM32F411CE"
#ifndef F_CPU
#define F_CPU 100000000L
#endif
#define ADC_FULL_SCALE_MV 3300
#define ADC_DEFAULT_BITS 10
// The KEY button on PA0 (pressed = LOW).
#define USER_BTN PA0

#define NUM_DIGITAL_PINS 48
#define NUM_ANALOG_INPUTS 10
#define digitalPinIsValid(p) ((p) < 32 || ((p) >= 45 && (p) <= 47))
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinIsValid(p)

#define PA0 0
#define PA1 1
#define PA2 2
#define PA3 3
#define PA4 4
#define PA5 5
#define PA6 6
#define PA7 7
#define PA8 8
#define PA9 9
#define PA10 10
#define PA11 11
#define PA12 12
#define PA13 13
#define PA14 14
#define PA15 15
#define PB0 16
#define PB1 17
#define PB2 18
#define PB3 19
#define PB4 20
#define PB5 21
#define PB6 22
#define PB7 23
#define PB8 24
#define PB9 25
#define PB10 26
#define PB11 27
#define PB12 28
#define PB13 29
#define PB14 30
#define PB15 31
#define PC13 45
#define PC14 46
#define PC15 47

// Green LED on PC13, lit when LOW.
static const uint8_t LED_BUILTIN = PC13;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN
#define LED_GREEN LED_BUILTIN

static const uint8_t TX = PA9;
static const uint8_t RX = PA10;
static const uint8_t SDA = PB7;
static const uint8_t SCL = PB6;
static const uint8_t SS = PA4;
static const uint8_t MOSI = PA7;
static const uint8_t MISO = PA6;
static const uint8_t SCK = PA5;

static const uint8_t A0 = PA0;
static const uint8_t A1 = PA1;
static const uint8_t A2 = PA2;
static const uint8_t A3 = PA3;
static const uint8_t A4 = PA4;
static const uint8_t A5 = PA5;
static const uint8_t A6 = PA6;
static const uint8_t A7 = PA7;
static const uint8_t A8 = PB0;
static const uint8_t A9 = PB1;
