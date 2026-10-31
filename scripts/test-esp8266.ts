// ESP8266 boards (NodeMCU, D1 mini, ESP-01S): default sketches, active-low LEDs, A0 behind the
// board divider, and the ESP8266 library names over the simulated Wi-Fi.
import { check, circuit, finish, measure } from './testkit';

for (const [type, greeting, led] of [
  ['nodemcu-esp8266', 'Hello from the ESP8266!', 'led2'],
  ['wemos-d1-mini', 'Hello from the D1 mini!', 'led2'],
  ['esp-01', 'Hello from the ESP-01S!', 'led2'],
] as const) {
  const r = await measure(
    circuit((add, wire) => {
      add('b', type);
      if (type === 'esp-01') {
        // The bare module needs an external 3.3 V supply.
        add('psu', 'power-supply', { voltage: 3.3 });
        wire('psu:+', 'b:VCC');
        wire('psu:-', 'b:GND');
      }
    }),
    0.3,
  );
  check(`${type} greets`, r.serial().split('\n')[0].trim(), greeting);
  check(`${type} active-low LED lit`, r('b', led) > 0.0001 ? 1 : 0, 1);
}

// NodeMCU A0: 1.65 V (a 10k/10k divider off 3V3) through the board's 220k/100k divider → about 516 counts.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('b', 'nodemcu-esp8266');
        add('r1', 'resistor', { resistance: 10000 });
        add('r2', 'resistor', { resistance: 10000 });
        wire('b:3V3.1', 'r1:1');
        wire('r1:2', 'b:A0');
        wire('b:A0', 'r2:1');
        wire('r2:2', 'b:GND.1');
      },
      { b: 'void setup(){ Serial.begin(115200); } void loop(){ Serial.println(analogRead(A0)); delay(10); }' },
    ),
    0.1,
  );
  // The board divider loads the source a little: 1.65 V → ~1.61 V at A0 → 0.503 V at the ADC.
  check('NodeMCU analogRead(A0) of ~1.6 V (10-bit, 3.2 V full scale)', parseInt(r.serial().trim().split('\n').pop() ?? '', 10), 515, 12);
}

// ESP8266WiFi + ESP8266WebServer names compile and run (no traffic needed here).
{
  const r = await measure(
    circuit((add) => add('b', 'wemos-d1-mini'), {
      b: `#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ESP8266HTTPClient.h>
#include <ESP8266mDNS.h>
ESP8266WebServer server(80);
void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.begin("TinkerFox-WiFi", "secret");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  MDNS.begin("fox");
  Serial.println(WiFi.localIP());
}
void loop() { delay(100); }`,
    }),
    1.5,
  );
  check('D1 mini ESP8266WiFi connects', r.serial().trim().split('\n').pop()?.trim() ?? '', '192.168.1.50');
}

finish('esp8266');
