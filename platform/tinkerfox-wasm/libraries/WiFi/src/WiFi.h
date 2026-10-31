// Wi-Fi for Tinker Fox ESP32 boards. Any network name joins a virtual access point after a short
// delay; TCP/TLS traffic then goes to the real network through the simulator. Mirrors the common
// Arduino-ESP32 WiFi API.
#pragma once
#include "Arduino.h"
#if defined(CONFIG_IDF_TARGET_ESP32H2)
#error "The ESP32-H2 has no Wi-Fi radio (only BLE and 802.15.4 Thread/Zigbee)."
#endif
#include "IPAddress.h"
#include "WiFiClient.h"
#include "WiFiClientSecure.h"
#include "WiFiServer.h"
#include "WiFiUdp.h"

typedef enum {
  WL_NO_SHIELD = 255,
  WL_IDLE_STATUS = 0,
  WL_NO_SSID_AVAIL = 1,
  WL_SCAN_COMPLETED = 2,
  WL_CONNECTED = 3,
  WL_CONNECT_FAILED = 4,
  WL_CONNECTION_LOST = 5,
  WL_DISCONNECTED = 6,
} wl_status_t;

typedef enum { WIFI_OFF = 0, WIFI_MODE_NULL = 0, WIFI_STA = 1, WIFI_MODE_STA = 1, WIFI_AP = 2, WIFI_MODE_AP = 2, WIFI_AP_STA = 3, WIFI_MODE_APSTA = 3 } wifi_mode_t;
typedef enum { WIFI_AUTH_OPEN = 0, WIFI_AUTH_WEP, WIFI_AUTH_WPA_PSK, WIFI_AUTH_WPA2_PSK, WIFI_AUTH_WPA_WPA2_PSK, WIFI_AUTH_WPA3_PSK } wifi_auth_mode_t;
typedef enum { WIFI_POWER_19_5dBm = 78, WIFI_POWER_8_5dBm = 34, WIFI_POWER_2dBm = 8 } wifi_power_t;
typedef enum { WIFI_PS_NONE, WIFI_PS_MIN_MODEM, WIFI_PS_MAX_MODEM } wifi_ps_type_t;
typedef int arduino_event_id_t;
#define ARDUINO_EVENT_WIFI_STA_CONNECTED 4
#define ARDUINO_EVENT_WIFI_STA_DISCONNECTED 5
#define ARDUINO_EVENT_WIFI_STA_GOT_IP 7
#define WIFI_SCAN_RUNNING (-1)
#define WIFI_SCAN_FAILED (-2)

class WiFiClass {
 public:
  wl_status_t begin(const char *ssid, const char *passphrase = nullptr, int32_t channel = 0, const uint8_t *bssid = nullptr, bool connect = true);
  wl_status_t begin(const String &ssid, const String &passphrase = String()) { return begin(ssid.c_str(), passphrase.c_str()); }
  wl_status_t begin() { return begin(ssid_); }
  wl_status_t status();
  bool isConnected() { return status() == WL_CONNECTED; }
  bool disconnect(bool wifiOff = false, bool eraseAp = false);
  bool reconnect() { return begin(ssid_) != WL_CONNECT_FAILED; }
  uint8_t waitForConnectResult(unsigned long timeoutMs = 60000);

  bool mode(wifi_mode_t m) {
    mode_ = m;
    return true;
  }
  wifi_mode_t getMode() { return mode_; }
  bool setHostname(const char *name);
  const char *getHostname() { return hostname_; }
  bool config(IPAddress local, IPAddress gateway, IPAddress subnet, IPAddress dns1 = IPAddress(), IPAddress dns2 = IPAddress());
  bool setAutoReconnect(bool) { return true; }
  bool setAutoConnect(bool) { return true; }
  bool setSleep(bool) { return true; }
  bool setSleep(wifi_ps_type_t) { return true; }
  bool setTxPower(wifi_power_t) { return true; }
  void persistent(bool) {}
  void onEvent(void (*)(arduino_event_id_t), arduino_event_id_t = 0) {}
  template <typename F>
  void onEvent(F, arduino_event_id_t = 0) {}

  IPAddress localIP();
  IPAddress gatewayIP() { return IPAddress(192, 168, 1, 1); }
  IPAddress subnetMask() { return IPAddress(255, 255, 255, 0); }
  IPAddress dnsIP(uint8_t = 0) { return IPAddress(192, 168, 1, 1); }
  IPAddress broadcastIP() { return IPAddress(192, 168, 1, 255); }
  String macAddress();
  uint8_t *macAddress(uint8_t *mac);
  String SSID() { return String(ssid_); }
  String psk() { return String(); }
  String BSSIDstr() { return String("02:54:46:4F:58:01"); }
  int8_t RSSI() { return status() == WL_CONNECTED ? -52 : 0; }
  int32_t channel() { return 6; }
  int hostByName(const char *host, IPAddress &result);

  // Access point.
  bool softAP(const char *ssid, const char *passphrase = nullptr, int channel = 1, int hidden = 0, int maxConnections = 4);
  bool softAP(const String &ssid, const String &passphrase = String()) { return softAP(ssid.c_str(), passphrase.c_str()); }
  bool softAPConfig(IPAddress local, IPAddress gateway, IPAddress subnet);
  IPAddress softAPIP() { return apIp_; }
  uint8_t softAPgetStationNum() { return 0; }
  bool softAPdisconnect(bool = false) { return true; }
  String softAPmacAddress() { return String("24:A1:60:0B:EE:F1"); }

  // Scanning: a few virtual networks, plus the one being joined.
  int16_t scanNetworks(bool async = false, bool showHidden = false, bool passive = false, uint32_t maxMsPerChan = 300, uint8_t channel = 0);
  int16_t scanComplete() { return scanCount_; }
  void scanDelete() {}
  String SSID(uint8_t i);
  int32_t RSSI(uint8_t i);
  wifi_auth_mode_t encryptionType(uint8_t i);
  int32_t channel(uint8_t i) { return 1 + (i * 5) % 11; }

 private:
  wifi_mode_t mode_ = WIFI_STA;
  char ssid_[33] = "";
  char hostname_[33] = "esp32";
  unsigned long joinAt_ = 0;
  bool joining_ = false;
  bool connected_ = false;
  IPAddress ip_ = IPAddress(192, 168, 1, 50);
  IPAddress apIp_ = IPAddress(192, 168, 4, 1);
  int16_t scanCount_ = -2;
};

extern WiFiClass WiFi;
