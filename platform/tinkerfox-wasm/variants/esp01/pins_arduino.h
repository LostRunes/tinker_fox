// ESP-01 / ESP-01S (ESP8266) pin map: GPIO0, GPIO2 and the TX/RX pins (GPIO1/3).
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "ESP8266EX"
#ifndef F_CPU
#define F_CPU 80000000L
#endif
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

// ESP-01S: blue LED on GPIO2, lit when LOW (the original ESP-01 has it on GPIO1/TX).
static const uint8_t LED_BUILTIN = 2;
#define BUILTIN_LED LED_BUILTIN
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 1;
static const uint8_t RX = 3;
static const uint8_t SDA = 0;
static const uint8_t SCL = 2;
static const uint8_t A0 = 17;
