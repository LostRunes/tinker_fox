// avr-libc's busy-wait delays, for libraries that include <util/delay.h> on non-ARM targets. Declares the
// core's delays directly rather than pulling in Arduino.h (such libraries may define pgmspace macros first).
#pragma once

#ifdef __cplusplus
extern "C" {
#endif
void delay(unsigned long);
void delayMicroseconds(unsigned int us);
#ifdef __cplusplus
}
#endif

static inline void _delay_ms(double ms) { delay((unsigned long)ms); }
static inline void _delay_us(double us) { delayMicroseconds((unsigned int)us); }
