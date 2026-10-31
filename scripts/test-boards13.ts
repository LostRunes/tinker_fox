// New ESP32-family variants: LOLIN S2 Mini, ESP32-C6 DevKitC / SuperMini, ESP32-H2, Arduino Nano ESP32
// (Arduino pin numbering through the HAL's pin remap).
import { check, circuit, finish, measure } from './testkit';
import { compileSketch } from './compiler.mjs';

const boot = async (type: string, code?: string, seconds = 0.3) => measure(circuit((add) => add('b', type), code ? { b: code } : {}), seconds);
const first = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n')[0].trim();

for (const [type, greeting] of [
  ['lolin-s2-mini', 'Hello from the ESP32-S2 Mini!'],
  ['esp32-c6-devkitc', 'Hello from the ESP32-C6!'],
  ['esp32-c6-supermini', 'Hello from the ESP32-C6 SuperMini!'],
  ['esp32-h2-devkitm', 'Hello from the ESP32-H2!'],
  ['arduino-nano-esp32', 'Hello from the Nano ESP32!'],
] as const) {
  const r = await boot(type);
  check(`${type} default sketch greets`, first(r), greeting);
}

{
  const r = await boot('lolin-s2-mini', 'void setup(){ Serial.begin(115200); Serial.println(ESP.getChipModel()); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); } void loop(){ delay(50); }', 0.2);
  check('S2 Mini reports its chip and lights GPIO15', `${first(r)} ${r('b', 'led15') > 0.0001 ? 1 : 0}`, 'ESP32-S2 1');
}

{
  const r = await boot('esp32-c6-devkitc', 'void setup(){ rgbLedWrite(RGB_BUILTIN, 0, 0, 50); } void loop(){ delay(50); }', 0.2);
  check('C6 DevKitC RGB LED blue (GRB)', ((r.view('b')?.colors as number[]) ?? [])[0] ?? -1, 0x000032);
}

{
  const res = await compileSketch('#include <WiFi.h>\nvoid setup(){ WiFi.begin("x", "y"); } void loop(){}', 'tinkerfox:wasm:esp32h2');
  check('ESP32-H2 refuses Wi-Fi at compile time', res.ok ? 'compiled' : /no Wi-Fi radio/.test(res.log) ? 'no wifi' : 'other error', 'no wifi');
}

// Nano ESP32: D13 → GPIO48 LED, LED_RED → GPIO46 (active low), A0 → GPIO1, D2 interrupt fed from D3.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('b', 'arduino-nano-esp32');
        add('psu', 'power-supply', { voltage: 1.2 });
        wire('psu:+', 'b:IO1');
        wire('psu:-', 'b:GND.1');
        wire('b:IO6', 'b:IO5');
      },
      {
        b: `volatile int edges = 0;
void count(){ edges++; }
void setup(){ Serial.begin(115200); pinMode(13, OUTPUT); digitalWrite(13, HIGH); pinMode(LED_RED, OUTPUT); digitalWrite(LED_RED, LOW);
  pinMode(D3, OUTPUT); attachInterrupt(digitalPinToInterrupt(D2), count, RISING);
  for (int i = 0; i < 5; i++) { digitalWrite(D3, HIGH); delay(1); digitalWrite(D3, LOW); delay(1); }
  Serial.print(analogReadMilliVolts(A0)); Serial.print(' '); Serial.println(edges); }
void loop(){ delay(50); }`,
      },
    ),
    0.2,
  );
  const [mv, edges] = first(r).split(' ').map(Number);
  check('Nano ESP32 digitalWrite(13) lights the GPIO48 LED', r('b', 'led48') > 0.0001 ? 1 : 0, 1);
  check('Nano ESP32 LED_RED (GPIO46) lit LOW', r('b', 'led46') > 0.0001 ? 1 : 0, 1);
  check('Nano ESP32 A0 reads GPIO1 (mV)', mv, 1200, 30);
  check('Nano ESP32 interrupt on D2 counts D3 pulses', edges, 5);
}

finish('board batch 13');
