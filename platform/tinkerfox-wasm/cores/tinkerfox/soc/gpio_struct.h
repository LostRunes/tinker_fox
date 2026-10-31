// ESP32 GPIO peripheral registers, emulated with C++ proxies so libraries that poke them directly
// (OneWire, fast bit-banging) drive the simulated pins. Covers GPIO0–39: in/in1, out/out1 with
// their w1ts/w1tc set/clear registers, and enable/enable1 with w1ts/w1tc.
#pragma once
#include <stdint.h>
#include "../tf_hal.h"

#ifdef __cplusplus

namespace tf_gpio {

/** Which register bank a proxy stands for. */
enum Kind { IN, OUT, OUT_SET, OUT_CLR, EN, EN_SET, EN_CLR };

uint32_t read(Kind kind, int bank);
void write(Kind kind, int bank, uint32_t value);

template <Kind K, int Bank>
struct Reg {
  operator uint32_t() const { return read(K, Bank); }
  Reg &operator=(uint32_t v) {
    write(K, Bank, v);
    return *this;
  }
  Reg &operator|=(uint32_t v) { return *this = read(K, Bank) | v; }
  Reg &operator&=(uint32_t v) { return *this = read(K, Bank) & v; }
};

/** Registers that libraries reach both directly and through `.val`. */
template <Kind K, int Bank>
struct RegVal : Reg<K, Bank> {
  using Reg<K, Bank>::operator=;
  Reg<K, Bank> val;
};

struct Device {
  RegVal<IN, 0> in;
  RegVal<IN, 1> in1;
  RegVal<OUT, 0> out;
  RegVal<OUT, 1> out1;
  RegVal<OUT_SET, 0> out_w1ts;
  RegVal<OUT_CLR, 0> out_w1tc;
  RegVal<OUT_SET, 1> out1_w1ts;
  RegVal<OUT_CLR, 1> out1_w1tc;
  RegVal<EN, 0> enable;
  RegVal<EN, 1> enable1;
  RegVal<EN_SET, 0> enable_w1ts;
  RegVal<EN_CLR, 0> enable_w1tc;
  RegVal<EN_SET, 1> enable1_w1ts;
  RegVal<EN_CLR, 1> enable1_w1tc;
};

}  // namespace tf_gpio

typedef tf_gpio::Device gpio_dev_t;
extern gpio_dev_t GPIO;

#endif
