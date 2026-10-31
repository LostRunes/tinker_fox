// TLS client: the simulator performs the TLS handshake with the real server, so certificates
// set here are accepted but not needed.
#pragma once
#include "WiFiClient.h"

class WiFiClientSecure : public WiFiClient {
 public:
  using WiFiClient::connect;
  int connect(const char *host, uint16_t port) override { return open(host, port, true, timeoutMs_); }
  int connect(IPAddress ip, uint16_t port) override { return connect(ip.toString().c_str(), port); }
  void setInsecure() {}
  void setCACert(const char *) {}
  void setCertificate(const char *) {}
  void setPrivateKey(const char *) {}
  void setCACertBundle(const uint8_t *) {}
  bool verify(const char *, const char *) { return true; }
  void setHandshakeTimeout(unsigned long) {}
};

typedef WiFiClientSecure NetworkClientSecure;
