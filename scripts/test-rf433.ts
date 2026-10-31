// 433 MHz parts: rc-switch over an FS1000A → XY-MK-5V link, key fob → rc-switch and → 2272 board,
// and an HT12E → HT12D pair.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const radio: Build = (add, wire) => {
  add('tx', 'fs1000a');
  add('rx', 'xy-mk-5v');
  wire('tx:VCC', 'uno:5V');
  wire('tx:GND', 'uno:GND.1');
  wire('rx:VCC', 'uno:5V');
  wire('rx:GND', 'uno:GND.1');
  wire('tx:DATA', 'uno:10');
  wire('rx:DATA', 'uno:2');
};
const RX = `#include <RCSwitch.h>
RCSwitch sw;`;

{
  // rc-switch disables its own receiver while sending, so the link needs two boards.
  const r = await measure(
    circuit(
      (add, wire) => {
        add('a', 'arduino-uno');
        add('b', 'arduino-uno');
        add('tx', 'fs1000a');
        add('rx', 'xy-mk-5v');
        wire('tx:VCC', 'a:5V');
        wire('tx:GND', 'a:GND.1');
        wire('tx:DATA', 'a:10');
        wire('rx:VCC', 'b:5V');
        wire('rx:GND', 'b:GND.1');
        wire('rx:DATA', 'b:2');
      },
      {
        a: `${RX}
void setup(){ sw.enableTransmit(10); }
void loop(){ sw.send(5393, 24); delay(100); }`,
        b: `${RX}
void setup(){ Serial.begin(115200); sw.enableReceive(0); }
void loop(){ if (sw.available()) { Serial.print(sw.getReceivedValue()); Serial.print(' '); Serial.print(sw.getReceivedBitlength()); Serial.print(' '); Serial.println(sw.getReceivedProtocol()); sw.resetAvailable(); } }`,
      },
    ),
    0.8,
  );
  check('rc-switch over FS1000A → XY-MK-5V between two boards (value bits protocol)', lastLine(r), '5393 24 1');
}

{
  const r = await run((add, wire) => {
    radio(add, wire);
    add('fob', 'rf-keyfob', { button: '1' });
  }, `${RX}
void setup(){ Serial.begin(115200); sw.enableReceive(0); }
void loop(){ if (sw.available()) { Serial.println(sw.getReceivedValue(), HEX); sw.resetAvailable(); } }`, 0.6);
  check('Key fob button B received by rc-switch', lastLine(r), 'A5A5A2');
}

{
  const r = await run((add, wire) => {
    add('fob', 'rf-keyfob', { button: '2' });
    add('rb', 'rf-receiver-2272', { mode: 'momentary' });
    wire('rb:VCC', 'uno:5V');
    wire('rb:GND', 'uno:GND.1');
    ['D0', 'D1', 'D2', 'D3', 'VT'].forEach((p, i) => wire(`rb:${p}`, `uno:${4 + i}`));
  }, `void setup(){ Serial.begin(115200); }
void loop(){ for (int p = 4; p <= 8; p++) Serial.print(digitalRead(p)); Serial.println(); delay(30); }`, 0.5);
  check('2272 board: button C → D2 high, VT high', lastLine(r), '00101');
}

{
  const r = await run((add, wire) => {
    add('e', 'ht12e');
    add('d', 'ht12d');
    for (const id of ['e', 'd']) {
      wire(`${id}:VDD`, 'uno:5V');
      wire(`${id}:VSS`, 'uno:GND.1');
    }
    wire('e:TE', 'uno:GND.1');
    wire('e:AD9', 'uno:GND.1');
    wire('e:A3', 'uno:GND.1');
    wire('d:A3', 'uno:GND.1');
    wire('e:DOUT', 'd:DIN');
    ['D8', 'D9', 'D10', 'D11', 'VT'].forEach((p, i) => wire(`d:${p}`, `uno:${4 + i}`));
  }, `void setup(){ Serial.begin(115200); }
void loop(){ for (int p = 4; p <= 8; p++) Serial.print(digitalRead(p)); Serial.println(); delay(30); }`, 0.5);
  check('HT12E → HT12D: data 1011 latched, VT high', lastLine(r), '10111');
}

finish('rf433');
