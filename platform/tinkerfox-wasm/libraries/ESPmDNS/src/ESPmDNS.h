// mDNS: names are not announced in the simulator; begin() succeeds so sketches carry on.
#pragma once
#include "Arduino.h"
class MDNSResponder {
 public:
  bool begin(const char *hostName) { (void)hostName; return true; }
  bool begin(const String &hostName) { return begin(hostName.c_str()); }
  void end() {}
  bool addService(const char *, const char *, uint16_t) { return true; }
  bool addService(const String &, const String &, uint16_t) { return true; }
  void setInstanceName(const char *) {}
  int queryService(const char *, const char *) { return 0; }
};
extern MDNSResponder MDNS;
