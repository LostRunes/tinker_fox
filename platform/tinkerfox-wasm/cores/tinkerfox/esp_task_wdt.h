#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "esp_system.h"
#ifdef __cplusplus
extern "C" {
#endif
static inline esp_err_t esp_task_wdt_init(uint32_t timeout_s, bool panic) { (void)timeout_s; (void)panic; return ESP_OK; }
static inline esp_err_t esp_task_wdt_add(void *task) { (void)task; return ESP_OK; }
static inline esp_err_t esp_task_wdt_delete(void *task) { (void)task; return ESP_OK; }
static inline esp_err_t esp_task_wdt_reset(void) { return ESP_OK; }
static inline esp_err_t esp_task_wdt_deinit(void) { return ESP_OK; }
#ifdef __cplusplus
}
#endif
