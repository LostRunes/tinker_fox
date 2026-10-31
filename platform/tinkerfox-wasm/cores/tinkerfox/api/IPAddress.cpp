/*
  IPAddress.cpp - IPv4 address class (Tinker Fox)
  Copyright (c) 2011 Adrian McEwen.  All right reserved.

  This library is free software; you can redistribute it and/or
  modify it under the terms of the GNU Lesser General Public
  License as published by the Free Software Foundation; either
  version 2.1 of the License, or (at your option) any later version.
*/
#include "IPAddress.h"
#include "Print.h"

namespace arduino {

const IPAddress INADDR_NONE(0, 0, 0, 0);
const IPAddress IN6ADDR_ANY(0, 0, 0, 0);

bool IPAddress::fromString(const char *address) {
  uint32_t parts[4] = {0, 0, 0, 0};
  int part = 0;
  bool digit = false;
  for (const char *c = address; *c; c++) {
    if (*c >= '0' && *c <= '9') {
      parts[part] = parts[part] * 10 + (uint32_t)(*c - '0');
      if (parts[part] > 255) return false;
      digit = true;
    } else if (*c == '.' && digit && part < 3) {
      part++;
      digit = false;
    } else {
      return false;
    }
  }
  if (part != 3 || !digit) return false;
  *this = IPAddress((uint8_t)parts[0], (uint8_t)parts[1], (uint8_t)parts[2], (uint8_t)parts[3]);
  return true;
}

String IPAddress::toString() const {
  char buf[16];
  snprintf(buf, sizeof buf, "%u.%u.%u.%u", (*this)[0], (*this)[1], (*this)[2], (*this)[3]);
  return String(buf);
}

size_t IPAddress::printTo(Print &p) const {
  size_t n = 0;
  for (int i = 0; i < 4; i++) {
    n += p.print((*this)[i], DEC);
    if (i < 3) n += p.print('.');
  }
  return n;
}

}  // namespace arduino
