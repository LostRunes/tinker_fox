// WiFiMulti (ESP32): tries the first registered network.
#pragma once
#include "WiFi.h"
class WiFiMulti {
 public:
  bool addAP(const char *ssid, const char *passphrase = nullptr) {
    if (!ssid_) ssid_ = ssid, pass_ = passphrase;
    return true;
  }
  uint8_t run(uint32_t timeoutMs = 5000) {
    if (WiFi.status() == WL_CONNECTED) return WL_CONNECTED;
    if (ssid_ && !started_) {
      WiFi.begin(ssid_, pass_);
      started_ = true;
    }
    return WiFi.waitForConnectResult(timeoutMs);
  }

 private:
  const char *ssid_ = nullptr;
  const char *pass_ = nullptr;
  bool started_ = false;
};
