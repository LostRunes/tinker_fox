/*
  IPAddress.h - IPv4 address class (Tinker Fox: standalone, replacing arduino-pico's lwIP-based one)
  Copyright (c) 2011 Adrian McEwen.  All right reserved.

  This library is free software; you can redistribute it and/or
  modify it under the terms of the GNU Lesser General Public
  License as published by the Free Software Foundation; either
  version 2.1 of the License, or (at your option) any later version.
*/
#pragma once

#include <stdint.h>
#include "String.h"
#include "Printable.h"

namespace arduino {

class IPAddress : public Printable {
 public:
  IPAddress() : addr_(0) {}
  IPAddress(uint8_t a, uint8_t b, uint8_t c, uint8_t d) : addr_((uint32_t)a | (uint32_t)b << 8 | (uint32_t)c << 16 | (uint32_t)d << 24) {}
  IPAddress(uint32_t address) : addr_(address) {}
  IPAddress(const uint8_t *address) : IPAddress(address[0], address[1], address[2], address[3]) {}
  IPAddress(const char *address) { fromString(address); }

  bool fromString(const char *address);
  bool fromString(const String &address) { return fromString(address.c_str()); }

  operator uint32_t() const { return addr_; }
  bool operator==(const IPAddress &other) const { return addr_ == other.addr_; }
  bool operator!=(const IPAddress &other) const { return addr_ != other.addr_; }
  bool operator==(uint32_t other) const { return addr_ == other; }
  bool operator==(const uint8_t *other) const { return *this == IPAddress(other); }
  uint8_t operator[](int index) const { return (uint8_t)(addr_ >> (8 * (index & 3))); }
  uint8_t &operator[](int index) { return reinterpret_cast<uint8_t *>(&addr_)[index & 3]; }
  IPAddress &operator=(uint32_t address) {
    addr_ = address;
    return *this;
  }
  IPAddress &operator=(const uint8_t *address) { return *this = IPAddress(address); }

  bool isSet() const { return addr_ != 0; }
  uint8_t *raw_address() { return reinterpret_cast<uint8_t *>(&addr_); }
  String toString() const;
  virtual size_t printTo(Print &p) const;

 private:
  uint32_t addr_;
};

extern const IPAddress INADDR_NONE;
extern const IPAddress IN6ADDR_ANY;

}  // namespace arduino

using arduino::IPAddress;
