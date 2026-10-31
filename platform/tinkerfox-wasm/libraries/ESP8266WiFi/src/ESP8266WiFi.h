// ESP8266WiFi: the same simulated Wi-Fi as the ESP32 boards, under the ESP8266 core's names.
#pragma once
#include "WiFi.h"

typedef WiFiClass ESP8266WiFiClass;
inline bool WiFiHostname(const char *name) { return WiFi.setHostname(name); }

class ESP8266WiFiMulti {
 public:
  bool addAP(const char *ssid, const char *passphrase = nullptr) {
    if (!first_) first_ = ssid, pass_ = passphrase;
    return true;
  }
  wl_status_t run(uint32_t timeoutMs = 10000) {
    if (WiFi.status() == WL_CONNECTED) return WL_CONNECTED;
    if (first_ && !started_) {
      WiFi.begin(first_, pass_);
      started_ = true;
    }
    return (wl_status_t)WiFi.waitForConnectResult(timeoutMs);
  }

 private:
  const char *first_ = nullptr;
  const char *pass_ = nullptr;
  bool started_ = false;
};
