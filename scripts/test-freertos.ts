// ESP32 FreeRTOS tasks (cooperative, on WebAssembly JSPI): tasks blinking at their own rates next to loop(),
// a queue between a producer and a consumer, a mutex held across a wait, notifications, priorities, and
// self-deleting tasks.
import { check, circuit, finish, measure } from './testkit';

const run = (code: string, seconds: number, build?: Parameters<typeof circuit>[0]) =>
  measure(circuit((add, wire) => { add('esp', 'esp32-devkit'); build?.(add, wire); }, { esp: code }), seconds, 0.4);
const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').map((l) => l.trim());

// Two blink tasks and loop() share the CPU; each LED toggles at its own period.
{
  const r = await run(
    `volatile int ticksA = 0, ticksB = 0, loops = 0;
void blinkA(void *) { pinMode(18, OUTPUT); for (;;) { digitalWrite(18, !digitalRead(18)); ticksA++; vTaskDelay(pdMS_TO_TICKS(100)); } }
void blinkB(void *) { pinMode(19, OUTPUT); for (;;) { digitalWrite(19, !digitalRead(19)); ticksB++; delay(250); } }
void setup() {
  Serial.begin(115200);
  xTaskCreatePinnedToCore(blinkA, "blinkA", 2048, NULL, 1, NULL, 0);
  xTaskCreate(blinkB, "blinkB", 2048, NULL, 1, NULL);
}
void loop() {
  loops++;
  delay(50);
  if (millis() >= 1000 && millis() < 1050) Serial.printf("A=%d B=%d loops=%d\\n", ticksA, ticksB, loops);
}`,
    1.2,
    (add, wire) => {
      for (const [pin, n] of [['18', 1], ['19', 2]] as const) {
        add(`r${n}`, 'resistor', { resistance: 330 });
        add(`led${n}`, 'led');
        wire(`esp:D${pin}`, `r${n}:1`);
        wire(`r${n}:2`, `led${n}:A`);
        wire(`led${n}:C`, 'esp:GND.1');
      }
    },
  );
  const [a, b, loops] = (lines(r).find((l) => l.startsWith('A=')) ?? '').match(/\d+/g)?.map(Number) ?? [];
  check('FreeRTOS: 100 ms task ran ≈ 10 times in 1 s', a, 10, 1);
  check('FreeRTOS: 250 ms task ran ≈ 4 times in 1 s', b, 4, 1);
  check('FreeRTOS: loop() kept running beside the tasks (50 ms)', loops, 20, 1);
  check('FreeRTOS: both task LEDs blink (lit about half the time)', Math.min(r('led1', 'current'), r('led2', 'current')) > 0.002 ? 'both' : 'no', 'both');
}

// Queue, mutex, notification, priority and task deletion.
{
  const r = await run(
    `QueueHandle_t q;
SemaphoreHandle_t lock;
TaskHandle_t waiter;
volatile int shared = 0;
void producer(void *) {
  for (int i = 1; i <= 5; i++) { xQueueSend(q, &i, portMAX_DELAY); vTaskDelay(10); }
  vTaskDelete(NULL);
}
void consumer(void *) {
  int v, sum = 0;
  for (int n = 0; n < 5; n++) { xQueueReceive(q, &v, portMAX_DELAY); sum += v; }
  Serial.printf("sum %d\\n", sum);
  vTaskDelete(NULL);
}
void incrementer(void *arg) {
  for (int i = 0; i < 3; i++) {
    xSemaphoreTake(lock, portMAX_DELAY);
    int v = shared;
    delay(5);          // another task runs here, but can't get the mutex
    shared = v + 1;
    xSemaphoreGive(lock);
    delay(1);
  }
  vTaskDelete(NULL);
}
void notified(void *) {
  uint32_t n = ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
  Serial.printf("notified %u by %s\\n", n, pcTaskGetName(NULL));
  vTaskDelete(NULL);
}
volatile int order[4], at = 0;
void low(void *) { order[at++] = 1; vTaskDelete(NULL); }
void high(void *) { order[at++] = 5; vTaskDelete(NULL); }
void setup() {
  Serial.begin(115200);
  q = xQueueCreate(2, sizeof(int));
  lock = xSemaphoreCreateMutex();
  xTaskCreate(consumer, "consumer", 4096, NULL, 2, NULL);
  xTaskCreate(producer, "producer", 4096, NULL, 1, NULL);
  xTaskCreate(incrementer, "inc1", 4096, NULL, 1, NULL);
  xTaskCreate(incrementer, "inc2", 4096, NULL, 1, NULL);
  xTaskCreate(notified, "waiter", 4096, NULL, 1, &waiter);
  xTaskCreate(low, "low", 4096, NULL, 1, NULL);
  xTaskCreate(high, "high", 4096, NULL, 5, NULL);
  delay(200);
  xTaskNotifyGive(waiter);
  delay(50);
  Serial.printf("shared %d\\n", shared);
  Serial.printf("order %d %d\\n", order[0], order[1]);
  Serial.printf("loop task %s\\n", pcTaskGetName(NULL));
}
void loop() { delay(100); }`,
    0.5,
  );
  const out = lines(r);
  check('FreeRTOS: queue carries 1..5 from producer to consumer', out.find((l) => l.startsWith('sum')) ?? out.join('|'), 'sum 15');
  check('FreeRTOS: notification wakes the waiting task', out.find((l) => l.startsWith('notified')) ?? out.join('|'), 'notified 1 by waiter');
  check('FreeRTOS: mutex keeps read-modify-write whole across a wait', out.find((l) => l.startsWith('shared')) ?? out.join('|'), 'shared 6');
  check('FreeRTOS: the higher-priority task runs first', out.find((l) => l.startsWith('order')) ?? out.join('|'), 'order 5 1');
  check('FreeRTOS: loop() is loopTask', out.find((l) => l.startsWith('loop task')) ?? out.join('|'), 'loop task loopTask');
}

finish('freertos');
