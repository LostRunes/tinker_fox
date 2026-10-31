#include "SPI.h"

SPIClass SPI(VSPI);

static uint8_t reverseBits(uint8_t b) {
  b = (uint8_t)((b & 0xF0) >> 4 | (b & 0x0F) << 4);
  b = (uint8_t)((b & 0xCC) >> 2 | (b & 0x33) << 2);
  return (uint8_t)((b & 0xAA) >> 1 | (b & 0x55) << 1);
}

void SPIClass::begin(int8_t sck, int8_t miso, int8_t mosi, int8_t ss) {
  if (sck >= 0) sck_ = sck;
  if (miso >= 0) miso_ = miso;
  if (mosi >= 0) mosi_ = mosi;
  if (ss >= 0) ss_ = ss;
  sync();
}

void SPIClass::sync() { tf_spi_begin(bus_, sck_, miso_, mosi_, hz_, mode_); }

void SPIClass::beginTransaction(arduino::SPISettings settings) {
  hz_ = settings.getClockFreq();
  mode_ = (uint8_t)settings.getDataMode();
  msbFirst_ = settings.getBitOrder() == MSBFIRST;
  sync();
}

void SPIClass::setFrequency(uint32_t hz) {
  hz_ = hz;
  sync();
}

void SPIClass::setDataMode(uint8_t mode) {
  mode_ = mode;
  sync();
}

void SPIClass::run(uint8_t *buf, size_t count) {
  if (!msbFirst_)
    for (size_t i = 0; i < count; i++) buf[i] = reverseBits(buf[i]);
  tf_spi_transfer(bus_, buf, (int)count);
  if (!msbFirst_)
    for (size_t i = 0; i < count; i++) buf[i] = reverseBits(buf[i]);
}

uint8_t SPIClass::transfer(uint8_t data) {
  run(&data, 1);
  return data;
}

uint16_t SPIClass::transfer16(uint16_t data) {
  uint8_t b[2] = {(uint8_t)(data >> 8), (uint8_t)data};
  if (!msbFirst_) {
    b[0] = (uint8_t)data;
    b[1] = (uint8_t)(data >> 8);
  }
  run(b, 2);
  return msbFirst_ ? (uint16_t)(b[0] << 8 | b[1]) : (uint16_t)(b[1] << 8 | b[0]);
}

uint32_t SPIClass::transfer32(uint32_t data) {
  uint8_t b[4] = {(uint8_t)(data >> 24), (uint8_t)(data >> 16), (uint8_t)(data >> 8), (uint8_t)data};
  run(b, 4);
  return (uint32_t)b[0] << 24 | (uint32_t)b[1] << 16 | (uint32_t)b[2] << 8 | b[3];
}

void SPIClass::transfer(void *buf, size_t count) { run((uint8_t *)buf, count); }

void SPIClass::transfer(const void *txbuf, void *rxbuf, size_t count) {
  uint8_t *out = (uint8_t *)rxbuf;
  if (txbuf) memcpy(out, txbuf, count);
  else memset(out, 0xFF, count);
  run(out, count);
}

void SPIClass::transferBytes(const uint8_t *data, uint8_t *out, uint32_t size) {
  if (out) transfer(data, out, size);
  else writeBytes(data, size);
}

void SPIClass::writeBytes(const uint8_t *data, uint32_t size) {
  uint8_t chunk[64];
  while (size) {
    uint32_t n = size < sizeof chunk ? size : sizeof chunk;
    memcpy(chunk, data, n);
    run(chunk, n);
    data += n;
    size -= n;
  }
}

// Arduino-ESP32 sends each 16-bit pixel high byte first (the buffer holds them little-endian).
void SPIClass::writePixels(const void *data, uint32_t size) {
  const uint8_t *src = (const uint8_t *)data;
  uint8_t chunk[64];
  while (size >= 2) {
    uint32_t n = size < sizeof chunk ? size & ~1u : sizeof chunk;
    for (uint32_t i = 0; i < n; i += 2) {
      chunk[i] = src[i + 1];
      chunk[i + 1] = src[i];
    }
    run(chunk, n);
    src += n;
    size -= n;
  }
}
