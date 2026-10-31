// Board-family extras on top of the Arduino API: ESP32's LEDC PWM, ADC and DAC helpers, the ESP
// object, and small ESP-IDF compatibility pieces that popular sketches and libraries call.
#pragma once
#include <stdint.h>
#include <stdbool.h>

typedef enum { ADC_0db, ADC_2_5db, ADC_6db, ADC_11db } adc_attenuation_t;
#define ADC_ATTENDB_MAX ADC_11db

#ifdef __cplusplus
extern "C" {
#endif

// ── ADC ─────────────────────────────────────────────────────────────────────
void analogReadResolution(uint8_t bits);
void analogSetAttenuation(adc_attenuation_t attenuation);
void analogSetPinAttenuation(uint8_t pin, adc_attenuation_t attenuation);
uint32_t analogReadMilliVolts(uint8_t pin);

// ── DAC (ESP32 GPIO25/26) ───────────────────────────────────────────────────
void dacWrite(uint8_t pin, uint8_t value);
void dacDisable(uint8_t pin);

// ── LEDC PWM: Arduino-ESP32 2.x (channels) and 3.x (pins) APIs ─────────────
uint32_t ledcSetup(uint8_t channel, uint32_t freq, uint8_t resolutionBits);
void ledcAttachPin(uint8_t pin, uint8_t channel);
void ledcDetachPin(uint8_t pin);
bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t resolutionBits);
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t resolutionBits, uint8_t channel);
bool ledcDetach(uint8_t pin);
/** Writes a duty to a channel (2.x) or a pin (3.x); both share one number space here. */
bool ledcWrite(uint8_t pinOrChannel, uint32_t duty);
uint32_t ledcRead(uint8_t pinOrChannel);
uint32_t ledcWriteTone(uint8_t pinOrChannel, uint32_t freq);
uint32_t ledcReadFreq(uint8_t pinOrChannel);
uint32_t ledcChangeFrequency(uint8_t pinOrChannel, uint32_t freq, uint8_t resolutionBits);

// ── Touch, Hall, temperature ────────────────────────────────────────────────
uint16_t touchRead(uint8_t pin);
int hallRead(void);
float temperatureRead(void);

// ── Misc ESP-IDF / Arduino-ESP32 functions ──────────────────────────────────
uint32_t esp_random(void);
void esp_restart(void);
unsigned long long esp_timer_get_time(void);
uint32_t getCpuFrequencyMhz(void);
bool setCpuFrequencyMhz(uint32_t mhz);
void disableCore0WDT(void);
void disableCore1WDT(void);
void enableLoopWDT(void);
void disableLoopWDT(void);

#ifdef __cplusplus
}

// analogWrite tuning: the global (2.x) and per-pin (3.x) forms.
void analogWriteResolution(uint8_t bits);
void analogWriteFrequency(uint32_t hz);
void analogWriteResolution(uint8_t pin, uint8_t bits);
void analogWriteFrequency(uint8_t pin, uint32_t hz);
// ESP8266 names.
void analogWriteRange(uint32_t range);
void analogWriteFreq(uint32_t hz);

class EspClass {
 public:
  uint32_t getFreeHeap();
  uint32_t getHeapSize();
  uint32_t getMinFreeHeap() { return getFreeHeap(); }
  uint32_t getMaxAllocHeap() { return getFreeHeap(); }
  uint32_t getPsramSize() { return 0; }
  uint32_t getFreePsram() { return 0; }
  const char *getChipModel();
  uint8_t getChipRevision() { return 3; }
  uint8_t getChipCores() { return 2; }
  uint32_t getCpuFreqMHz() { return getCpuFrequencyMhz(); }
  uint32_t getFlashChipSize() { return 4 * 1024 * 1024; }
  uint32_t getFlashChipSpeed() { return 80000000; }
  uint32_t getSketchSize() { return 300000; }
  uint32_t getFreeSketchSpace() { return 1000000; }
  uint64_t getEfuseMac() { return 0x24A1600BEEF0ULL; }
  uint32_t getChipId() { return 0x0BEEF0; }
  const char *getSdkVersion() { return "tinkerfox"; }
  uint32_t getCycleCount();
  void restart() { esp_restart(); }
  void deepSleep(uint64_t us);
};
extern EspClass ESP;

// ESP8266-style yield-friendly delay.
inline void optimistic_yield(uint32_t) {}
#endif
