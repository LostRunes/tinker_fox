// Serial ports, routed by the simulator: port 0 is the Serial Monitor (USB), 1 and 2 are UARTs on pins.
#pragma once
#include "api/HardwareSerial.h"
#include "tf_hal.h"

class TfSerial : public arduino::HardwareSerial {
 public:
  explicit TfSerial(int port) : port_(port) {}

  void begin(unsigned long baud) override { begin(baud, SERIAL_8N1); }
  void begin(unsigned long baud, uint16_t config) override { begin(baud, (uint32_t)config, -1, -1); }
  /** ESP32 form: optional RX/TX pin remapping. */
  void begin(unsigned long baud, uint32_t config, int8_t rxPin, int8_t txPin, bool invert = false, unsigned long timeoutMs = 20000UL,
             uint8_t rxThreshold = 112) {
    (void)config, (void)invert, (void)timeoutMs, (void)rxThreshold;
    baud_ = baud;
    tf_serial_begin(port_, baud, rxPin, txPin);
  }
  void end() override {}
  void setPins(int8_t rxPin, int8_t txPin, int8_t = -1, int8_t = -1) { tf_serial_begin(port_, baud_, rxPin, txPin); }
  size_t setRxBufferSize(size_t size) { return size; }
  size_t setTxBufferSize(size_t size) { return size; }
  void setDebugOutput(bool) {}
  void updateBaudRate(unsigned long baud) { baud_ = baud; }
  unsigned long baudRate() { return baud_; }

  int available() override { return tf_serial_available(port_); }
  int peek() override { return tf_serial_read(port_, 1); }
  int read() override { return tf_serial_read(port_, 0); }
  int availableForWrite() override { return 128; }
  void flush() override {}
  size_t write(uint8_t c) override {
    tf_serial_write(port_, &c, 1);
    return 1;
  }
  size_t write(const uint8_t *buffer, size_t size) override {
    tf_serial_write(port_, buffer, (int)size);
    return size;
  }
  using Print::write;
  operator bool() override { return true; }

 private:
  int port_;
  unsigned long baud_ = 115200;
};

extern TfSerial Serial;
extern TfSerial Serial1;
extern TfSerial Serial2;
