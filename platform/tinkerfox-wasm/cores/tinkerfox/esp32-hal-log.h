// Core debug logging. Off by default, as with Arduino-ESP32's "Core Debug Level: None".
#pragma once
#define ARDUHAL_LOG_LEVEL_NONE 0
#define ARDUHAL_LOG_LEVEL_ERROR 1
#define ARDUHAL_LOG_LEVEL_WARN 2
#define ARDUHAL_LOG_LEVEL_INFO 3
#define ARDUHAL_LOG_LEVEL_DEBUG 4
#define ARDUHAL_LOG_LEVEL_VERBOSE 5
#ifndef CORE_DEBUG_LEVEL
#define CORE_DEBUG_LEVEL ARDUHAL_LOG_LEVEL_NONE
#endif
#define log_e(format, ...) ((void)0)
#define log_w(format, ...) ((void)0)
#define log_i(format, ...) ((void)0)
#define log_d(format, ...) ((void)0)
#define log_v(format, ...) ((void)0)
#define log_n(format, ...) ((void)0)
#define isr_log_e(format, ...) ((void)0)
#define isr_log_w(format, ...) ((void)0)
#define isr_log_i(format, ...) ((void)0)
#define isr_log_d(format, ...) ((void)0)
#define isr_log_v(format, ...) ((void)0)
#define log_buf_e(b, l) ((void)0)
#define log_buf_w(b, l) ((void)0)
#define log_buf_i(b, l) ((void)0)
#define log_buf_d(b, l) ((void)0)
#define log_buf_v(b, l) ((void)0)
#define ESP_LOGE(tag, format, ...) ((void)0)
#define ESP_LOGW(tag, format, ...) ((void)0)
#define ESP_LOGI(tag, format, ...) ((void)0)
#define ESP_LOGD(tag, format, ...) ((void)0)
#define ESP_LOGV(tag, format, ...) ((void)0)
#define ESP_EARLY_LOGE(tag, format, ...) ((void)0)
#define ESP_EARLY_LOGW(tag, format, ...) ((void)0)
#define ESP_EARLY_LOGI(tag, format, ...) ((void)0)
#define ESP_EARLY_LOGD(tag, format, ...) ((void)0)
#define ESP_EARLY_LOGV(tag, format, ...) ((void)0)
#define ESP_LOG_BUFFER_HEX(tag, buffer, len) ((void)0)
#define ESP_LOG_BUFFER_HEXDUMP(tag, buffer, len, level) ((void)0)
typedef enum { ESP_LOG_NONE, ESP_LOG_ERROR, ESP_LOG_WARN, ESP_LOG_INFO, ESP_LOG_DEBUG, ESP_LOG_VERBOSE } esp_log_level_t;
#define esp_log_level_set(tag, level) ((void)0)
