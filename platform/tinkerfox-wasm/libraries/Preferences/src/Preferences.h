// ESP32 Preferences (key-value storage in NVS), kept in memory for the simulation run.
#pragma once
#include "Arduino.h"

class Preferences {
 public:
  bool begin(const char *name, bool readOnly = false, const char * = nullptr);
  void end() { ns_ = -1; }
  bool clear();
  bool remove(const char *key);
  bool isKey(const char *key) { return find(key) >= 0; }

  size_t putChar(const char *key, int8_t v) { return putBytes(key, &v, sizeof v); }
  size_t putUChar(const char *key, uint8_t v) { return putBytes(key, &v, sizeof v); }
  size_t putShort(const char *key, int16_t v) { return putBytes(key, &v, sizeof v); }
  size_t putUShort(const char *key, uint16_t v) { return putBytes(key, &v, sizeof v); }
  size_t putInt(const char *key, int32_t v) { return putBytes(key, &v, sizeof v); }
  size_t putUInt(const char *key, uint32_t v) { return putBytes(key, &v, sizeof v); }
  size_t putLong(const char *key, int32_t v) { return putBytes(key, &v, sizeof v); }
  size_t putULong(const char *key, uint32_t v) { return putBytes(key, &v, sizeof v); }
  size_t putLong64(const char *key, int64_t v) { return putBytes(key, &v, sizeof v); }
  size_t putULong64(const char *key, uint64_t v) { return putBytes(key, &v, sizeof v); }
  size_t putFloat(const char *key, float v) { return putBytes(key, &v, sizeof v); }
  size_t putDouble(const char *key, double v) { return putBytes(key, &v, sizeof v); }
  size_t putBool(const char *key, bool v) { return putUChar(key, v ? 1 : 0); }
  size_t putString(const char *key, const char *v) { return putBytes(key, v, strlen(v) + 1); }
  size_t putString(const char *key, const String &v) { return putString(key, v.c_str()); }
  size_t putBytes(const char *key, const void *value, size_t len);

  int8_t getChar(const char *key, int8_t d = 0) { return get(key, d); }
  uint8_t getUChar(const char *key, uint8_t d = 0) { return get(key, d); }
  int16_t getShort(const char *key, int16_t d = 0) { return get(key, d); }
  uint16_t getUShort(const char *key, uint16_t d = 0) { return get(key, d); }
  int32_t getInt(const char *key, int32_t d = 0) { return get(key, d); }
  uint32_t getUInt(const char *key, uint32_t d = 0) { return get(key, d); }
  int32_t getLong(const char *key, int32_t d = 0) { return get(key, d); }
  uint32_t getULong(const char *key, uint32_t d = 0) { return get(key, d); }
  int64_t getLong64(const char *key, int64_t d = 0) { return get(key, d); }
  uint64_t getULong64(const char *key, uint64_t d = 0) { return get(key, d); }
  float getFloat(const char *key, float d = NAN) { return get(key, d); }
  double getDouble(const char *key, double d = NAN) { return get(key, d); }
  bool getBool(const char *key, bool d = false) { return getUChar(key, d ? 1 : 0) != 0; }
  String getString(const char *key, const String &d = String());
  size_t getString(const char *key, char *value, size_t maxLen);
  size_t getBytesLength(const char *key);
  size_t getBytes(const char *key, void *buf, size_t maxLen);
  size_t freeEntries() { return 64; }

 private:
  int find(const char *key);
  template <typename T>
  T get(const char *key, T d) {
    T v = d;
    getBytes(key, &v, sizeof v) == sizeof v ? void() : void(v = d);
    return v;
  }
  int ns_ = -1;
  bool readOnly_ = false;
};
