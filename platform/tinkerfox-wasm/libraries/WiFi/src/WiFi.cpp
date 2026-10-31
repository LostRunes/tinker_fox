#include "WiFi.h"

WiFiClass WiFi;

static const char *const SCAN_NAMES[] = {"TinkerFox-WiFi", "Lab-2.4G", "Cafe Guest"};
static const int SCAN_RSSI[] = {-48, -63, -77};

wl_status_t WiFiClass::begin(const char *ssid, const char *, int32_t, const uint8_t *, bool connect) {
  strncpy(ssid_, ssid ? ssid : "", sizeof ssid_ - 1);
  connected_ = false;
  if (!connect || !ssid_[0]) return WL_DISCONNECTED;
  // Association plus DHCP take about a second on a real ESP32.
  joining_ = true;
  joinAt_ = millis() + 900;
  return WL_DISCONNECTED;
}

wl_status_t WiFiClass::status() {
  if (joining_ && (long)(millis() - joinAt_) >= 0) {
    joining_ = false;
    connected_ = true;
  }
  return connected_ ? WL_CONNECTED : WL_DISCONNECTED;
}

uint8_t WiFiClass::waitForConnectResult(unsigned long timeoutMs) {
  unsigned long start = millis();
  while (status() != WL_CONNECTED && millis() - start < timeoutMs) {
    if (!joining_) break;
    delay(100);
  }
  return status();
}

bool WiFiClass::disconnect(bool, bool) {
  connected_ = false;
  joining_ = false;
  return true;
}

bool WiFiClass::setHostname(const char *name) {
  strncpy(hostname_, name, sizeof hostname_ - 1);
  return true;
}

bool WiFiClass::config(IPAddress local, IPAddress, IPAddress, IPAddress, IPAddress) {
  if (local.isSet()) ip_ = local;
  return true;
}

IPAddress WiFiClass::localIP() { return status() == WL_CONNECTED ? ip_ : IPAddress(); }

String WiFiClass::macAddress() { return String("24:A1:60:0B:EE:F0"); }

uint8_t *WiFiClass::macAddress(uint8_t *mac) {
  const uint8_t m[6] = {0x24, 0xA1, 0x60, 0x0B, 0xEE, 0xF0};
  memcpy(mac, m, 6);
  return mac;
}

int WiFiClass::hostByName(const char *host, IPAddress &result) {
  // Names resolve when a connection is made; give a stable placeholder address meanwhile.
  if (result.fromString(host)) return 1;
  uint32_t h = 2166136261u;
  for (const char *c = host; *c; c++) h = (h ^ (uint8_t)*c) * 16777619u;
  result = IPAddress(93, (uint8_t)(h >> 8), (uint8_t)(h >> 16), (uint8_t)(h >> 24) | 1);
  return 1;
}

bool WiFiClass::softAP(const char *, const char *, int, int, int) {
  if (mode_ == WIFI_STA) mode_ = WIFI_AP_STA;
  return true;
}

bool WiFiClass::softAPConfig(IPAddress local, IPAddress, IPAddress) {
  apIp_ = local;
  return true;
}

int16_t WiFiClass::scanNetworks(bool async, bool, bool, uint32_t, uint8_t) {
  if (!async) delay(1500);  // a full scan takes a couple of seconds
  scanCount_ = 3;
  return async ? WIFI_SCAN_RUNNING : scanCount_;
}

String WiFiClass::SSID(uint8_t i) { return i < 3 ? String(SCAN_NAMES[i]) : String(); }
int32_t WiFiClass::RSSI(uint8_t i) { return i < 3 ? SCAN_RSSI[i] : 0; }
wifi_auth_mode_t WiFiClass::encryptionType(uint8_t i) { return i == 2 ? WIFI_AUTH_OPEN : WIFI_AUTH_WPA2_PSK; }
