// ESP32 deep sleep and restarts: the chip boots again into setup(), RTC_DATA_ATTR variables survive, and
// esp_sleep_get_wakeup_cause() / esp_reset_reason() say why (timer, ext0 pin, software reset).
import { check, circuit, finish, measure } from './testkit';

const r = await measure(
  circuit(
    (add, wire) => {
      add('esp', 'esp32-devkit');
      // GPIO33 goes low for a quarter second every half second: the ext0 wake-up source.
      add('fg', 'function-generator', { wave: 'square', frequency: 2, amplitude: 3.3, offset: 1.65 });
      wire('fg:OUT', 'esp:D33');
      wire('fg:COM', 'esp:GND.1');
    },
    {
      esp: `RTC_DATA_ATTR int bootCount = 0;
int plain = 0;
void setup() {
  Serial.begin(115200);
  bootCount++;
  plain++;
  Serial.printf("boot %d plain %d cause %d reason %d\\n", bootCount, plain, (int)esp_sleep_get_wakeup_cause(), (int)esp_reset_reason());
  delay(20);
  if (bootCount <= 2) {
    esp_sleep_enable_timer_wakeup(200000);
    esp_deep_sleep_start();
  } else if (bootCount == 3) {
    esp_sleep_enable_ext0_wakeup(GPIO_NUM_33, 0);
    esp_deep_sleep_start();
  } else if (bootCount == 4) {
    ESP.restart();
  }
}
void loop() { delay(100); }`,
    },
  ),
  1.8,
);
const boots = r
  .serial()
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l.startsWith('boot'));
check('Deep sleep: first boot is a power-on', boots[0] ?? '', 'boot 1 plain 1 cause 0 reason 1');
check('Deep sleep: timer wake-up boots again with RTC memory kept (cause TIMER, reason DEEPSLEEP)', boots[1] ?? '', 'boot 2 plain 1 cause 4 reason 8');
check('Deep sleep: a second timer wake-up', boots[2] ?? '', 'boot 3 plain 1 cause 4 reason 8');
check('Deep sleep: ext0 pin wake-up (cause EXT0)', boots[3] ?? '', 'boot 4 plain 1 cause 2 reason 8');
check('ESP.restart() boots again with RTC memory kept (reason SW)', boots[4] ?? '', 'boot 5 plain 1 cause 0 reason 3');
check('Deep sleep: no extra boots', boots.length, 5);

finish('esp32 sleep');
