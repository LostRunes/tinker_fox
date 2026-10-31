// Batch 16: sensor shield, T-Cobbler, UART LoRa (E32), LoRaWAN AT modems, TB-02 mesh, ESP-Prog, programmers.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const run = (build: Build, code: string, seconds: number) => measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const solve = (build: Build, seconds = 0.02) => measure(circuit(build), seconds);
const lines = (r: Result) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

{
  const r = await run((add, wire) => {
    add('sh', 'sensor-shield-v5');
    add('led', 'led');
    add('res', 'resistor', { resistance: 220 });
    add('dmm', 'multimeter');
    wire('sh:D13', 'uno:13');
    wire('sh:5V', 'uno:5V');
    wire('sh:GND', 'uno:GND.1');
    wire('sh:S.D13', 'res:1');
    wire('res:2', 'led:A');
    wire('led:C', 'sh:G.D13');
    wire('dmm:V', 'sh:V.A0');
    wire('dmm:COM', 'sh:G.A0');
  }, 'void setup(){ pinMode(13, OUTPUT); digitalWrite(13, HIGH); } void loop(){}', 0.05);
  check('Sensor shield: D13 reaches its S pin (LED on G/S)', r('led', 'current') > 0.005 ? 'lit' : 'off', 'lit');
  check('Sensor shield: V row carries the board 5 V (V)', r('dmm', 'v'), 5, 0.05);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('pi', 'rpi-4b');
        add('cob', 'pi-t-cobbler');
        add('led', 'led');
        add('res', 'resistor', { resistance: 220 });
        wire('cob:H11', 'pi:GPIO17');
        wire('cob:H6', 'pi:GND.1');
        wire('cob:B11', 'res:1');
        wire('res:2', 'led:A');
        wire('led:C', 'cob:B6');
      },
      { pi: 'from gpiozero import LED\nfrom time import sleep\nled = LED(17)\nled.on()\nwhile True:\n    sleep(0.1)\n' },
    ),
    3,
  );
  check('T-Cobbler: Pi header pin 11 (GPIO17) appears on the breakout', r('led', 'current') > 0.003 ? 'lit' : 'off', 'lit');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        for (const id of ['a', 'b']) {
          add(id, 'arduino-uno');
          add(`l${id}`, 'ebyte-e32-433t30s');
          wire(`l${id}:VCC`, `${id}:5V`);
          wire(`l${id}:GND`, `${id}:GND.1`);
          wire(`l${id}:M0`, `${id}:GND.2`);
          wire(`l${id}:M1`, `${id}:GND.2`);
        }
        wire('a:GND.3', 'b:GND.3');
        wire('a:11', 'la:RXD');
        wire('lb:TXD', 'b:10');
      },
      {
        a: '#include <SoftwareSerial.h>\nSoftwareSerial s(10, 11);\nvoid setup(){ s.begin(9600); }\nvoid loop(){ s.println("LoRa hi"); delay(200); }',
        b: '#include <SoftwareSerial.h>\nSoftwareSerial s(10, 11);\nvoid setup(){ Serial.begin(115200); s.begin(9600); }\nvoid loop(){ if (s.available()) { String l = s.readStringUntil(\'\\n\'); l.trim(); if (l.length()) Serial.println("got:" + l); } }',
      },
    ),
    0.8,
  );
  check('Ebyte E32 pair carries a line over LoRa', lines(r).pop(), 'got:LoRa hi');
}

for (const [type, script, want] of [
  ['seeed-lora-e5', ['AT+MODE=LWOTAA', 'AT+JOIN', 'AT+MSG="hi"'], '+MSG: Done'],
  ['ai-thinker-ra08', ['AT+CJOINMODE=0', 'AT+CJOIN=1,0,10,8', 'AT+DTRX=1,2,2,6869'], 'OK+SENT:01'],
] as const) {
  const r = await run((add, wire) => {
    add('m', type);
    wire('m:VCC', 'uno:5V');
    wire('m:GND', 'uno:GND.1');
    wire('uno:11', 'm:RX');
    wire('m:TX', 'uno:10');
  }, `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void pump(unsigned long ms){ unsigned long t = millis(); while (millis() - t < ms) while (s.available()) Serial.write(s.read()); }
void setup(){ Serial.begin(115200); s.begin(9600);
  s.println("${script[0]}"); pump(300); s.println("${script[1].replace(/"/g, '\\"')}"); pump(2600); s.println("${script[2].replace(/"/g, '\\"')}"); pump(2000); }
void loop(){}`, 5.5);
  const out = lines(r);
  check(`${type}: join, then an uplink completes`, out.includes(want) ? want : out.slice(-3).join(' | '), want);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        for (const id of ['a', 'b']) {
          add(id, 'arduino-uno');
          add(`m${id}`, 'ai-thinker-tb02');
          wire(`m${id}:VCC`, `${id}:3.3V`);
          wire(`m${id}:GND`, `${id}:GND.1`);
        }
        wire('a:GND.2', 'b:GND.2');
        wire('a:1', 'ma:RX');
        wire('mb:TX', 'b:0');
      },
      {
        a: 'void setup(){ Serial.begin(115200); } void loop(){ Serial.println("mesh"); delay(100); }',
        b: 'void setup(){ Serial.begin(115200); } void loop(){ if (Serial.available()) { String l = Serial.readStringUntil(\'\\n\'); l.trim(); if (l.length()) { Serial.print("B:"); Serial.println(l); } } }',
      },
    ),
    0.5,
  );
  check('TB-02 BLE mesh relays between two nodes', lines(r).filter((l) => l.startsWith('B:')).pop(), 'B:mesh');
}

{
  const r = await run((add, wire) => {
    add('p', 'esp-prog');
    wire('p:RXD', 'uno:1');
    wire('p:GND', 'uno:GND.1');
  }, 'void setup(){ Serial.begin(115200); Serial.println("to esp-prog"); } void loop(){}', 0.1);
  check('ESP-Prog UART terminal receives the board\'s Serial', ((r.view('p')?.text as string) ?? '').trim(), 'to esp-prog');
}

{
  const r = await solve((add, wire) => {
    add('u', 'usbasp');
    add('s', 'st-link-v2');
    add('d1', 'multimeter');
    add('d2', 'multimeter');
    wire('d1:V', 'u:VCC');
    wire('d1:COM', 'u:GND');
    wire('d2:V', 's:3V3');
    wire('d2:COM', 's:GND');
  });
  check('USBasp target power (V)', r('d1', 'v'), 5, 0.05);
  check('ST-LINK V2 3.3 V target supply (V)', r('d2', 'v'), 3.3, 0.05);
}

finish('batch 16');
