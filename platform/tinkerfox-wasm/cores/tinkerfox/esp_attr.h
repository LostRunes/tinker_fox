// ESP-IDF section attributes (IRAM_ATTR, RTC_DATA_ATTR, …): no-ops on the simulator; defined in Arduino.h.
#pragma once
#include "Arduino.h"
#ifndef RTC_NOINIT_ATTR
#define RTC_NOINIT_ATTR
#endif
#ifndef RTC_FAST_ATTR
#define RTC_FAST_ATTR
#endif
#ifndef RTC_SLOW_ATTR
#define RTC_SLOW_ATTR
#endif
#ifndef NOINIT_ATTR
#define NOINIT_ATTR
#endif
