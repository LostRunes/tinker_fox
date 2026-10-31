// Flash-string helpers: plain memory on WebAssembly (ArduinoCore-API's AVR compatibility header).
#pragma once
#include "api/deprecated-avr-comp/avr/pgmspace.h"
#ifndef pgm_read_ptr_near
#define pgm_read_ptr_near(addr) pgm_read_ptr(addr)
#endif
