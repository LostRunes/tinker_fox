#pragma once
#include "gpio.h"
// RTC-domain pin settings need no emulation here.
#define rtc_gpio_deinit(pin) ((void)(pin))
#define rtc_gpio_is_valid_gpio(pin) ((pin) == 0 || (pin) == 2 || (pin) == 4 || ((pin) >= 12 && (pin) <= 15) || ((pin) >= 25 && (pin) <= 27) || ((pin) >= 32 && (pin) <= 39))
