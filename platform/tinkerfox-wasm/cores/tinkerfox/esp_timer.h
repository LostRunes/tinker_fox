#pragma once
#include <stdint.h>
#include "esp_system.h"

#ifdef __cplusplus
extern "C" {
#endif

/** Microseconds since boot. */
unsigned long long esp_timer_get_time(void);

#ifdef __cplusplus
}
#endif
