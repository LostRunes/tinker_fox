// Implementations behind esp32-hal.h: RMT, hardware timers, FreeRTOS (single-threaded), GPIO
// registers, the ESP-IDF GPIO driver and sleep. Built for every board but only reachable on ESP32.
#include "Arduino.h"
#include "esp32-hal.h"
#include "esp_sleep.h"
#include "driver/gpio.h"
#include "soc/gpio_struct.h"
#include <stdlib.h>
#include <string.h>

#ifdef ESP32

// ── RMT ─────────────────────────────────────────────────────────────────────
static uint32_t rmtTickNs[64];

bool rmtInit(int pin, rmt_ch_dir_t dir, rmt_reserve_memsize_t, uint32_t frequency_Hz) {
  if (pin < 0 || pin >= 64 || !frequency_Hz) return false;
  rmtTickNs[pin] = 1000000000UL / frequency_Hz;
  if (dir == RMT_TX_MODE) pinMode(pin, OUTPUT);
  return true;
}
bool rmtDeinit(int pin) {
  if (pin >= 0 && pin < 64) rmtTickNs[pin] = 0;
  return true;
}
bool rmtWrite(int pin, rmt_data_t *data, size_t n, uint32_t) {
  if (pin < 0 || pin >= 64 || !rmtTickNs[pin]) return false;
  tf_rmt_write(pin, (const uint32_t *)data, (int)n, rmtTickNs[pin]);
  return true;
}
bool rmtWriteAsync(int pin, rmt_data_t *data, size_t n) { return rmtWrite(pin, data, n, 0); }
bool rmtWriteLooping(int pin, rmt_data_t *data, size_t n) { return rmtWrite(pin, data, n, 0); }
bool rmtTransmitCompleted(int) { return true; }
bool rmtSetCarrier(int, bool, bool, uint32_t, float) { return true; }
bool rmtSetEOT(int, uint8_t) { return true; }
uint32_t rmtSetTick(int pin, uint32_t tick_ns) {
  if (pin >= 0 && pin < 64) rmtTickNs[pin] = tick_ns;
  return tick_ns;
}

void rgbLedWrite(uint8_t pin, uint8_t red, uint8_t green, uint8_t blue) {
  if (pin >= SOC_GPIO_PIN_COUNT) pin -= SOC_GPIO_PIN_COUNT;  // RGB_BUILTIN
  rmt_data_t bits[24];
  const uint8_t grb[3] = {green, red, blue};
  for (int c = 0; c < 3; c++)
    for (int b = 0; b < 8; b++) {
      bool one = grb[c] & (0x80 >> b);
      // 100 ns ticks: 0.8/0.4 µs for a one, 0.4/0.8 µs for a zero.
      bits[c * 8 + b].level0 = 1;
      bits[c * 8 + b].duration0 = one ? 8 : 4;
      bits[c * 8 + b].level1 = 0;
      bits[c * 8 + b].duration1 = one ? 4 : 8;
    }
  rmtInit(pin, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_1, 10000000);
  rmtWrite(pin, bits, 24, RMT_WAIT_FOR_EVER);
}

// ── Hardware timers ─────────────────────────────────────────────────────────
struct hw_timer_s {
  int id;
  double hz;  // counter ticks per second
  double started_us;  // sketch time when the counter was last (re)based
  uint64_t base;  // counter value at started_us
  bool running;
  uint64_t alarm;
  bool reload;
  bool alarmEnabled;
  void (*fn)(void);
  void (*fnArg)(void *);
  void *arg;
};
static hw_timer_s timers[8];

static uint64_t counterNow(hw_timer_t *t) {
  if (!t->running) return t->base;
  return t->base + (uint64_t)((tf_micros() - t->started_us) * t->hz / 1e6);
}
static void syncAlarm(hw_timer_t *t) {
  bool on = t->running && t->alarmEnabled && t->alarm && (t->fn || t->fnArg);
  tf_timer_alarm(t->id, on ? t->alarm * 1e6 / t->hz : 0, t->reload);
}

extern "C" __attribute__((export_name("tf_dispatch_timer"))) void tf_dispatch_timer(int id) {
  if (id < 0 || id >= 8) return;
  hw_timer_s &t = timers[id];
  if (t.reload) {
    t.base = 0;
    t.started_us = tf_micros();
  }
  if (t.fn) t.fn();
  else if (t.fnArg) t.fnArg(t.arg);
}

hw_timer_t *timerBegin(uint32_t frequency) {
  for (int i = 0; i < 8; i++)
    if (!timers[i].hz) {
      timers[i] = hw_timer_s{i, (double)frequency, tf_micros(), 0, true, 0, true, false, nullptr, nullptr, nullptr};
      return &timers[i];
    }
  return nullptr;
}
hw_timer_t *timerBegin(uint8_t, uint16_t divider, bool) { return timerBegin(80000000UL / (divider ? divider : 1)); }
void timerEnd(hw_timer_t *t) {
  if (!t) return;
  tf_timer_alarm(t->id, 0, 0);
  *t = hw_timer_s{};
}
void timerStart(hw_timer_t *t) {
  if (!t || t->running) return;
  t->running = true;
  t->started_us = tf_micros();
  syncAlarm(t);
}
void timerStop(hw_timer_t *t) {
  if (!t || !t->running) return;
  t->base = counterNow(t);
  t->running = false;
  syncAlarm(t);
}
void timerRestart(hw_timer_t *t) { timerWrite(t, 0); }
void timerWrite(hw_timer_t *t, uint64_t val) {
  if (!t) return;
  t->base = val;
  t->started_us = tf_micros();
  syncAlarm(t);
}
uint64_t timerRead(hw_timer_t *t) { return t ? counterNow(t) : 0; }
uint64_t timerReadMicros(hw_timer_t *t) { return t ? (uint64_t)(counterNow(t) * 1e6 / t->hz) : 0; }
uint64_t timerReadMilis(hw_timer_t *t) { return t ? (uint64_t)(counterNow(t) * 1e3 / t->hz) : 0; }
double timerReadSeconds(hw_timer_t *t) { return t ? counterNow(t) / t->hz : 0; }
uint32_t timerGetFrequency(hw_timer_t *t) { return t ? (uint32_t)t->hz : 0; }
void timerAttachInterrupt(hw_timer_t *t, void (*fn)(void)) {
  if (!t) return;
  t->fn = fn;
  t->fnArg = nullptr;
  syncAlarm(t);
}
void timerAttachInterrupt(hw_timer_t *t, void (*fn)(void), bool) { timerAttachInterrupt(t, fn); }
void timerAttachInterruptArg(hw_timer_t *t, void (*fn)(void *), void *arg) {
  if (!t) return;
  t->fn = nullptr;
  t->fnArg = fn;
  t->arg = arg;
  syncAlarm(t);
}
void timerDetachInterrupt(hw_timer_t *t) {
  if (!t) return;
  t->fn = nullptr;
  t->fnArg = nullptr;
  syncAlarm(t);
}
void timerAlarm(hw_timer_t *t, uint64_t value, bool reload, uint64_t) {
  if (!t) return;
  t->alarm = value;
  t->reload = reload;
  t->alarmEnabled = true;
  syncAlarm(t);
}
void timerAlarmWrite(hw_timer_t *t, uint64_t value, bool reload) {
  if (!t) return;
  t->alarm = value;
  t->reload = reload;
  syncAlarm(t);
}
void timerAlarmEnable(hw_timer_t *t) {
  if (!t) return;
  t->alarmEnabled = true;
  syncAlarm(t);
}
void timerAlarmDisable(hw_timer_t *t) {
  if (!t) return;
  t->alarmEnabled = false;
  syncAlarm(t);
}
bool timerAlarmEnabled(hw_timer_t *t) { return t && t->alarmEnabled; }

// ── FreeRTOS ────────────────────────────────────────────────────────────────
void vTaskDelay(TickType_t ticks) { delay(ticks); }
TickType_t xTaskGetTickCount(void) { return (TickType_t)millis(); }
TickType_t xTaskGetTickCountFromISR(void) { return (TickType_t)millis(); }
BaseType_t xTaskDelayUntil(TickType_t *prev, TickType_t increment) {
  TickType_t wake = *prev + increment;
  TickType_t now = xTaskGetTickCount();
  if ((int32_t)(wake - now) > 0) delay(wake - now);
  *prev = wake;
  return pdTRUE;
}
void vTaskDelayUntil(TickType_t *prev, TickType_t increment) { xTaskDelayUntil(prev, increment); }

// ── FreeRTOS tasks ──────────────────────────────────────────────────────────
// Each task has its own stack; the simulator switches between them when one waits (every wait below polls with
// delay(1)) or after a 1 ms slice, so they take turns as under FreeRTOS. loop() is the task "loopTask" (id 0).
struct tskTaskControlBlock {
  int id;
  TaskFunction_t fn;
  void *param;
  char name[16];
  uint8_t *stack;
  uint32_t stackSize;
  uint32_t notify;
  UBaseType_t prio;
  bool suspended;
};
static tskTaskControlBlock loopTaskTcb = {0, nullptr, nullptr, "loopTask", nullptr, 0, 0, 1, false};
static const int MAX_TASKS = 32;
static tskTaskControlBlock *tasks[MAX_TASKS] = {&loopTaskTcb};

static tskTaskControlBlock *tcb(TaskHandle_t t) {
  if (t) return (tskTaskControlBlock *)t;
  int id = tf_task_current();
  return id >= 0 && id < MAX_TASKS && tasks[id] ? tasks[id] : &loopTaskTcb;
}

extern "C" __attribute__((export_name("tf_task_entry"))) void tf_task_entry(tskTaskControlBlock *t) {
  t->fn(t->param);
  // A task function must not return; FreeRTOS would abort, so it is deleted instead.
  vTaskDelete(nullptr);
}

static void taskUnsupported(const char *name) {
  char msg[200];
  int n = snprintf(msg, sizeof msg,
                   "xTaskCreate(\"%s\"): FreeRTOS tasks need WebAssembly JSPI (Chrome / Edge 137+); use loop() instead.",
                   name ? name : "?");
  tf_log(msg, n);
}
BaseType_t xTaskCreate(TaskFunction_t fn, const char *name, uint32_t depth, void *param, UBaseType_t prio, TaskHandle_t *handle) {
  if (handle) *handle = nullptr;
  int slot = 1;
  while (slot < MAX_TASKS && tasks[slot]) slot++;
  if (!fn || slot == MAX_TASKS) return pdFAIL;
  // ESP-IDF stack depths are bytes; WebAssembly frames are larger than Xtensa ones, so allow at least 16 KB.
  uint32_t size = depth < 16384 ? 16384 : depth;
  tskTaskControlBlock *t = new tskTaskControlBlock{};
  t->fn = fn;
  t->param = param;
  snprintf(t->name, sizeof t->name, "%s", name ? name : "");
  t->stack = (uint8_t *)malloc(size);
  t->stackSize = size;
  t->prio = prio;
  int id = t->stack ? tf_task_create(t, (int)((uintptr_t)(t->stack + size) & ~(uintptr_t)15), (int)prio) : -1;
  if (id < 0 || id >= MAX_TASKS) {
    if (t->stack) taskUnsupported(name);
    free(t->stack);
    delete t;
    return pdFAIL;
  }
  t->id = id;
  tasks[id] = t;
  if (handle) *handle = t;
  return pdPASS;
}
BaseType_t xTaskCreatePinnedToCore(TaskFunction_t fn, const char *name, uint32_t depth, void *param, UBaseType_t prio, TaskHandle_t *handle,
                                   BaseType_t) {
  return xTaskCreate(fn, name, depth, param, prio, handle);
}
void vTaskDelete(TaskHandle_t task) {
  tskTaskControlBlock *t = tcb(task);
  if (t->id == tf_task_current()) {
    // Its stack is still in use, so it stays allocated; the task never runs again.
    if (t != &loopTaskTcb) tasks[t->id] = nullptr;
    tf_task_delete(t->id);
    for (;;) delay(1000000);
  }
  tf_task_delete(t->id);
  if (t == &loopTaskTcb) return;
  tasks[t->id] = nullptr;
  free(t->stack);
  delete t;
}
void vTaskSuspend(TaskHandle_t task) {
  tskTaskControlBlock *t = tcb(task);
  t->suspended = true;
  tf_task_suspend(t->id, 1);
}
void vTaskResume(TaskHandle_t task) {
  tskTaskControlBlock *t = tcb(task);
  t->suspended = false;
  tf_task_suspend(t->id, 0);
}
BaseType_t xTaskResumeFromISR(TaskHandle_t task) {
  vTaskResume(task);
  return pdFALSE;
}
void vTaskYield(void) { tf_sleep_us(0); }
TaskHandle_t xTaskGetCurrentTaskHandle(void) { return tcb(nullptr); }
UBaseType_t uxTaskGetStackHighWaterMark(TaskHandle_t task) {
  tskTaskControlBlock *t = tcb(task);
  return t->stackSize ? t->stackSize / 2 : 4096;
}
UBaseType_t uxTaskPriorityGet(TaskHandle_t task) { return tcb(task)->prio; }
void vTaskPrioritySet(TaskHandle_t task, UBaseType_t prio) {
  tskTaskControlBlock *t = tcb(task);
  t->prio = prio;
  tf_task_priority(t->id, (int)prio);
}
const char *pcTaskGetName(TaskHandle_t task) { return tcb(task)->name; }
BaseType_t xTaskGetAffinity(TaskHandle_t) { return 1; }
eTaskState eTaskGetState(TaskHandle_t task) {
  tskTaskControlBlock *t = tcb(task);
  if (t->suspended) return eSuspended;
  return t->id == tf_task_current() ? eRunning : eReady;
}
void vTaskSuspendAll(void) { tf_critical_nesting++; }
BaseType_t xTaskResumeAll(void) {
  if (tf_critical_nesting > 0) tf_critical_nesting--;
  return pdFALSE;
}
extern "C" void vPortEnterCritical(void) { tf_critical_nesting++; }
extern "C" void vPortExitCritical(void) {
  if (tf_critical_nesting > 0) tf_critical_nesting--;
}

// Direct-to-task notifications, one value per task.
uint32_t ulTaskNotifyTake(BaseType_t clear, TickType_t wait) {
  tskTaskControlBlock *t = tcb(nullptr);
  uint32_t start = millis();
  while (!t->notify && (wait == portMAX_DELAY || millis() - start < wait)) delay(1);
  uint32_t v = t->notify;
  t->notify = clear ? 0 : (v ? v - 1 : 0);
  return v;
}
BaseType_t xTaskNotifyGive(TaskHandle_t task) {
  tcb(task)->notify++;
  return pdPASS;
}
void vTaskNotifyGiveFromISR(TaskHandle_t t, BaseType_t *) { xTaskNotifyGive(t); }
BaseType_t xTaskNotify(TaskHandle_t task, uint32_t value, eNotifyAction action) {
  tskTaskControlBlock *t = tcb(task);
  if (action == eSetBits) t->notify |= value;
  else if (action == eIncrement) t->notify++;
  else if (action != eNoAction) t->notify = value;
  return pdPASS;
}
BaseType_t xTaskNotifyWait(uint32_t clearOnEntry, uint32_t clearOnExit, uint32_t *value, TickType_t wait) {
  tskTaskControlBlock *t = tcb(nullptr);
  t->notify &= ~clearOnEntry;
  uint32_t start = millis();
  while (!t->notify && (wait == portMAX_DELAY || millis() - start < wait)) delay(1);
  if (value) *value = t->notify;
  bool got = t->notify != 0;
  t->notify &= ~clearOnExit;
  return got ? pdTRUE : pdFALSE;
}

struct tf_queue {
  uint8_t *buf;
  UBaseType_t length, size, head, count;
};

QueueHandle_t xQueueCreate(UBaseType_t length, UBaseType_t itemSize) {
  tf_queue *q = (tf_queue *)calloc(1, sizeof(tf_queue));
  q->buf = (uint8_t *)calloc(length ? length : 1, itemSize ? itemSize : 1);
  q->length = length;
  q->size = itemSize;
  return q;
}
void vQueueDelete(QueueHandle_t q) {
  if (!q) return;
  free(q->buf);
  free(q);
}
/** Waits (letting time and interrupts run) until `ready()` or the timeout passes. */
template <typename F>
static bool waitFor(F ready, TickType_t wait) {
  uint32_t start = millis();
  while (!ready()) {
    if (wait != portMAX_DELAY && millis() - start >= wait) return false;
    delay(1);
  }
  return true;
}
static BaseType_t queuePut(QueueHandle_t q, const void *item, TickType_t wait, bool front) {
  if (!q || !waitFor([&] { return q->count < q->length; }, wait)) return errQUEUE_FULL;
  UBaseType_t slot = front ? (q->head + q->length - 1) % q->length : (q->head + q->count) % q->length;
  if (front) q->head = slot;
  memcpy(q->buf + slot * q->size, item, q->size);
  q->count++;
  return pdPASS;
}
BaseType_t xQueueSend(QueueHandle_t q, const void *item, TickType_t wait) { return queuePut(q, item, wait, false); }
BaseType_t xQueueSendToFront(QueueHandle_t q, const void *item, TickType_t wait) { return queuePut(q, item, wait, true); }
BaseType_t xQueueOverwrite(QueueHandle_t q, const void *item) {
  if (!q) return pdFAIL;
  q->count = 0;
  return queuePut(q, item, 0, false);
}
static BaseType_t queueGet(QueueHandle_t q, void *buffer, TickType_t wait, bool remove) {
  if (!q || !waitFor([&] { return q->count > 0; }, wait)) return errQUEUE_EMPTY;
  memcpy(buffer, q->buf + q->head * q->size, q->size);
  if (remove) {
    q->head = (q->head + 1) % q->length;
    q->count--;
  }
  return pdPASS;
}
BaseType_t xQueueReceive(QueueHandle_t q, void *buffer, TickType_t wait) { return queueGet(q, buffer, wait, true); }
BaseType_t xQueuePeek(QueueHandle_t q, void *buffer, TickType_t wait) { return queueGet(q, buffer, wait, false); }
UBaseType_t uxQueueMessagesWaiting(QueueHandle_t q) { return q ? q->count : 0; }
UBaseType_t uxQueueSpacesAvailable(QueueHandle_t q) { return q ? q->length - q->count : 0; }
BaseType_t xQueueReset(QueueHandle_t q) {
  if (q) q->head = q->count = 0;
  return pdPASS;
}

struct tf_semaphore {
  UBaseType_t count, max;
  bool mutex;
  /** A mutex's holder and how many times it took it (recursive takes). */
  void *owner;
  UBaseType_t depth;
};
static SemaphoreHandle_t newSemaphore(UBaseType_t max, UBaseType_t initial, bool mutex) {
  tf_semaphore *s = (tf_semaphore *)calloc(1, sizeof(tf_semaphore));
  *s = tf_semaphore{initial, max, mutex, nullptr, 0};
  return s;
}
SemaphoreHandle_t xSemaphoreCreateMutex(void) { return newSemaphore(1, 1, true); }
SemaphoreHandle_t xSemaphoreCreateRecursiveMutex(void) { return newSemaphore(1, 1, true); }
SemaphoreHandle_t xSemaphoreCreateBinary(void) { return newSemaphore(1, 0, false); }
SemaphoreHandle_t xSemaphoreCreateCounting(UBaseType_t max, UBaseType_t initial) { return newSemaphore(max, initial, false); }
void vSemaphoreDelete(SemaphoreHandle_t s) { free(s); }
BaseType_t xSemaphoreTake(SemaphoreHandle_t s, TickType_t wait) {
  if (!s) return pdFALSE;
  void *me = xTaskGetCurrentTaskHandle();
  if (s->mutex && s->owner == me) {
    s->depth++;
    return pdTRUE;
  }
  if (!waitFor([&] { return s->count > 0; }, wait)) return pdFALSE;
  s->count--;
  if (s->mutex) {
    s->owner = me;
    s->depth = 1;
  }
  return pdTRUE;
}
BaseType_t xSemaphoreGive(SemaphoreHandle_t s) {
  if (!s) return pdFALSE;
  if (s->mutex) {
    if (s->owner != xTaskGetCurrentTaskHandle()) return pdFALSE;
    if (--s->depth == 0) {
      s->owner = nullptr;
      s->count = 1;
    }
    return pdTRUE;
  }
  if (s->count >= s->max) return pdFALSE;
  s->count++;
  return pdTRUE;
}
UBaseType_t uxSemaphoreGetCount(SemaphoreHandle_t s) { return s ? s->count : 0; }

// ── GPIO registers ──────────────────────────────────────────────────────────
gpio_dev_t GPIO;
static uint64_t outLatch = 0;
static uint64_t outEnable = 0;

namespace tf_gpio {
uint32_t read(Kind kind, int bank) {
  int base = bank * 32;
  switch (kind) {
    case IN: {
      uint32_t v = 0;
      for (int i = 0; i < 32 && base + i < 40; i++)
        if (tf_digital_read(base + i)) v |= 1UL << i;
      return v;
    }
    case OUT:
    case OUT_SET:
    case OUT_CLR: return (uint32_t)(outLatch >> base);
    default: return (uint32_t)(outEnable >> base);
  }
}
void write(Kind kind, int bank, uint32_t value) {
  int base = bank * 32;
  for (int i = 0; i < 32 && base + i < 40; i++) {
    uint64_t bit = 1ULL << (base + i);
    bool on = value & (1UL << i);
    switch (kind) {
      case OUT:
        if (((outLatch & bit) != 0) != on) {
          outLatch ^= bit;
          tf_gpio_write(base + i, on);
        }
        break;
      case OUT_SET:
        if (on && !(outLatch & bit)) {
          outLatch |= bit;
          tf_gpio_write(base + i, 1);
        }
        break;
      case OUT_CLR:
        if (on && (outLatch & bit)) {
          outLatch &= ~bit;
          tf_gpio_write(base + i, 0);
        }
        break;
      case EN:
        if (((outEnable & bit) != 0) != on) {
          outEnable ^= bit;
          tf_gpio_direction(base + i, on);
        }
        break;
      case EN_SET:
        if (on && !(outEnable & bit)) {
          outEnable |= bit;
          tf_gpio_direction(base + i, 1);
        }
        break;
      case EN_CLR:
        if (on && (outEnable & bit)) {
          outEnable &= ~bit;
          tf_gpio_direction(base + i, 0);
        }
        break;
      default: break;
    }
  }
}
}  // namespace tf_gpio

// ── ESP-IDF GPIO driver ─────────────────────────────────────────────────────
esp_err_t gpio_set_direction(gpio_num_t pin, gpio_mode_t mode) {
  if (pin < 0 || pin >= GPIO_NUM_MAX) return ESP_ERR_INVALID_ARG;
  bool out = mode & 2;
  pinMode(pin, out ? ((mode & 4) ? OUTPUT_OPENDRAIN : OUTPUT) : INPUT);
  return ESP_OK;
}
esp_err_t gpio_config(const gpio_config_t *c) {
  for (int pin = 0; pin < GPIO_NUM_MAX; pin++) {
    if (!(c->pin_bit_mask & (1ULL << pin))) continue;
    gpio_set_direction((gpio_num_t)pin, c->mode);
    if (!(c->mode & 2) && c->pull_up_en) pinMode(pin, INPUT_PULLUP);
    if (!(c->mode & 2) && c->pull_down_en) pinMode(pin, INPUT_PULLDOWN);
  }
  return ESP_OK;
}
esp_err_t gpio_reset_pin(gpio_num_t pin) {
  pinMode(pin, INPUT);
  return ESP_OK;
}
esp_err_t gpio_set_level(gpio_num_t pin, uint32_t level) {
  tf_gpio_write(pin, level != 0);
  return ESP_OK;
}
int gpio_get_level(gpio_num_t pin) { return tf_digital_read(pin); }
esp_err_t gpio_set_pull_mode(gpio_num_t pin, gpio_pull_mode_t pull) {
  pinMode(pin, pull == GPIO_PULLUP_ONLY ? INPUT_PULLUP : pull == GPIO_PULLDOWN_ONLY ? INPUT_PULLDOWN : INPUT);
  return ESP_OK;
}
esp_err_t gpio_pullup_en(gpio_num_t pin) { return gpio_set_pull_mode(pin, GPIO_PULLUP_ONLY); }
esp_err_t gpio_pullup_dis(gpio_num_t pin) { return gpio_set_pull_mode(pin, GPIO_FLOATING); }
esp_err_t gpio_pulldown_en(gpio_num_t pin) { return gpio_set_pull_mode(pin, GPIO_PULLDOWN_ONLY); }
esp_err_t gpio_pulldown_dis(gpio_num_t pin) { return gpio_set_pull_mode(pin, GPIO_FLOATING); }

// ── Sleep and misc ──────────────────────────────────────────────────────────
static uint64_t wakeAfterUs = 0;
static int ext0Pin = -1, ext0Level = 0, ext1Mode = 0;
static uint64_t ext1Mask = 0;
// A light-sleep wake-up overrides the cause the chip booted with (deep-sleep wake-ups come from tf_boot).
static int lightWake = -1;
esp_err_t esp_sleep_enable_timer_wakeup(uint64_t us) {
  wakeAfterUs = us;
  return ESP_OK;
}
esp_err_t esp_sleep_enable_ext0_wakeup(int pin, int level) {
  ext0Pin = pin;
  ext0Level = level;
  return ESP_OK;
}
esp_err_t esp_sleep_enable_ext1_wakeup(uint64_t mask, esp_sleep_ext1_wakeup_mode_t mode) {
  ext1Mask = mask;
  ext1Mode = mode;
  return ESP_OK;
}
esp_err_t esp_sleep_enable_touchpad_wakeup(void) { return ESP_OK; }
esp_sleep_wakeup_cause_t esp_sleep_get_wakeup_cause(void) {
  return (esp_sleep_wakeup_cause_t)(lightWake >= 0 ? lightWake : tf_boot_info & 0xff);
}
esp_err_t esp_light_sleep_start(void) {
  tf_sleep_us(wakeAfterUs ? (double)wakeAfterUs : 1e6);
  lightWake = ESP_SLEEP_WAKEUP_TIMER;
  return ESP_OK;
}
void esp_deep_sleep(uint64_t us) {
  wakeAfterUs = us;
  esp_deep_sleep_start();
}
void esp_deep_sleep_start(void) {
  const char msg[] = "Entering deep sleep";
  tf_log(msg, sizeof msg - 1);
  tf_deep_sleep((double)wakeAfterUs, ext0Pin, ext0Level, (uint32_t)ext1Mask, (uint32_t)(ext1Mask >> 32), ext1Mode);
}
void esp_fill_random(void *buf, size_t len) {
  uint8_t *p = (uint8_t *)buf;
  for (size_t i = 0; i < len; i++) p[i] = (uint8_t)esp_random();
}
const char *esp_err_to_name(esp_err_t code) { return code == ESP_OK ? "ESP_OK" : "ESP_FAIL"; }

#endif  // ESP32
