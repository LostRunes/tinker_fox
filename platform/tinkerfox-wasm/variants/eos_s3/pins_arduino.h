// QuickLogic EOS S3 (Thing Plus): Cortex-M4F side. Pins are the IO_x numbers; IO_4–IO_7 reach the eFPGA.
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "EOS S3"
#ifndef F_CPU
#define F_CPU 80000000L
#endif
#define ADC_FULL_SCALE_MV 3300
#define ADC_DEFAULT_BITS 10

#define NUM_DIGITAL_PINS 46
#define NUM_ANALOG_INPUTS 0
#define digitalPinIsValid(p) ((p) >= 0 && (p) < NUM_DIGITAL_PINS)
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinIsValid(p)
#define digitalPinToInterrupt(p) (p)

static const uint8_t LED_BUILTIN = 21;
#define LED_BUILTIN LED_BUILTIN
static const uint8_t TX = 44;
static const uint8_t RX = 45;
static const uint8_t SDA = 0;
static const uint8_t SCL = 1;
static const uint8_t MOSI = 38;
static const uint8_t MISO = 36;
static const uint8_t SCK = 34;
static const uint8_t SS = 39;
