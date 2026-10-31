#include "Preferences.h"
#include <stdlib.h>

// All namespaces share one small table of entries.
struct Entry {
  int ns;
  char key[16];
  uint8_t *data;
  size_t len;
};
static const int MAX_ENTRIES = 128;
static Entry entries[MAX_ENTRIES];
static char namespaces[16][16];
static int namespaceCount = 0;

bool Preferences::begin(const char *name, bool readOnly, const char *) {
  readOnly_ = readOnly;
  for (int i = 0; i < namespaceCount; i++)
    if (!strncmp(namespaces[i], name, 15)) {
      ns_ = i;
      return true;
    }
  if (namespaceCount >= 16) return false;
  strncpy(namespaces[namespaceCount], name, 15);
  ns_ = namespaceCount++;
  return true;
}

int Preferences::find(const char *key) {
  if (ns_ < 0) return -1;
  for (int i = 0; i < MAX_ENTRIES; i++)
    if (entries[i].data && entries[i].ns == ns_ && !strncmp(entries[i].key, key, 15)) return i;
  return -1;
}

bool Preferences::clear() {
  if (ns_ < 0 || readOnly_) return false;
  for (Entry &e : entries)
    if (e.data && e.ns == ns_) {
      free(e.data);
      e.data = nullptr;
    }
  return true;
}

bool Preferences::remove(const char *key) {
  int i = find(key);
  if (i < 0 || readOnly_) return false;
  free(entries[i].data);
  entries[i].data = nullptr;
  return true;
}

size_t Preferences::putBytes(const char *key, const void *value, size_t len) {
  if (ns_ < 0 || readOnly_) return 0;
  int i = find(key);
  if (i < 0)
    for (int j = 0; j < MAX_ENTRIES; j++)
      if (!entries[j].data) {
        i = j;
        break;
      }
  if (i < 0) return 0;
  Entry &e = entries[i];
  free(e.data);
  e.ns = ns_;
  strncpy(e.key, key, 15);
  e.key[15] = 0;
  e.data = (uint8_t *)malloc(len ? len : 1);
  memcpy(e.data, value, len);
  e.len = len;
  return len;
}

size_t Preferences::getBytesLength(const char *key) {
  int i = find(key);
  return i < 0 ? 0 : entries[i].len;
}

size_t Preferences::getBytes(const char *key, void *buf, size_t maxLen) {
  int i = find(key);
  if (i < 0 || entries[i].len > maxLen) return 0;
  memcpy(buf, entries[i].data, entries[i].len);
  return entries[i].len;
}

String Preferences::getString(const char *key, const String &d) {
  int i = find(key);
  return i < 0 ? d : String((const char *)entries[i].data);
}

size_t Preferences::getString(const char *key, char *value, size_t maxLen) {
  int i = find(key);
  if (i < 0 || entries[i].len > maxLen) return 0;
  memcpy(value, entries[i].data, entries[i].len);
  return entries[i].len;
}
