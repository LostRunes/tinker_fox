// TCP server. The simulator forwards a port on this computer to it (port 80 → localhost:8080 when
// free) and prints the address in the Serial Monitor, so a browser can reach the sketch.
#pragma once
#include "Arduino.h"
#include "Server.h"
#include "WiFiClient.h"

class WiFiServer : public arduino::Server {
 public:
  explicit WiFiServer(uint16_t port = 80, uint8_t maxClients = 4) : port_(port) { (void)maxClients; }
  void begin() override { begin(port_); }
  void begin(uint16_t port);
  void end() {}
  void close() {}
  void stop() {}
  WiFiClient available() { return accept(); }
  WiFiClient accept();
  bool hasClient();
  void setNoDelay(bool) {}
  size_t write(uint8_t) override { return 0; }
  size_t write(const uint8_t *, size_t) override { return 0; }
  using Print::write;
  operator bool() { return listener_ >= 0; }

 private:
  uint16_t port_;
  int listener_ = -1;
  int pending_ = -1;
};
