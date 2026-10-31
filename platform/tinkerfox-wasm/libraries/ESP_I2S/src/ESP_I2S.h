// Arduino-ESP32 3.x I2SClass (ESP_I2S.h) on the Tinker Fox HAL: standard-mode (Philips) I2S at
// 8–32-bit sample widths, mono or stereo. Samples go to / come from the device on the data pins.
#pragma once
#include <Arduino.h>
#include "tf_hal.h"

typedef enum { I2S_MODE_STD = 0, I2S_MODE_TDM, I2S_MODE_PDM_TX, I2S_MODE_PDM_RX } i2s_mode_t;
typedef enum {
  I2S_DATA_BIT_WIDTH_8BIT = 8,
  I2S_DATA_BIT_WIDTH_16BIT = 16,
  I2S_DATA_BIT_WIDTH_24BIT = 24,
  I2S_DATA_BIT_WIDTH_32BIT = 32,
} i2s_data_bit_width_t;
typedef enum { I2S_SLOT_MODE_MONO = 1, I2S_SLOT_MODE_STEREO = 2 } i2s_slot_mode_t;
typedef enum { I2S_STD_SLOT_LEFT = 1, I2S_STD_SLOT_RIGHT = 2, I2S_STD_SLOT_BOTH = 3 } i2s_std_slot_mask_t;

class I2SClass : public Stream {
 public:
  void setPins(int8_t bclk, int8_t ws, int8_t dout, int8_t din = -1, int8_t mclk = -1) {
    bclk_ = bclk;
    ws_ = ws;
    dout_ = dout;
    din_ = din;
    (void)mclk;
  }
  bool begin(i2s_mode_t mode, uint32_t rate, i2s_data_bit_width_t bits, i2s_slot_mode_t ch, int8_t slot_mask = -1) {
    (void)slot_mask;
    if (mode != I2S_MODE_STD) return false;
    rate_ = rate;
    bits_ = bits;
    ch_ = ch;
    started_ = true;
    return true;
  }
  void end() { started_ = false; }
  bool configureTX(uint32_t rate, i2s_data_bit_width_t bits, i2s_slot_mode_t ch, int8_t = -1) { rate_ = rate, bits_ = bits, ch_ = ch; return true; }
  bool configureRX(uint32_t rate, i2s_data_bit_width_t bits, i2s_slot_mode_t ch, int8_t = -1) { return configureTX(rate, bits, ch); }

  size_t write(uint8_t b) override { return write(&b, 1); }
  size_t write(const uint8_t *buf, size_t size) override {
    if (!started_ || dout_ < 0) return 0;
    int bps = bits_ <= 8 ? 1 : bits_ <= 16 ? 2 : 4;
    int frames = (int)(size / bps) / ch_;
    int16_t *s = (int16_t *)malloc((size_t)frames * ch_ * 2 + 2);
    for (int i = 0; i < frames * ch_; i++) {
      if (bps == 2) s[i] = (int16_t)(buf[2 * i] | (buf[2 * i + 1] << 8));
      else if (bps == 4) s[i] = (int16_t)(buf[4 * i + 2] | (buf[4 * i + 3] << 8));
      else s[i] = (int16_t)(((int)buf[i] - 128) << 8);
    }
    tf_i2s_write(0, s, frames, ch_, rate_, bclk_, ws_, dout_);
    free(s);
    return (size_t)frames * ch_ * bps;
  }
  size_t readBytes(char *buf, size_t size) {
    if (!started_ || din_ < 0) return 0;
    int bps = bits_ <= 8 ? 1 : bits_ <= 16 ? 2 : 4;
    int frames = (int)(size / bps) / ch_;
    int32_t *s = (int32_t *)malloc((size_t)frames * ch_ * 4 + 4);
    tf_i2s_read(0, s, frames, ch_, rate_, bclk_, ws_, din_);
    for (int i = 0; i < frames * ch_; i++) {
      if (bps == 4) memcpy(buf + 4 * i, &s[i], 4);
      else if (bps == 2) {
        int16_t v = (int16_t)(s[i] >> 16);
        memcpy(buf + 2 * i, &v, 2);
      } else buf[i] = (char)((s[i] >> 24) + 128);
    }
    free(s);
    return (size_t)frames * ch_ * bps;
  }
  /** One sample (the sample width of begin()). */
  int read() override {
    int32_t v = 0;
    int bps = bits_ <= 8 ? 1 : bits_ <= 16 ? 2 : 4;
    char tmp[4] = {0};
    if (readBytes(tmp, bps) != (size_t)bps) return 0;
    memcpy(&v, tmp, bps);
    if (bps == 2) v = (int16_t)v;
    return v;
  }
  int available() override { return started_ && din_ >= 0 ? 4096 : 0; }
  int peek() override { return 0; }
  void flush() override {}

 private:
  int8_t bclk_ = -1, ws_ = -1, dout_ = -1, din_ = -1;
  uint32_t rate_ = 16000;
  int bits_ = 16;
  int ch_ = 2;
  bool started_ = false;
};
