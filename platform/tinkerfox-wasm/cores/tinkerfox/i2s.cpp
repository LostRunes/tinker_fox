// Legacy ESP-IDF I2S driver on the Tinker Fox HAL (see driver/i2s.h).
#include "driver/i2s.h"
#include <stdlib.h>
#include <string.h>
#include "tf_hal.h"

namespace {
struct Port {
  bool installed = false;
  i2s_config_t cfg{};
  i2s_pin_config_t pins{-1, -1, -1, -1, -1};
};
Port ports[2];

int channelsOf(const i2s_config_t &c) {
  return c.channel_format == I2S_CHANNEL_FMT_ONLY_LEFT || c.channel_format == I2S_CHANNEL_FMT_ONLY_RIGHT ? 1 : 2;
}
int bytesPerSample(const i2s_config_t &c) {
  return c.bits_per_sample <= 8 ? 1 : c.bits_per_sample <= 16 ? 2 : 4;
}
}  // namespace

extern "C" {

esp_err_t i2s_driver_install(i2s_port_t n, const i2s_config_t *c, int, void *) {
  if (n < 0 || n > 1 || !c) return ESP_FAIL;
  ports[n].installed = true;
  ports[n].cfg = *c;
  return ESP_OK;
}
esp_err_t i2s_driver_uninstall(i2s_port_t n) {
  if (n < 0 || n > 1) return ESP_FAIL;
  ports[n].installed = false;
  return ESP_OK;
}
esp_err_t i2s_set_pin(i2s_port_t n, const i2s_pin_config_t *p) {
  if (n < 0 || n > 1 || !p) return ESP_FAIL;
  Port &port = ports[n];
  if (p->bck_io_num != I2S_PIN_NO_CHANGE) port.pins.bck_io_num = p->bck_io_num;
  if (p->ws_io_num != I2S_PIN_NO_CHANGE) port.pins.ws_io_num = p->ws_io_num;
  if (p->data_out_num != I2S_PIN_NO_CHANGE) port.pins.data_out_num = p->data_out_num;
  if (p->data_in_num != I2S_PIN_NO_CHANGE) port.pins.data_in_num = p->data_in_num;
  return ESP_OK;
}
esp_err_t i2s_set_clk(i2s_port_t n, uint32_t rate, uint32_t bits, i2s_channel_t ch) {
  if (n < 0 || n > 1) return ESP_FAIL;
  ports[n].cfg.sample_rate = rate;
  ports[n].cfg.bits_per_sample = (i2s_bits_per_sample_t)(bits & 0xffff);
  ports[n].cfg.channel_format = ch == I2S_CHANNEL_MONO ? I2S_CHANNEL_FMT_ONLY_LEFT : I2S_CHANNEL_FMT_RIGHT_LEFT;
  return ESP_OK;
}
esp_err_t i2s_set_sample_rates(i2s_port_t n, uint32_t rate) {
  if (n < 0 || n > 1) return ESP_FAIL;
  ports[n].cfg.sample_rate = rate;
  return ESP_OK;
}
esp_err_t i2s_zero_dma_buffer(i2s_port_t) { return ESP_OK; }
esp_err_t i2s_start(i2s_port_t) { return ESP_OK; }
esp_err_t i2s_stop(i2s_port_t) { return ESP_OK; }

esp_err_t i2s_write(i2s_port_t n, const void *src, size_t size, size_t *written, TickType_t) {
  if (n < 0 || n > 1 || !ports[n].installed) return ESP_FAIL;
  const Port &p = ports[n];
  int ch = channelsOf(p.cfg);
  int bps = bytesPerSample(p.cfg);
  int samples = (int)(size / bps);
  int frames = samples / ch;
  // The HAL takes 16-bit samples: wider ones keep their top 16 bits.
  int16_t *buf = (int16_t *)malloc((size_t)frames * ch * 2 + 2);
  const uint8_t *b = (const uint8_t *)src;
  for (int i = 0; i < frames * ch; i++) {
    if (bps == 2) buf[i] = (int16_t)(b[2 * i] | (b[2 * i + 1] << 8));
    else if (bps == 4) buf[i] = (int16_t)(b[4 * i + 2] | (b[4 * i + 3] << 8));
    else buf[i] = (int16_t)(((int)b[i] - 128) << 8);
  }
  tf_i2s_write(n, buf, frames, ch, p.cfg.sample_rate, p.pins.bck_io_num, p.pins.ws_io_num, p.pins.data_out_num);
  free(buf);
  if (written) *written = (size_t)frames * ch * bps;
  return ESP_OK;
}

esp_err_t i2s_read(i2s_port_t n, void *dest, size_t size, size_t *read, TickType_t) {
  if (n < 0 || n > 1 || !ports[n].installed) return ESP_FAIL;
  const Port &p = ports[n];
  int ch = channelsOf(p.cfg);
  int bps = bytesPerSample(p.cfg);
  int frames = (int)(size / bps) / ch;
  int32_t *buf = (int32_t *)malloc((size_t)frames * ch * 4 + 4);
  tf_i2s_read(n, buf, frames, ch, p.cfg.sample_rate, p.pins.bck_io_num, p.pins.ws_io_num, p.pins.data_in_num);
  uint8_t *out = (uint8_t *)dest;
  for (int i = 0; i < frames * ch; i++) {
    if (bps == 4) memcpy(out + 4 * i, &buf[i], 4);
    else if (bps == 2) {
      int16_t v = (int16_t)(buf[i] >> 16);
      memcpy(out + 2 * i, &v, 2);
    } else out[i] = (uint8_t)((buf[i] >> 24) + 128);
  }
  free(buf);
  if (read) *read = (size_t)frames * ch * bps;
  return ESP_OK;
}
}
