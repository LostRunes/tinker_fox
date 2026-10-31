// EEPROM emulation as on ESP32/ESP8266: begin(size) reserves a buffer, commit() "saves" it. The
// contents last for the simulation run.
#pragma once
#include "Arduino.h"

class EEPROMClass {
 public:
  bool begin(size_t size) {
    if (size > sizeof(data_)) size = sizeof(data_);
    if (!size_) memset(data_, 0xFF, sizeof data_);
    size_ = size;
    return true;
  }
  void end() { commit(); }
  uint8_t read(int address) { return address >= 0 && (size_t)address < size_ ? data_[address] : 0; }
  void write(int address, uint8_t value) {
    if (address >= 0 && (size_t)address < size_) data_[address] = value;
  }
  void update(int address, uint8_t value) { write(address, value); }
  bool commit() { return size_ > 0; }
  size_t length() { return size_; }
  uint8_t *getDataPtr() { return data_; }
  uint8_t &operator[](int address) { return data_[address & (sizeof(data_) - 1)]; }

  template <typename T>
  T &get(int address, T &value) {
    if (address >= 0 && address + sizeof(T) <= size_) memcpy(&value, data_ + address, sizeof(T));
    return value;
  }
  template <typename T>
  const T &put(int address, const T &value) {
    if (address >= 0 && address + sizeof(T) <= size_) memcpy(data_ + address, &value, sizeof(T));
    return value;
  }

  uint8_t readByte(int address) { return read(address); }
  size_t writeByte(int address, uint8_t value) {
    write(address, value);
    return 1;
  }
  int32_t readInt(int address) {
    int32_t v = 0;
    return get(address, v);
  }
  size_t writeInt(int address, int32_t value) {
    put(address, value);
    return 4;
  }
  float readFloat(int address) {
    float v = 0;
    return get(address, v);
  }
  size_t writeFloat(int address, float value) {
    put(address, value);
    return 4;
  }
  String readString(int address) {
    String s;
    for (size_t i = address; i < size_ && data_[i]; i++) s += (char)data_[i];
    return s;
  }
  size_t writeString(int address, const String &value) {
    size_t n = value.length();
    for (size_t i = 0; i <= n && address + i < size_; i++) data_[address + i] = i < n ? value[i] : 0;
    return n;
  }

 private:
  uint8_t data_[4096];
  size_t size_ = 0;
};

extern EEPROMClass EEPROM;
