// Adafruit_Microbit for the Tinker Fox micro:bit: the 5×5 matrix as an Adafruit_GFX canvas whose LEDs are
// virtual GPIOs (TF_MATRIX_BASE + row · 5 + column). BLE is not simulated.
#pragma once
#include <Arduino.h>
#include <Adafruit_GFX.h>
#include <Fonts/TomThumb.h>
#include <stdio.h>
#include <string.h>

#ifndef TF_MATRIX_BASE
#error "Adafruit_Microbit needs the micro:bit board."
#endif

#define LED_ON 1
#define LED_OFF 0

class Adafruit_Microbit_Matrix : public Adafruit_GFX {
 public:
  Adafruit_Microbit_Matrix() : Adafruit_GFX(5, 5) {}
  boolean begin() {
    for (int i = 0; i < 25; i++) pinMode(TF_MATRIX_BASE + i, OUTPUT);
    clear();
    return true;
  }
  void drawPixel(int16_t x, int16_t y, uint16_t color) override {
    if (x < 0 || y < 0 || x >= 5 || y >= 5) return;
    digitalWrite(TF_MATRIX_BASE + y * 5 + x, color ? HIGH : LOW);
  }
  void fillScreen(uint16_t color) override {
    for (int i = 0; i < 25; i++) digitalWrite(TF_MATRIX_BASE + i, color ? HIGH : LOW);
  }
  void clear() { fillScreen(LED_OFF); }
  /** Five row bytes; bit 4 is the left column (B10000). */
  void show(const uint8_t bitmap[]) {
    for (int y = 0; y < 5; y++)
      for (int x = 0; x < 5; x++) drawPixel(x, y, (bitmap[y] >> (4 - x)) & 1);
  }
  /** One character is shown; longer text scrolls. */
  void print(const char *s) {
    if (strlen(s) > 1) {
      scrollText(s);
      return;
    }
    clear();
    setFont(&TomThumb);
    setTextColor(LED_ON);
    setCursor(1, 5);
    if (*s) write(*s);
  }
  void print(char c) {
    char s[2] = {c, 0};
    print(s);
  }
  void print(const String &s) { print(s.c_str()); }
  void print(long i) {
    char b[12];
    snprintf(b, sizeof b, "%ld", (long)i);
    print(b);
  }
  void print(int i) { print((long)i); }
  void print(double f) {
    char b[24];
    snprintf(b, sizeof b, "%.2f", f);
    print(b);
  }
  void scrollText(const char *s, uint8_t stepdelay = 80) {
    setFont(&TomThumb);
    setTextWrap(false);
    setTextColor(LED_ON);
    int16_t x1, y1;
    uint16_t w, h;
    getTextBounds(s, 0, 5, &x1, &y1, &w, &h);
    for (int x = 5; x >= -(int)w; x--) {
      clear();
      setCursor(x, 5);
      Adafruit_GFX::print(s);
      delay(stepdelay);
    }
  }

  static constexpr uint8_t EMPTYHEART[5] = {B01010, B10101, B10001, B01010, B00100};
  static constexpr uint8_t HEART[5] = {B01010, B11111, B11111, B01110, B00100};
  static constexpr uint8_t NO[5] = {B10001, B01010, B00100, B01010, B10001};
  static constexpr uint8_t YES[5] = {B00000, B00001, B00010, B10100, B01000};
  static constexpr uint8_t MICROBIT_SMILE[5] = {B00000, B01010, B00000, B10001, B01110};
};

class Adafruit_Microbit {
 public:
  Adafruit_Microbit_Matrix matrix;
  void begin() { matrix.begin(); }
  /** Die temperature (°C). */
  uint8_t getDieTemp() { return 25; }
};
