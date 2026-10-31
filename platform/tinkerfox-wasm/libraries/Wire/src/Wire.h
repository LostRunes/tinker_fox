// I²C for Tinker Fox boards: whole transactions go to the simulator, which routes them to the
// devices wired to the bus pins.
#pragma once
#include "Arduino.h"
#include "api/HardwareI2C.h"

#define I2C_BUFFER_LENGTH 128
#define BUFFER_LENGTH I2C_BUFFER_LENGTH

class TwoWire : public arduino::HardwareI2C {
 public:
  explicit TwoWire(uint8_t bus) : bus_(bus) {}

  /** ESP32 form: optional pins and clock. */
  bool begin(int sda, int scl, uint32_t frequency = 0);
  void begin() override { begin(-1, -1, 0); }
  void begin(uint8_t address) override;
  bool setPins(int sda, int scl);
  void end() override {}
  void setClock(uint32_t frequency) override;
  uint32_t getClock() { return clock_; }
  void setTimeOut(uint16_t) {}
  void setWireTimeout(uint32_t = 25000, bool = false) {}

  void beginTransmission(uint8_t address) override;
  template <typename A>
  void beginTransmission(A address) {
    beginTransmission((uint8_t)address);
  }
  uint8_t endTransmission(bool sendStop) override;
  uint8_t endTransmission(void) override { return endTransmission(true); }

  size_t requestFrom(uint8_t address, size_t len, bool stopBit) override;
  size_t requestFrom(uint8_t address, size_t len) override { return requestFrom(address, len, true); }
  // Sketches pass every mix of integer types; templates take them all without ambiguity
  // (clang rejects the overload sets GCC merely warns about on real boards).
  template <typename A, typename L>
  uint8_t requestFrom(A address, L len) {
    return (uint8_t)requestFrom((uint8_t)address, (size_t)len, true);
  }
  template <typename A, typename L, typename S>
  uint8_t requestFrom(A address, L len, S stop) {
    return (uint8_t)requestFrom((uint8_t)address, (size_t)len, (bool)stop);
  }

  size_t write(uint8_t data) override;
  size_t write(const uint8_t *data, size_t len) override;
  using Print::write;
  int available() override { return (int)(rxLen_ - rxPos_); }
  int read() override { return rxPos_ < rxLen_ ? rxBuf_[rxPos_++] : -1; }
  int peek() override { return rxPos_ < rxLen_ ? rxBuf_[rxPos_] : -1; }
  void flush() override {}

  void onReceive(void (*)(int)) override {}
  void onRequest(void (*)(void)) override {}

 private:
  uint8_t bus_;
  int sda_ = -1;
  int scl_ = -1;
  uint32_t clock_ = 100000;
  uint8_t txAddress_ = 0;
  uint8_t txBuf_[I2C_BUFFER_LENGTH];
  size_t txLen_ = 0;
  bool transmitting_ = false;
  uint8_t rxBuf_[I2C_BUFFER_LENGTH];
  size_t rxLen_ = 0;
  size_t rxPos_ = 0;
};

extern TwoWire Wire;
extern TwoWire Wire1;
