#include "Wire.h"

TwoWire Wire(0);
TwoWire Wire1(1);

bool TwoWire::begin(int sda, int scl, uint32_t frequency) {
  if (sda >= 0) sda_ = sda;
  if (scl >= 0) scl_ = scl;
  if (frequency) clock_ = frequency;
  tf_i2c_begin(bus_, sda_, scl_, clock_);
  return true;
}

void TwoWire::begin(uint8_t) {
  const char msg[] = "Wire: I2C target (slave) mode isn't supported yet";
  tf_log(msg, sizeof msg - 1);
}

bool TwoWire::setPins(int sda, int scl) {
  sda_ = sda;
  scl_ = scl;
  return true;
}

void TwoWire::setClock(uint32_t frequency) {
  clock_ = frequency;
  tf_i2c_begin(bus_, sda_, scl_, clock_);
}

void TwoWire::beginTransmission(uint8_t address) {
  txAddress_ = address;
  txLen_ = 0;
  transmitting_ = true;
}

size_t TwoWire::write(uint8_t data) {
  if (!transmitting_ || txLen_ >= I2C_BUFFER_LENGTH) return 0;
  txBuf_[txLen_++] = data;
  return 1;
}

size_t TwoWire::write(const uint8_t *data, size_t len) {
  size_t n = 0;
  while (n < len && write(data[n])) n++;
  return n;
}

uint8_t TwoWire::endTransmission(bool sendStop) {
  transmitting_ = false;
  return (uint8_t)tf_i2c_write(bus_, txAddress_, txBuf_, (int)txLen_, sendStop);
}

size_t TwoWire::requestFrom(uint8_t address, size_t len, bool stopBit) {
  if (len > I2C_BUFFER_LENGTH) len = I2C_BUFFER_LENGTH;
  rxLen_ = (size_t)tf_i2c_read(bus_, address, rxBuf_, (int)len, stopBit);
  rxPos_ = 0;
  return rxLen_;
}
