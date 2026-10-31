// Arduino functions on top of the Tinker Fox HAL. Sketch time only moves through tf_sleep_us()
// (delays) plus a small cost per hardware call, so busy-wait loops still let time pass.
#include "Arduino.h"
#include "esp_system.h"
#include <stdlib.h>

TfSerial Serial(0);
TfSerial Serial1(1);
TfSerial Serial2(2);
EspClass ESP;

// Simulated cost of each call, in microseconds.
static const double COST_IO = 0.1;
static const double COST_ADC = 10.0;

// ── Digital I/O ─────────────────────────────────────────────────────────────
void pinMode(pin_size_t pin, PinMode mode) {
  int m = TF_INPUT;
  switch (mode) {
    case OUTPUT: m = TF_OUTPUT; break;
    case INPUT_PULLUP: m = TF_INPUT_PULLUP; break;
    case INPUT_PULLDOWN: m = TF_INPUT_PULLDOWN; break;
    case OUTPUT_OPENDRAIN: m = TF_OUTPUT_OPEN_DRAIN; break;
    default: m = mode >= OUTPUT_2MA ? TF_OUTPUT : TF_INPUT;
  }
  tf_pwm(pin, 0, 0);
  tf_pin_mode(pin, m);
}

void digitalWrite(pin_size_t pin, PinStatus value) {
#ifdef RGB_BUILTIN
  if (pin == RGB_BUILTIN) {
    uint8_t v = value != LOW ? RGB_BRIGHTNESS : 0;
    rgbLedWrite(pin, v, v, v);
    return;
  }
#endif
  tf_digital_write(pin, value != LOW);
  tf_sleep_us(COST_IO);
}

PinStatus digitalRead(pin_size_t pin) {
  tf_sleep_us(COST_IO);
  return tf_digital_read(pin) ? HIGH : LOW;
}

// ── Analog ──────────────────────────────────────────────────────────────────
#ifdef ADC_DEFAULT_BITS
static uint8_t adcBits = ADC_DEFAULT_BITS;
#else
static uint8_t adcBits = 12;
#endif
static uint8_t pwmBits = 8;
static uint32_t pwmHz = 1000;

void analogReadResolution(uint8_t bits) { adcBits = bits < 1 ? 1 : bits > 16 ? 16 : bits; }
void analogSetAttenuation(adc_attenuation_t) {}
void analogSetPinAttenuation(uint8_t, adc_attenuation_t) {}
void analogReference(uint8_t) {}

uint32_t analogReadMilliVolts(uint8_t pin) {
  tf_sleep_us(COST_ADC);
  int mv = tf_analog_read_mv(pin);
  return mv < 0 ? 0 : mv;
}

/** ESP32 ADC at 11 dB attenuation: about 0–3.1 V full scale. */
int analogRead(pin_size_t pin) {
  double full = (1UL << adcBits) - 1;
  double v = analogReadMilliVolts(pin) / (double)ADC_FULL_SCALE_MV;
  if (v > 1) v = 1;
  return (int)(v * full + 0.5);
}

void analogWriteResolution(uint8_t bits) { pwmBits = bits; }
static uint32_t pwmRange = 0;  // ESP8266 analogWriteRange (0 = use pwmBits)
void analogWriteRange(uint32_t range) { pwmRange = range; }
void analogWriteFreq(uint32_t hz) { pwmHz = hz; }
void analogWriteFrequency(uint32_t hz) { pwmHz = hz; }
void analogWriteResolution(uint8_t, uint8_t bits) { pwmBits = bits; }
void analogWriteFrequency(uint8_t, uint32_t hz) { pwmHz = hz; }

void analogWrite(pin_size_t pin, int value) {
  double full = pwmRange ? pwmRange : (1UL << pwmBits) - 1;
  double duty = value <= 0 ? 0 : value >= full ? 1 : value / full;
#ifdef TF_IS_DAC_PIN
  // Boards with a true DAC (Due DAC0/DAC1, UNO R4 A0, SAMD21 A0) output a voltage there.
  if (TF_IS_DAC_PIN(pin)) {
    tf_dac_write_mv(pin, (int)(TF_DAC_MV(duty)));
    return;
  }
#endif
  tf_pwm(pin, pwmHz, duty);
}

void dacWrite(uint8_t pin, uint8_t value) { tf_dac_write_mv(pin, (int)(value * 3300 / 255)); }
void dacDisable(uint8_t pin) { tf_pin_mode(pin, TF_INPUT); }

// ── LEDC ────────────────────────────────────────────────────────────────────
// 2.x numbers channels, 3.x numbers pins; a table keyed by either serves both.
struct Ledc {
  int pin = -1;
  uint32_t freq = 0;
  uint8_t bits = 8;
  uint32_t duty = 0;
};
static Ledc ledcChannels[64];

static void ledcApply(Ledc &c) {
  if (c.pin < 0) return;
  double full = (double)(1UL << c.bits);
  double duty = c.duty >= full ? 1 : c.duty / full;
  tf_pwm(c.pin, c.freq, c.freq ? duty : 0);
}

uint32_t ledcSetup(uint8_t channel, uint32_t freq, uint8_t bits) {
  Ledc &c = ledcChannels[channel & 63];
  c.freq = freq;
  c.bits = bits;
  ledcApply(c);
  return freq;
}
void ledcAttachPin(uint8_t pin, uint8_t channel) {
  Ledc &c = ledcChannels[channel & 63];
  c.pin = pin;
  tf_pin_mode(pin, TF_OUTPUT);
  ledcApply(c);
}
void ledcDetachPin(uint8_t pin) {
  for (Ledc &c : ledcChannels)
    if (c.pin == pin) c.pin = -1;
  tf_pwm(pin, 0, 0);
}
bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t bits) {
  Ledc &c = ledcChannels[pin & 63];
  c = Ledc{pin, freq, bits, 0};
  tf_pin_mode(pin, TF_OUTPUT);
  ledcApply(c);
  return true;
}
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t bits, uint8_t) { return ledcAttach(pin, freq, bits); }
bool ledcDetach(uint8_t pin) {
  ledcDetachPin(pin);
  return true;
}
bool ledcWrite(uint8_t n, uint32_t duty) {
  Ledc &c = ledcChannels[n & 63];
  c.duty = duty;
  ledcApply(c);
  return true;
}
uint32_t ledcRead(uint8_t n) { return ledcChannels[n & 63].duty; }
uint32_t ledcReadFreq(uint8_t n) { return ledcChannels[n & 63].freq; }
uint32_t ledcWriteTone(uint8_t n, uint32_t freq) {
  Ledc &c = ledcChannels[n & 63];
  c.freq = freq;
  c.duty = freq ? (1UL << c.bits) / 2 : 0;
  ledcApply(c);
  return freq;
}
uint32_t ledcChangeFrequency(uint8_t n, uint32_t freq, uint8_t bits) {
  Ledc &c = ledcChannels[n & 63];
  c.freq = freq;
  c.bits = bits;
  ledcApply(c);
  return freq;
}

// ── Time ────────────────────────────────────────────────────────────────────
unsigned long micros(void) {
  tf_sleep_us(0.05);
  return (unsigned long)(uint64_t)tf_micros();
}
unsigned long millis(void) {
  tf_sleep_us(0.05);
  return (unsigned long)(uint64_t)(tf_micros() / 1000);
}
unsigned long long esp_timer_get_time(void) { return (unsigned long long)tf_micros(); }
int tf_critical_nesting = 0;
// FreeRTOS tasks start here (the ESP32 core defines the real one; other boards never create tasks).
extern "C" __attribute__((weak)) void tf_task_entry(void *) {}
void delay(unsigned long ms) { tf_sleep_us(ms * 1000.0); }
void delayMicroseconds(unsigned int us) { tf_sleep_us(us); }
void yield(void) { tf_sleep_us(0); }
uint32_t EspClass::getCycleCount() { return (uint32_t)(uint64_t)(tf_micros() * 240); }

unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout) {
  double start = tf_micros();
  auto expired = [&] { return tf_micros() - start > timeout; };
  while (tf_digital_read(pin) == state) {
    if (expired()) return 0;
    tf_sleep_us(0.25);
  }
  while (tf_digital_read(pin) != state) {
    if (expired()) return 0;
    tf_sleep_us(0.25);
  }
  double began = tf_micros();
  while (tf_digital_read(pin) == state) {
    if (expired()) return 0;
    tf_sleep_us(0.25);
  }
  return (unsigned long)(tf_micros() - began);
}
unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout) { return pulseIn(pin, state, timeout); }

void shiftOut(pin_size_t dataPin, pin_size_t clockPin, BitOrder order, uint8_t val) {
  for (int i = 0; i < 8; i++) {
    digitalWrite(dataPin, (order == LSBFIRST ? (val >> i) : (val >> (7 - i))) & 1 ? HIGH : LOW);
    digitalWrite(clockPin, HIGH);
    digitalWrite(clockPin, LOW);
  }
}
uint8_t shiftIn(pin_size_t dataPin, pin_size_t clockPin, BitOrder order) {
  uint8_t value = 0;
  for (int i = 0; i < 8; i++) {
    digitalWrite(clockPin, HIGH);
    if (digitalRead(dataPin)) value |= order == LSBFIRST ? (1 << i) : (1 << (7 - i));
    digitalWrite(clockPin, LOW);
  }
  return value;
}

void tone(uint8_t pin, unsigned int frequency, unsigned long duration) { tf_tone(pin, frequency, duration); }
void noTone(uint8_t pin) { tf_tone(pin, 0, 0); }

// ── Interrupts ──────────────────────────────────────────────────────────────
struct Isr {
  voidFuncPtr fn = nullptr;
  voidFuncPtrParam fnParam = nullptr;
  void *param = nullptr;
};
static Isr isrs[128];

static int tfMode(PinStatus mode) { return mode == FALLING ? 2 : mode == RISING ? 3 : 1; }

void attachInterrupt(pin_size_t pin, voidFuncPtr fn, PinStatus mode) {
  isrs[pin & 127] = Isr{fn, nullptr, nullptr};
  tf_attach_interrupt(pin, tfMode(mode));
}
void attachInterruptParam(pin_size_t pin, voidFuncPtrParam fn, PinStatus mode, void *param) {
  isrs[pin & 127] = Isr{nullptr, fn, param};
  tf_attach_interrupt(pin, tfMode(mode));
}
void attachInterruptArg(uint8_t pin, voidFuncPtrParam fn, void *arg, int mode) { attachInterruptParam(pin, fn, (PinStatus)mode, arg); }
void detachInterrupt(pin_size_t pin) {
  isrs[pin & 127] = Isr{};
  tf_attach_interrupt(pin, 0);
}

extern "C" __attribute__((export_name("tf_dispatch_interrupt"))) void tf_dispatch_interrupt(int pin) {
#ifdef TF_PIN_REMAP
  pin = tf_unmap_pin(pin);
  if (pin < 0) return;
#endif
  Isr &isr = isrs[pin & 127];
  if (isr.fn) isr.fn();
  else if (isr.fnParam) isr.fnParam(isr.param);
}

// ── Random, chip info ──────────────────────────────────────────────────────
void randomSeed(unsigned long seed) {
  if (seed) srand(seed);
}
long random(long howbig) { return howbig <= 0 ? 0 : rand() % howbig; }
long random(long howsmall, long howbig) { return howsmall >= howbig ? howsmall : howsmall + random(howbig - howsmall); }
uint32_t esp_random(void) { return ((uint32_t)rand() << 16) ^ (uint32_t)rand(); }

uint16_t touchRead(uint8_t pin) { return analogReadMilliVolts(pin) > 1650 ? 80 : 10; }
int hallRead(void) { return 0; }
float temperatureRead(void) { return 45.0f; }
uint32_t getCpuFrequencyMhz(void) { return 240; }
bool setCpuFrequencyMhz(uint32_t) { return true; }
void disableCore0WDT(void) {}
void disableCore1WDT(void) {}
void enableLoopWDT(void) {}
void disableLoopWDT(void) {}

extern "C" unsigned char __heap_base;
uint32_t EspClass::getHeapSize() { return 320 * 1024; }
uint32_t EspClass::getFreeHeap() {
  void *probe = malloc(1);
  uint32_t used = (uint32_t)((uintptr_t)probe - (uintptr_t)&__heap_base);
  free(probe);
  return used > getHeapSize() ? 0 : getHeapSize() - used;
}
const char *EspClass::getChipModel() { return TF_CHIP_MODEL; }
void EspClass::deepSleep(uint64_t us) { tf_deep_sleep((double)us, -1, 0, 0, 0, 0); }

void esp_restart(void) { tf_restart(); }
esp_reset_reason_t esp_reset_reason(void) { return (esp_reset_reason_t)(tf_boot_info >> 8); }

// ── Entry point ────────────────────────────────────────────────────────────
void init(void) {}
void initVariant(void) __attribute__((weak));
void initVariant(void) {}

// RTC memory (RTC_DATA_ATTR): the anchor keeps the section, and its bounds, present in every sketch.
__attribute__((section("rtc_data"), used)) static volatile uint8_t rtcAnchor = 0;
extern "C" char __start_rtc_data[], __stop_rtc_data[];
int tf_boot_info = 0;

int main() {
  (void)rtcAnchor;
  tf_boot_info = tf_boot(__start_rtc_data, __stop_rtc_data);
  init();
  initVariant();
  setup();
  for (;;) {
    loop();
    // Each pass costs a little time, so an empty or polling loop() still lets the simulation run.
    tf_sleep_us(1);
  }
}
