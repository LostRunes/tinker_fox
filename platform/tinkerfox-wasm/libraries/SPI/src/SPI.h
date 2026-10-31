// SPI for Tinker Fox boards: bytes go to the simulator, which hands them to the selected device.
#pragma once
#include "Arduino.h"
#include "api/HardwareSPI.h"

#define SPI_LSBFIRST 0
#define SPI_MSBFIRST 1
#define FSPI 0
#define HSPI 1
#define VSPI 2
#define SPI_CLOCK_DIV2 2
#define SPI_CLOCK_DIV4 4
#define SPI_CLOCK_DIV8 8
#define SPI_CLOCK_DIV16 16
#define SPI_CLOCK_DIV32 32
#define SPI_CLOCK_DIV64 64
#define SPI_CLOCK_DIV128 128

class SPIClass : public arduino::HardwareSPI {
 public:
  explicit SPIClass(uint8_t bus = VSPI) : bus_(bus) {}

  /** ESP32 form: optional pins. */
  void begin(int8_t sck, int8_t miso = -1, int8_t mosi = -1, int8_t ss = -1);
  void begin() override { begin(-1, -1, -1, -1); }
  void end() override {}
  int8_t pinSS() { return ss_; }

  void beginTransaction(arduino::SPISettings settings) override;
  void endTransaction(void) override {}
  void setFrequency(uint32_t hz);
  void setDataMode(uint8_t mode);
  void setBitOrder(uint8_t order) { msbFirst_ = order == MSBFIRST; }
  void setClockDivider(uint32_t div) { setFrequency(F_CPU / (div ? div : 4)); }
  void setHwCs(bool) {}

  uint8_t transfer(uint8_t data) override;
  uint16_t transfer16(uint16_t data) override;
  uint32_t transfer32(uint32_t data);
  void transfer(void *buf, size_t count) override;
  void transfer(const void *txbuf, void *rxbuf, size_t count) override;
  void transferBytes(const uint8_t *data, uint8_t *out, uint32_t size);
  void writeBytes(const uint8_t *data, uint32_t size);
  void writePixels(const void *data, uint32_t size);
  void write(uint8_t data) { transfer(data); }
  void write16(uint16_t data) { transfer16(data); }
  void write32(uint32_t data) { transfer32(data); }
  void usingInterrupt(int) override {}
  void notUsingInterrupt(int) override {}
  void attachInterrupt() override {}
  void detachInterrupt() override {}

 private:
  void sync();
  void run(uint8_t *buf, size_t count);
  uint8_t bus_;
  int8_t sck_ = -1, miso_ = -1, mosi_ = -1, ss_ = -1;
  uint32_t hz_ = 4000000;
  uint8_t mode_ = 0;
  bool msbFirst_ = true;
};

extern SPIClass SPI;
