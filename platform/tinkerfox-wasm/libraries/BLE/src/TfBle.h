// ESP32 BLE (scanning side) for Tinker Fox: BLEDevice, BLEScan, BLEAdvertisedDevice, BLEAddress, BLEUUID and
// BLEBeacon, as in arduino-esp32 3.x. A scan hears every Bluetooth LE advertiser in the circuit (beacons such
// as the IN100); advertising data is parsed from the raw payload like the real stack does. Acting as a BLE
// server or client (GATT) is not simulated.
#pragma once
#include <Arduino.h>
#include <string.h>
#include <vector>
#include "tf_hal.h"

#ifndef ENDIAN_CHANGE_U16
#define ENDIAN_CHANGE_U16(x) ((((x) & 0xFF00) >> 8) + (((x) & 0xFF) << 8))
#endif

class BLEAddress {
 public:
  BLEAddress() { memset(m_, 0, 6); }
  explicit BLEAddress(const uint8_t *a) { memcpy(m_, a, 6); }
  explicit BLEAddress(const String &s) {
    unsigned v[6] = {0};
    sscanf(s.c_str(), "%x:%x:%x:%x:%x:%x", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5]);
    for (int i = 0; i < 6; i++) m_[i] = v[i];
  }
  String toString() const {
    char b[18];
    snprintf(b, sizeof b, "%02x:%02x:%02x:%02x:%02x:%02x", m_[0], m_[1], m_[2], m_[3], m_[4], m_[5]);
    return String(b);
  }
  const uint8_t *getNative() const { return m_; }
  bool equals(const BLEAddress &o) const { return memcmp(m_, o.m_, 6) == 0; }
  bool operator==(const BLEAddress &o) const { return equals(o); }

 private:
  uint8_t m_[6];
};

class BLEUUID {
 public:
  BLEUUID() : len_(0) { memset(b_, 0, 16); }
  explicit BLEUUID(uint16_t u) : len_(2) {
    memset(b_, 0, 16);
    b_[0] = u & 0xff;
    b_[1] = u >> 8;
  }
  /** Little-endian bytes as they appear in advertising data. */
  BLEUUID(const uint8_t *le, size_t n) : len_(n) {
    memset(b_, 0, 16);
    memcpy(b_, le, n > 16 ? 16 : n);
  }
  explicit BLEUUID(const char *s) : BLEUUID(String(s)) {}
  explicit BLEUUID(const String &s) : len_(0) {
    memset(b_, 0, 16);
    String h = s;
    h.replace("-", "");
    if (h.startsWith("0x")) h = h.substring(2);
    len_ = h.length() / 2;
    for (size_t i = 0; i < len_; i++) b_[len_ - 1 - i] = strtol(h.substring(2 * i, 2 * i + 2).c_str(), nullptr, 16);
  }
  String toString() const {
    char b[40];
    if (len_ == 2) {
      // 16-bit UUIDs print in the Bluetooth base UUID.
      snprintf(b, sizeof b, "0000%02x%02x-0000-1000-8000-00805f9b34fb", b_[1], b_[0]);
      return String(b);
    }
    String out;
    for (int i = len_ - 1; i >= 0; i--) {
      char h[3];
      snprintf(h, 3, "%02x", b_[i]);
      out += h;
      int k = len_ - 1 - i;
      if (len_ == 16 && (k == 3 || k == 5 || k == 7 || k == 9)) out += "-";
    }
    return out;
  }
  bool equals(const BLEUUID &o) const { return toString() == o.toString(); }
  uint8_t bitSize() const { return len_ * 8; }

 private:
  uint8_t b_[16];
  size_t len_;
};

class BLEAdvertisedDevice {
 public:
  BLEAdvertisedDevice() {}
  BLEAdvertisedDevice(const uint8_t *addr, int rssi, const uint8_t *payload, int len) : addr_(addr), rssi_(rssi) {
    payload_.assign(payload, payload + len);
    for (int i = 0; i + 1 < len;) {
      int l = payload[i];
      if (!l || i + l >= len) break;
      uint8_t type = payload[i + 1];
      const uint8_t *d = payload + i + 2;
      int n = l - 1;
      if (type == 0x08 || type == 0x09) {
        name_ = "";
        for (int k = 0; k < n; k++) name_ += (char)d[k];
        hasName_ = true;
      }
      else if (type == 0xFF) mfg_ = String(""), mfgRaw_.assign(d, d + n), hasMfg_ = true;
      else if (type == 0x0A) tx_ = (int8_t)d[0], hasTx_ = true;
      else if (type == 0x02 || type == 0x03) uuids_.push_back(BLEUUID(d, 2));
      else if (type == 0x06 || type == 0x07) uuids_.push_back(BLEUUID(d, 16));
      else if (type == 0x16 && n >= 2) svcData_.assign(d + 2, d + n), svcDataUuid_ = BLEUUID(d, 2), hasSvcData_ = true;
      else if (type == 0x19 && n >= 2) appearance_ = d[0] | (d[1] << 8);
      i += l + 1;
    }
  }
  BLEAddress getAddress() { return addr_; }
  String getName() { return name_; }
  int getRSSI() { return rssi_; }
  int8_t getTXPower() { return tx_; }
  uint16_t getAppearance() { return appearance_; }
  String getManufacturerData() {
    String s;
    for (uint8_t b : mfgRaw_) s += (char)b;
    return s;
  }
  BLEUUID getServiceUUID() { return uuids_.empty() ? BLEUUID() : uuids_[0]; }
  BLEUUID getServiceUUID(int i) { return i < (int)uuids_.size() ? uuids_[i] : BLEUUID(); }
  int getServiceUUIDCount() { return uuids_.size(); }
  String getServiceData() {
    String s;
    for (uint8_t b : svcData_) s += (char)b;
    return s;
  }
  BLEUUID getServiceDataUUID() { return svcDataUuid_; }
  bool haveName() { return hasName_; }
  bool haveRSSI() { return true; }
  bool haveTXPower() { return hasTx_; }
  bool haveManufacturerData() { return hasMfg_; }
  bool haveServiceUUID() { return !uuids_.empty(); }
  bool haveServiceData() { return hasSvcData_; }
  bool haveAppearance() { return appearance_ != 0; }
  bool isAdvertisingService(BLEUUID u) {
    for (auto &x : uuids_)
      if (x.equals(u)) return true;
    return false;
  }
  uint8_t *getPayload() { return payload_.data(); }
  size_t getPayloadLength() { return payload_.size(); }
  String toString() {
    String s = "Name: " + name_ + ", Address: " + addr_.toString();
    if (hasMfg_) {
      s += ", manufacturer data: ";
      for (uint8_t b : mfgRaw_) {
        char h[3];
        snprintf(h, 3, "%02x", b);
        s += h;
      }
    }
    if (!uuids_.empty()) s += ", serviceUUID: " + uuids_[0].toString();
    if (hasTx_) s += ", txPower: " + String(tx_);
    s += ", rssi: " + String(rssi_);
    return s;
  }

 private:
  BLEAddress addr_;
  int rssi_ = 0;
  int8_t tx_ = 0;
  uint16_t appearance_ = 0;
  String name_, mfg_;
  std::vector<uint8_t> payload_, mfgRaw_, svcData_;
  std::vector<BLEUUID> uuids_;
  BLEUUID svcDataUuid_;
  bool hasName_ = false, hasMfg_ = false, hasTx_ = false, hasSvcData_ = false;
};

class BLEAdvertisedDeviceCallbacks {
 public:
  virtual ~BLEAdvertisedDeviceCallbacks() {}
  virtual void onResult(BLEAdvertisedDevice advertisedDevice) = 0;
};

class BLEScanResults {
 public:
  BLEScanResults() {}
  /** Lets 2.x-style `BLEScanResults r = scan->start(5);` work with 3.x's pointer return. */
  BLEScanResults(BLEScanResults *p) {
    if (p) devices = p->devices;
  }
  int getCount() { return devices.size(); }
  BLEAdvertisedDevice getDevice(uint32_t i) { return i < devices.size() ? devices[i] : BLEAdvertisedDevice(); }
  void dump() {
    for (auto &d : devices) Serial.println(d.toString());
  }
  std::vector<BLEAdvertisedDevice> devices;
};

class BLEScan {
 public:
  void setActiveScan(bool) {}
  void setInterval(uint16_t) {}
  void setWindow(uint16_t) {}
  void setAdvertisedDeviceCallbacks(BLEAdvertisedDeviceCallbacks *cb, bool = false, bool = true) { cb_ = cb; }
  /** Scans for `duration` seconds (blocking, like the real call) and returns what was heard. */
  BLEScanResults *start(uint32_t duration, bool is_continue = false) {
    if (!is_continue) results_.devices.clear();
    static uint8_t buf[4096];
    int n = tf_ble_scan(buf, sizeof buf, duration * 1000);
    int count = n > 0 ? buf[0] : 0;
    for (int k = 0, i = 1; k < count && i + 8 <= n; k++) {
      int rssi = (int8_t)buf[i + 6];
      int len = buf[i + 7];
      BLEAdvertisedDevice d(buf + i, rssi, buf + i + 8, len);
      i += 8 + len;
      bool known = false;
      for (auto &e : results_.devices)
        if (e.getAddress().equals(d.getAddress())) known = true;
      if (!known) results_.devices.push_back(d);
      if (cb_) cb_->onResult(d);
    }
    return &results_;
  }
  bool start(uint32_t duration, void (*done)(BLEScanResults), bool is_continue = false) {
    BLEScanResults *r = start(duration, is_continue);
    if (done) done(*r);
    return true;
  }
  void stop() {}
  void clearResults() { results_.devices.clear(); }
  BLEScanResults *getResults() { return &results_; }

 private:
  BLEAdvertisedDeviceCallbacks *cb_ = nullptr;
  BLEScanResults results_;
};

class BLEDevice {
 public:
  static void init(String name = "") { initialized() = true; }
  static void deinit(bool = false) { initialized() = false; }
  static bool getInitialized() { return initialized(); }
  static BLEScan *getScan() {
    static BLEScan scan;
    return &scan;
  }
  static BLEAddress getAddress() {
    static const uint8_t a[6] = {0x24, 0x6f, 0x28, 0x1a, 0x2b, 0x3c};
    return BLEAddress(a);
  }
  static void setPower(int) {}
  static String toString() { return "BD Address: " + getAddress().toString(); }

 private:
  static bool &initialized() {
    static bool v = false;
    return v;
  }
};

/** iBeacon payload helper (manufacturer data 4C 00 02 15 …). */
class BLEBeacon {
 public:
  void setData(const String &d) {
    if (d.length() < 25) return;
    for (int i = 0; i < 25; i++) raw_[i] = (uint8_t)d[i];
  }
  uint16_t getManufacturerId() { return raw_[0] | (raw_[1] << 8); }
  BLEUUID getProximityUUID() {
    uint8_t le[16];
    for (int i = 0; i < 16; i++) le[i] = raw_[4 + 15 - i];
    return BLEUUID(le, 16);
  }
  /** As stored on air (big-endian); ENDIAN_CHANGE_U16 gives the value. */
  uint16_t getMajor() { return raw_[20] | (raw_[21] << 8); }
  uint16_t getMinor() { return raw_[22] | (raw_[23] << 8); }
  int8_t getSignalPower() { return (int8_t)raw_[24]; }

 private:
  uint8_t raw_[25] = {0};
};
