// Tinker Fox hardware abstraction: the only way a sketch touches the simulated circuit.
// Each function is a WebAssembly import implemented by the simulator (src/sim/hal/).
#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TF_IMPORT(name) __attribute__((import_module("tf"), import_name(#name)))

/** Pin modes as the simulator sees them. */
enum { TF_INPUT = 0, TF_OUTPUT = 1, TF_INPUT_PULLUP = 2, TF_INPUT_PULLDOWN = 3, TF_OUTPUT_OPEN_DRAIN = 4 };

/*
 * Boards with Arduino-style pin numbers (Nano ESP32, Nucleo) build with -DTF_PIN_REMAP: their variant
 * implements tf_remap_pin (sketch pin → simulator GPIO; negative numbers pass through) and tf_unmap_pin
 * (the reverse, for interrupts), and every call below that takes a pin is translated on the way out.
 */
#ifdef TF_PIN_REMAP
int tf_remap_pin(int pin);
int tf_unmap_pin(int gpio);
#define TF_PIN(p) tf_remap_pin(p)
#else
#define TF_PIN(p) (p)
#endif

TF_IMPORT(pin_mode) void tf_raw_pin_mode(int pin, int mode);
TF_IMPORT(digital_write) void tf_raw_digital_write(int pin, int high);
TF_IMPORT(digital_read) int tf_raw_digital_read(int pin);
/** Pin voltage in millivolts (ADC pins). */
TF_IMPORT(analog_read_mv) int tf_raw_analog_read_mv(int pin);
/** Hardware PWM on a pin: frequency in Hz and duty 0…1; frequency 0 stops it. */
TF_IMPORT(pwm) void tf_raw_pwm(int pin, double hz, double duty);
/** DAC output (ESP32 GPIO25/26), in millivolts. */
TF_IMPORT(dac_write_mv) void tf_raw_dac_write_mv(int pin, int mv);
static inline void tf_pin_mode(int pin, int mode) { tf_raw_pin_mode(TF_PIN(pin), mode); }
static inline void tf_digital_write(int pin, int high) { tf_raw_digital_write(TF_PIN(pin), high); }
static inline int tf_digital_read(int pin) { return tf_raw_digital_read(TF_PIN(pin)); }
static inline int tf_analog_read_mv(int pin) { return tf_raw_analog_read_mv(TF_PIN(pin)); }
static inline void tf_pwm(int pin, double hz, double duty) { tf_raw_pwm(TF_PIN(pin), hz, duty); }
static inline void tf_dac_write_mv(int pin, int mv) { tf_raw_dac_write_mv(TF_PIN(pin), mv); }

/** Sketch time in microseconds. */
TF_IMPORT(micros) double tf_micros(void);
/** Lets `us` microseconds of simulated time pass (delay). With several FreeRTOS tasks it may return 1 instead,
 *  meaning another task runs first: the caller then yields with tf_task_yield. `may_yield` is 0 inside critical
 *  sections. */
TF_IMPORT(sleep_us) int tf_raw_sleep_us(double us, int may_yield);
/** Suspends the current FreeRTOS task until the scheduler picks it again (needs WebAssembly JSPI). */
TF_IMPORT(task_yield) void tf_task_yield(void);
/** Critical-section depth (portENTER_CRITICAL, vTaskSuspendAll): no task switches while it is above 0. */
extern int tf_critical_nesting;
static inline void tf_sleep_us(double us) {
  if (tf_raw_sleep_us(us, tf_critical_nesting == 0)) tf_task_yield();
}
/** At start-up: hands over the RTC memory range (restored to its contents before a deep sleep or restart) and
 *  returns the wake-up cause | reset reason << 8 (ESP-IDF's esp_sleep_wakeup_cause_t / esp_reset_reason_t). */
TF_IMPORT(boot) int tf_boot(void *rtc_start, void *rtc_end);
/** Deep sleep until `us` passes (0 = no timer) or the ext0 pin reads `ext0_level` (pin -1 = none) or the ext1
 *  pins (64-bit mask in two halves) meet `ext1_mode`; the chip then boots again. Never returns. */
TF_IMPORT(deep_sleep) void tf_deep_sleep(double us, int ext0_pin, int ext0_level, uint32_t ext1_lo, uint32_t ext1_hi, int ext1_mode);
/** Software reset (esp_restart): boots again, keeping RTC memory. Never returns. */
TF_IMPORT(restart) void tf_restart(void);
/** What tf_boot returned. */
extern int tf_boot_info;

/** A FreeRTOS task: `tcb` is passed to the exported tf_task_entry on its own stack (top at `stack_top`).
 *  Returns the task id, or -1 when tasks can't run here. */
TF_IMPORT(task_create) int tf_task_create(void *tcb, int stack_top, int priority);
TF_IMPORT(task_current) int tf_task_current(void);
/** Removes a task; deleting the current one never returns. */
TF_IMPORT(task_delete) void tf_task_delete(int id);
/** Suspends (1) or resumes (0) a task; suspending the current one returns once it is resumed. */
TF_IMPORT(task_suspend) void tf_task_suspend(int id, int suspend);
TF_IMPORT(task_priority) void tf_task_priority(int id, int priority);

TF_IMPORT(serial_begin) void tf_raw_serial_begin(int port, uint32_t baud, int rx, int tx);
static inline void tf_serial_begin(int port, uint32_t baud, int rx, int tx) { tf_raw_serial_begin(port, baud, TF_PIN(rx), TF_PIN(tx)); }
TF_IMPORT(serial_write) void tf_serial_write(int port, const uint8_t *data, int len);
TF_IMPORT(serial_available) int tf_serial_available(int port);
/** Next received byte, or -1. `peek` leaves it in the buffer. */
TF_IMPORT(serial_read) int tf_serial_read(int port, int peek);

TF_IMPORT(i2c_begin) void tf_raw_i2c_begin(int bus, int sda, int scl, uint32_t hz);
static inline void tf_i2c_begin(int bus, int sda, int scl, uint32_t hz) { tf_raw_i2c_begin(bus, TF_PIN(sda), TF_PIN(scl), hz); }
/** Writes `len` bytes to `addr`. Returns 0 on success, 2 if the address NACKs, 3 if data NACKs. */
TF_IMPORT(i2c_write) int tf_i2c_write(int bus, int addr, const uint8_t *data, int len, int stop);
/** Reads up to `len` bytes from `addr`; returns how many were read (0 if the address NACKs). */
TF_IMPORT(i2c_read) int tf_i2c_read(int bus, int addr, uint8_t *data, int len, int stop);

TF_IMPORT(spi_begin) void tf_raw_spi_begin(int bus, int sck, int miso, int mosi, uint32_t hz, int mode);
static inline void tf_spi_begin(int bus, int sck, int miso, int mosi, uint32_t hz, int mode) { tf_raw_spi_begin(bus, TF_PIN(sck), TF_PIN(miso), TF_PIN(mosi), hz, mode); }
/** Full-duplex transfer, in place. */
TF_IMPORT(spi_transfer) void tf_spi_transfer(int bus, uint8_t *data, int len);

/** Watches a pin for interrupts (mode: 1 change, 2 falling, 3 rising; 0 stops). */
TF_IMPORT(attach_interrupt) void tf_raw_attach_interrupt(int pin, int mode);
static inline void tf_attach_interrupt(int pin, int mode) { tf_raw_attach_interrupt(TF_PIN(pin), mode); }
/** Sends a WS2812 (NeoPixel) bit stream on a pin. */
TF_IMPORT(neopixel_show) void tf_raw_neopixel_show(int pin, const uint8_t *data, int len, int khz);
static inline void tf_neopixel_show(int pin, const uint8_t *data, int len, int khz) { tf_raw_neopixel_show(TF_PIN(pin), data, len, khz); }
/** Register-level GPIO: the output latch and the output enable, separately. */
TF_IMPORT(gpio_write) void tf_raw_gpio_write(int pin, int high);
TF_IMPORT(gpio_direction) void tf_raw_gpio_direction(int pin, int output);
static inline void tf_gpio_write(int pin, int high) { tf_raw_gpio_write(TF_PIN(pin), high); }
static inline void tf_gpio_direction(int pin, int output) { tf_raw_gpio_direction(TF_PIN(pin), output); }
/**
 * Plays RMT items on a pin: each 32-bit item is {duration0:15, level0:1, duration1:15, level1:1}
 * in ticks of `tick_ns`; a zero duration ends the stream. Sketch time advances by its length.
 */
TF_IMPORT(rmt_write) void tf_raw_rmt_write(int pin, const uint32_t *items, int count, double tick_ns);
static inline void tf_rmt_write(int pin, const uint32_t *items, int count, double tick_ns) { tf_raw_rmt_write(TF_PIN(pin), items, count, tick_ns); }
/** Hardware timer alarm: fires tf_dispatch_timer(id) every `period_us` (once unless `reload`); period 0 stops it. */
TF_IMPORT(timer_alarm) void tf_timer_alarm(int id, double period_us, int reload);

/** Exported: the simulator calls this when a hardware timer alarm fires. */
void tf_dispatch_timer(int id);
/** I²S out: `frames` interleaved frames of `channels` 16-bit samples at `rate` Hz on BCK/WS/SD; blocks for their duration. */
TF_IMPORT(i2s_write) void tf_raw_i2s_write(int port, const int16_t *data, int frames, int channels, uint32_t rate, int bck, int ws, int sd);
/** I²S in: fills `frames` × `channels` left-justified 32-bit samples from the device on SD; returns frames. */
// Bluetooth LE: scan for `ms`; fills `buf` with [count, then per advertiser address ×6, RSSI, length, payload].
TF_IMPORT(ble_scan) int tf_ble_scan(uint8_t *buf, int max, int ms);
// Camera: probe the sensor on these SCCB pins (−1 if none), grab a frame (returns its size), copy it out.
TF_IMPORT(cam_probe) int tf_raw_cam_probe(int sda, int scl);
// flags: bit 0 vflip, bit 1 hmirror, bit 2 colour bar; brightness −2…2.
TF_IMPORT(cam_capture) int tf_raw_cam_capture(int sda, int scl, int width, int height, int format, int quality, int flags, int brightness);
TF_IMPORT(cam_copy) void tf_cam_copy(uint8_t *dest, int len);
static inline int tf_cam_probe(int sda, int scl) { return tf_raw_cam_probe(TF_PIN(sda), TF_PIN(scl)); }
static inline int tf_cam_capture(int sda, int scl, int width, int height, int format, int quality, int flags, int brightness) { return tf_raw_cam_capture(TF_PIN(sda), TF_PIN(scl), width, height, format, quality, flags, brightness); }
TF_IMPORT(i2s_read) int tf_raw_i2s_read(int port, int32_t *data, int frames, int channels, uint32_t rate, int bck, int ws, int sd);
static inline void tf_i2s_write(int port, const int16_t *data, int frames, int channels, uint32_t rate, int bck, int ws, int sd) { tf_raw_i2s_write(port, data, frames, channels, rate, TF_PIN(bck), TF_PIN(ws), TF_PIN(sd)); }
static inline int tf_i2s_read(int port, int32_t *data, int frames, int channels, uint32_t rate, int bck, int ws, int sd) { return tf_raw_i2s_read(port, data, frames, channels, rate, TF_PIN(bck), TF_PIN(ws), TF_PIN(sd)); }
/** Square wave on a pin for `ms` milliseconds (0 = until noTone). */
TF_IMPORT(tone) void tf_raw_tone(int pin, uint32_t hz, uint32_t ms);
static inline void tf_tone(int pin, uint32_t hz, uint32_t ms) { tf_raw_tone(TF_PIN(pin), hz, ms); }
/** Prints a line to the simulator log (debugging). */
TF_IMPORT(log) void tf_log(const char *text, int len);

/** Socket states (see src/sim/hal/net-protocol.ts). */
enum { TF_SOCK_FREE = 0, TF_SOCK_CONNECTING = 1, TF_SOCK_OPEN = 2, TF_SOCK_CLOSED = 3, TF_SOCK_FAILED = 4 };
/** Outbound sockets are 0–7 (chosen by the sketch); sockets accepted by a server are 8–15. */
#define TF_MAX_CLIENT_SOCKETS 8
#define TF_MAX_LISTENERS 4

/** Starts connecting socket `sock` to host:port (TLS if `tls`); poll tf_net_state for the result. */
TF_IMPORT(net_connect) int tf_net_connect(int sock, const char *host, int hostLen, int port, int tls);
TF_IMPORT(net_state) int tf_net_state(int sock);
TF_IMPORT(net_available) int tf_net_available(int sock);
/** Copies up to `len` received bytes; `peek` leaves them buffered. Returns the count. */
TF_IMPORT(net_read) int tf_net_read(int sock, uint8_t *data, int len, int peek);
TF_IMPORT(net_send) int tf_net_send(int sock, const uint8_t *data, int len);
TF_IMPORT(net_close) void tf_net_close(int sock);
/** Opens a server on a board port; incoming connections queue for tf_net_accept. */
TF_IMPORT(net_listen) int tf_net_listen(int listener, int port);
/** Next accepted socket for a listener, or -1. */
TF_IMPORT(net_accept) int tf_net_accept(int listener);
/** Opens socket `sock` (0–7) for UDP on a local port (0 = any). Datagrams arrive through tf_net_read, each as
 *  [length (2 bytes, big-endian), source IPv4 (4), source port (2, big-endian)] followed by the payload. */
TF_IMPORT(net_udp) int tf_net_udp(int sock, int port);
/** Sends one datagram from UDP socket `sock` to host:port. */
TF_IMPORT(net_sendto) int tf_net_sendto(int sock, const char *host, int hostLen, int port, const uint8_t *data, int len);

/** Exported: the simulator calls this to run a pin's interrupt handler. */
void tf_dispatch_interrupt(int pin);

#ifdef __cplusplus
}
#endif
