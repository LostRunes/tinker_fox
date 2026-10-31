// The core presents itself as Arduino-ESP32 3.0 on ESP-IDF 5.1, the current mainstream release.
#pragma once
#define ESP_IDF_VERSION_MAJOR 5
#define ESP_IDF_VERSION_MINOR 1
#define ESP_IDF_VERSION_PATCH 4
#define ESP_IDF_VERSION_VAL(major, minor, patch) (((major) << 16) | ((minor) << 8) | (patch))
#define ESP_IDF_VERSION ESP_IDF_VERSION_VAL(ESP_IDF_VERSION_MAJOR, ESP_IDF_VERSION_MINOR, ESP_IDF_VERSION_PATCH)
#ifdef __cplusplus
extern "C" {
#endif
static inline const char *esp_get_idf_version(void) { return "v5.1.4-tinkerfox"; }
#ifdef __cplusplus
}
#endif
