// Arduino core for Tinker Fox's API-level boards (ESP32, ESP8266…), built to WebAssembly.
// The standard classes come from ArduinoCore-API (api/, LGPL-2.1); hardware goes through tf_hal.h.
#pragma once

#include "api/ArduinoAPI.h"
#include "tf_hal.h"
#include "pins_arduino.h"
#include "pgmspace.h"
#ifdef ESP32
#include "esp32-hal.h"
#endif

#ifndef clockCyclesPerMicrosecond
#define clockCyclesPerMicrosecond() (F_CPU / 1000000L)
#endif
#ifndef clockCyclesToMicroseconds
#define clockCyclesToMicroseconds(a) ((a) / clockCyclesPerMicrosecond())
#endif
#ifndef microsecondsToClockCycles
#define microsecondsToClockCycles(a) ((a) * clockCyclesPerMicrosecond())
#endif
#ifndef digitalPinToInterrupt
#define digitalPinToInterrupt(p) (p)
#endif
#ifndef digitalPinToPort
#define digitalPinToPort(p) (0)
#endif
#ifndef digitalPinToBitMask
#define digitalPinToBitMask(p) (1UL << ((p) & 31))
#endif
#ifndef portInputRegister
#define portInputRegister(port) ((volatile uint32_t *)0)
#endif
#ifndef portOutputRegister
#define portOutputRegister(port) ((volatile uint32_t *)0)
#endif
#ifndef portModeRegister
#define portModeRegister(port) ((volatile uint32_t *)0)
#endif
#ifndef NOT_A_PIN
#define NOT_A_PIN 0
#endif
#ifndef NOT_AN_INTERRUPT
#define NOT_AN_INTERRUPT (-1)
#endif
#ifndef interrupts
#define interrupts() ((void)0)
#endif
#ifndef noInterrupts
#define noInterrupts() ((void)0)
#endif
#ifndef sei
#define sei() ((void)0)
#endif
#ifndef cli
#define cli() ((void)0)
#endif
#ifndef _BV
#define _BV(bit) (1UL << (bit))
#endif
#ifndef bit
#define bit(b) (1UL << (b))
#endif
#ifndef lowByte
#define lowByte(w) ((uint8_t)((w) & 0xff))
#endif
#ifndef highByte
#define highByte(w) ((uint8_t)((w) >> 8))
#endif
#ifndef bitRead
#define bitRead(value, bit) (((value) >> (bit)) & 0x01)
#endif
#ifndef bitSet
#define bitSet(value, bit) ((value) |= (1UL << (bit)))
#endif
#ifndef bitClear
#define bitClear(value, bit) ((value) &= ~(1UL << (bit)))
#endif
#ifndef bitToggle
#define bitToggle(value, bit) ((value) ^= (1UL << (bit)))
#endif
#ifndef bitWrite
#define bitWrite(value, bit, bitvalue) ((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))
#endif
#ifndef constrain
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
#endif
#ifndef sq
#define sq(x) ((x) * (x))
#endif
#ifndef radians
#define radians(deg) ((deg) * DEG_TO_RAD)
#endif
#ifndef degrees
#define degrees(rad) ((rad) * RAD_TO_DEG)
#endif
#ifndef _NOP
#define _NOP() ((void)0)
#endif
#ifndef IRAM_ATTR
#define IRAM_ATTR
#endif
#ifndef ICACHE_RAM_ATTR
#define ICACHE_RAM_ATTR
#endif
#ifndef DRAM_ATTR
#define DRAM_ATTR
#endif
// RTC memory survives deep sleep and esp_restart(): the simulator keeps this section across reboots.
#ifndef RTC_DATA_ATTR
#define RTC_DATA_ATTR __attribute__((section("rtc_data")))
#endif
#ifndef RTC_NOINIT_ATTR
#define RTC_NOINIT_ATTR __attribute__((section("rtc_data")))
#endif

#ifdef __cplusplus
using namespace arduino;

// Integer modes and levels for ::pinMode(pin, mode) (RadioLib's HAL, for one), which doesn't see the
// arduino:: overloads from Compat.h. Templates, so int / bool / enum calls keep their exact overloads and
// long or unsigned values aren't ambiguous.
#include <type_traits>
template <typename T, typename = typename std::enable_if<std::is_integral<T>::value>::type>
inline void pinMode(pin_size_t pin, T mode) { pinMode(pin, (PinMode)mode); }
template <typename T, typename = typename std::enable_if<std::is_integral<T>::value>::type>
inline void digitalWrite(pin_size_t pin, T status) { digitalWrite(pin, (PinStatus)status); }
template <typename T, typename = typename std::enable_if<std::is_integral<T>::value>::type>
inline void attachInterrupt(pin_size_t pin, voidFuncPtr fn, T mode) { attachInterrupt(pin, fn, (PinStatus)mode); }

#include "HardwareSerial.h"
#include "tf_extras.h"

// The ArduinoCore-API helpers take pin_size_t; keep int-friendly overloads for older sketches.
inline long random(long howsmall, long howbig, int) { return random(howsmall, howbig); }
#endif
