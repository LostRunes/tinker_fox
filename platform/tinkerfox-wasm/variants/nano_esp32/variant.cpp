// Arduino pin numbers → ESP32-S3 GPIOs for the Nano ESP32 (see pins_arduino.h).
#include "tf_hal.h"

static const signed char GPIO_OF[] = {44, 43, 5, 6, 7, 8, 9, 10, 17, 18, 21, 38, 47, 48, 46, 0, 45, 1, 2, 3, 4, 11, 12, 13, 14};
static const int COUNT = sizeof(GPIO_OF) / sizeof(GPIO_OF[0]);

extern "C" int tf_remap_pin(int pin) { return pin >= 0 && pin < COUNT ? GPIO_OF[pin] : pin < 0 ? pin : -1; }
extern "C" int tf_unmap_pin(int gpio) {
  for (int i = 0; i < COUNT; i++)
    if (GPIO_OF[i] == gpio) return i;
  return -1;
}
