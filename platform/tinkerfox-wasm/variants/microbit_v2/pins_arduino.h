// BBC micro:bit V2 (nRF52833). Pin numbers are the edge-connector numbers P0–P20, as in the nRF5 Arduino
// core; the on-board extras follow its V2 variant. The 5×5 LED matrix is on virtual GPIOs 100–124.
#pragma once
#include <stdint.h>

#define TF_CHIP_MODEL "nRF52833"
#ifndef F_CPU
#define F_CPU 64000000L
#endif
#define ADC_FULL_SCALE_MV 3300
#define ADC_DEFAULT_BITS 10

#define NUM_DIGITAL_PINS 30
#define NUM_ANALOG_INPUTS 6
#define digitalPinIsValid(p) ((p) >= 0 && (p) < NUM_DIGITAL_PINS)
#define digitalPinCanOutput(p) digitalPinIsValid(p)
#define analogInputToDigitalPin(p) (p)
#define digitalPinHasPWM(p) digitalPinIsValid(p)
#define digitalPinToInterrupt(p) (p)

#define TF_MATRIX_BASE 100
#define TF_MATRIX_W 5
#define TF_MATRIX_H 5

static const uint8_t A0 = 0;
static const uint8_t A1 = 1;
static const uint8_t A2 = 2;
static const uint8_t A3 = 3;
static const uint8_t A4 = 4;
static const uint8_t A5 = 10;

#define PIN_BUTTON_A 5
#define PIN_BUTTON_B 11
#define PIN_LOGO 26
#define PIN_SPEAKER 27
#define PIN_MIC_RUN 28
#define PIN_MIC 29
static const uint8_t BUTTON_A = PIN_BUTTON_A;
static const uint8_t BUTTON_B = PIN_BUTTON_B;
static const uint8_t LED_BUILTIN = TF_MATRIX_BASE + 12; // centre of the matrix
#define LED_BUILTIN LED_BUILTIN

static const uint8_t TX = 0;
static const uint8_t RX = 1;
static const uint8_t SDA = 20;
static const uint8_t SCL = 19;
static const uint8_t MOSI = 15;
static const uint8_t MISO = 14;
static const uint8_t SCK = 13;
static const uint8_t SS = 16;
