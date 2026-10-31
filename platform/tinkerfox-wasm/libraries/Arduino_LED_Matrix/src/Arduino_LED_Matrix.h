// Arduino_LED_Matrix for the UNO R4 WiFi (12×8) and similar boards. Each LED is a virtual GPIO
// (TF_MATRIX_BASE + row · width + column) that the board part draws.
#pragma once
#include "Arduino.h"

#ifndef TF_MATRIX_BASE
#error "This board has no LED matrix."
#endif

#define TF_MATRIX_LEDS (TF_MATRIX_W * TF_MATRIX_H)
#define TF_MATRIX_WORDS ((TF_MATRIX_LEDS + 31) / 32)
#define renderBitmap(bitmap, rows, columns) loadPixels(&bitmap[0][0], (rows) * (columns))

class ArduinoLEDMatrix {
 public:
  void begin() {
    for (int i = 0; i < TF_MATRIX_LEDS; i++) pinMode(TF_MATRIX_BASE + i, OUTPUT);
    clear();
  }
  void clear() {
    for (int i = 0; i < TF_MATRIX_LEDS; i++) set(i, false);
  }
  /** Frame as packed bits, row-major, most significant bit first. */
  void loadFrame(const uint32_t frame[TF_MATRIX_WORDS]) {
    for (int i = 0; i < TF_MATRIX_LEDS; i++) set(i, (frame[i / 32] >> (31 - i % 32)) & 1);
  }
  /** One byte per LED (non-zero = on), row-major. */
  void loadPixels(const uint8_t *pixels, size_t count) {
    for (int i = 0; i < TF_MATRIX_LEDS; i++) set(i, i < (int)count && pixels[i]);
  }
  /** Sequences: frames of TF_MATRIX_WORDS words plus a duration in ms (Arduino's LED Matrix editor format). */
  template <size_t N>
  void loadSequence(const uint32_t (&frames)[N][TF_MATRIX_WORDS + 1]) {
    seq_ = &frames[0][0];
    count_ = N;
    index_ = 0;
  }
  void renderFrame(uint8_t index) {
    if (seq_ && index < count_) loadFrame(seq_ + index * (TF_MATRIX_WORDS + 1));
  }
  void next() {
    if (!seq_ || !count_) return;
    renderFrame(index_);
    uint32_t ms = seq_[index_ * (TF_MATRIX_WORDS + 1) + TF_MATRIX_WORDS];
    index_ = (index_ + 1) % count_;
    done_ = index_ == 0;
    delay(ms);
  }
  /** Plays the loaded sequence (blocking here, since the simulator has no timer task for it). */
  void play(bool loop = false) {
    if (!seq_) return;
    index_ = 0;
    do {
      for (size_t i = 0; i < count_; i++) next();
    } while (loop);
  }
  bool sequenceDone() { return done_; }

 private:
  void set(int i, bool on) { digitalWrite(TF_MATRIX_BASE + i, on ? HIGH : LOW); }
  const uint32_t *seq_ = nullptr;
  size_t count_ = 0;
  size_t index_ = 0;
  bool done_ = false;
};
