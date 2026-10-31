// Arduino-ESP32 3.x RMT API (transmit side): items become a waveform the simulator plays on the pin.
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum { RMT_RX_MODE = 0, RMT_TX_MODE = 1 } rmt_ch_dir_t;
typedef enum {
  RMT_MEM_NUM_BLOCKS_1 = 1,
  RMT_MEM_NUM_BLOCKS_2,
  RMT_MEM_NUM_BLOCKS_3,
  RMT_MEM_NUM_BLOCKS_4,
  RMT_MEM_NUM_BLOCKS_5,
  RMT_MEM_NUM_BLOCKS_6,
  RMT_MEM_NUM_BLOCKS_7,
  RMT_MEM_NUM_BLOCKS_8,
} rmt_reserve_memsize_t;

typedef union {
  struct {
    uint32_t duration0 : 15;
    uint32_t level0 : 1;
    uint32_t duration1 : 15;
    uint32_t level1 : 1;
  };
  uint32_t val;
} rmt_data_t;

#define RMT_WAIT_FOR_EVER ((uint32_t)0x7FFFFFFF)
#define RMT_NO_WAIT ((uint32_t)0)

bool rmtInit(int pin, rmt_ch_dir_t channel_direction, rmt_reserve_memsize_t memsize, uint32_t frequency_Hz);
bool rmtDeinit(int pin);
bool rmtWrite(int pin, rmt_data_t *data, size_t num_rmt_symbols, uint32_t timeout_ms);
bool rmtWriteAsync(int pin, rmt_data_t *data, size_t num_rmt_symbols);
bool rmtWriteLooping(int pin, rmt_data_t *data, size_t num_rmt_symbols);
bool rmtTransmitCompleted(int pin);
bool rmtSetCarrier(int pin, bool carrier_en, bool carrier_level, uint32_t frequency_Hz, float duty_percent);
bool rmtSetEOT(int pin, uint8_t EOT_Level);
uint32_t rmtSetTick(int pin, uint32_t tick_ns);

#ifdef __cplusplus
}
#endif
