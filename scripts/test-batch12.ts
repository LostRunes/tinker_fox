// Batch 12: TOFSense, YDLIDAR X2, PMW3901, AS726X, VS1053, USB↔RS485, RepRap controller, 40 kHz
// transducers, NCV pen, insulation tester, LCR meter, LCR-T4, SCR dimmer and the BLDC hub drive.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const board = (type: string, id: string) => (build: Build, code: string, seconds: number, window?: number) =>
  measure(circuit((add, wire) => { add(id, type); build(add, wire); }, { [id]: code }), seconds, window);
const run = board('arduino-uno', 'uno');
const mega = board('arduino-mega', 'mega');
const solve = (build: Build, seconds = 0.02, window?: number) => measure(circuit(build), seconds, window);
const lastLine = (r: Result) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Result) => lastLine(r).split(/\s+/).map(Number);
const power = (wire: Connect, id: string, b: string, vcc = 'VCC', gnd = 'GND') => {
  wire(`${id}:${vcc}`, `${b}:5V`);
  wire(`${id}:${gnd}`, `${b}:GND.1`);
};

{
  const r = await mega((add, wire) => {
    add('t', 'tofsense', { distance: 2345 });
    power(wire, 't', 'mega');
    wire('t:TX', 'mega:19');
  }, `void setup(){ Serial.begin(115200); Serial1.begin(921600); }
void loop(){ if (Serial1.available() && Serial1.read() == 0x57) { byte f[16]; f[0] = 0x57; for (int i = 1; i < 16; i++) { while (!Serial1.available()); f[i] = Serial1.read(); }
  byte sum = 0; for (int i = 0; i < 15; i++) sum += f[i];
  long mm = f[8] | ((long)f[9] << 8) | ((long)f[10] << 16);
  Serial.print(sum == f[15]); Serial.print(' '); Serial.print(mm); Serial.print(' '); Serial.println(f[11]); } }`, 0.4);
  check('TOFSense frame: checksum ok, distance (mm), status', lastLine(r), '1 2345 0');
}

{
  const r = await mega((add, wire) => {
    add('l', 'ydlidar-x2', { wall: 2000, objAngle: 90, objWidth: 10, objDistance: 500 });
    power(wire, 'l', 'mega');
    wire('l:TX', 'mega:19');
  }, `long at90 = -1, at270 = -1, packets = 0, bad = 0;
void setup(){ Serial.begin(115200); Serial1.begin(115200); }
int rd(){ while (!Serial1.available()); return Serial1.read(); }
void loop(){
  if (rd() != 0xAA || rd() != 0x55) return;
  int ct = rd(), lsn = rd(); unsigned fsa = rd(); fsa |= rd() << 8; unsigned lsa = rd(); lsa |= rd() << 8; unsigned cs = rd(); cs |= rd() << 8;
  unsigned x = 0x55AA ^ fsa ^ lsa ^ (ct | (lsn << 8));
  float a0 = (fsa >> 1) / 64.0, a1 = (lsa >> 1) / 64.0; if (a1 < a0) a1 += 360;
  for (int i = 0; i < lsn; i++) { unsigned s = rd(); s |= rd() << 8; x ^= s;
    float a = lsn > 1 ? a0 + (a1 - a0) * i / (lsn - 1) : a0; if (a >= 360) a -= 360;
    if (fabs(a - 90) < 0.5) at90 = s / 4; if (fabs(a - 270) < 0.5) at270 = s / 4; }
  if (x != cs) bad++;
  if (++packets % 20 == 0) { Serial.print(bad); Serial.print(' '); Serial.print(at90); Serial.print(' '); Serial.println(at270); } }`, 1.5);
  check('YDLIDAR X2: checksums ok, obstacle at 90° and wall at 270° (mm)', lastLine(r), '0 500 2000');
}

{
  const r = await run((add, wire) => {
    add('f', 'pmw3901', { vx: 200, vy: -100 });
    power(wire, 'f', 'uno');
    wire('f:SCK', 'uno:13');
    wire('f:MOSI', 'uno:11');
    wire('f:MISO', 'uno:12');
    wire('f:CS', 'uno:10');
  }, `#include <Bitcraze_PMW3901.h>
Bitcraze_PMW3901 flow(10);
int16_t dx, dy; bool ok;
void setup(){ Serial.begin(115200); ok = flow.begin(); flow.readMotionCount(&dx, &dy); }
void loop(){ delay(100); flow.readMotionCount(&dx, &dy); Serial.print(ok); Serial.print(' '); Serial.print(dx); Serial.print(' '); Serial.println(dy); }`, 0.6);
  const [ok, dx, dy] = nums(r);
  check('PMW3901 begin() finds product id 0x49', ok, 1);
  check('PMW3901 motion over 100 ms (counts)', `${dx} ${dy}`, '20 -10');
}

{
  const r = await run((add, wire) => {
    add('s', 'as726x', { ch0: 12.5, ch5: 40, temperature: 31 });
    wire('s:3V3', 'uno:3.3V');
    wire('s:GND', 'uno:GND.1');
    wire('s:SDA', 'uno:A4');
    wire('s:SCL', 'uno:A5');
  }, `#include <AS726X.h>
AS726X sensor;
void setup(){ Serial.begin(115200); bool ok = sensor.begin(); sensor.takeMeasurements();
  Serial.print(ok); Serial.print(' '); Serial.print(sensor.getCalibratedViolet(), 1); Serial.print(' '); Serial.print(sensor.getCalibratedRed(), 1); Serial.print(' '); Serial.println(sensor.getTemperature()); }
void loop(){}`, 1.2);
  check('AS7262: begin, calibrated violet / red (µW/cm²), temperature', lastLine(r), '1 12.5 40.0 31');
}

{
  const r = await run((add, wire) => {
    add('v', 'vs1053');
    add('scope', 'oscilloscope', { timeDiv: '0.0005', trigLevel: 1.23 });
    wire('v:5V', 'uno:5V');
    wire('v:GND', 'uno:GND.1');
    for (const [p, q] of [['SCLK', '13'], ['SI', '11'], ['SO', '12'], ['XCS', '10'], ['XDCS', '8'], ['XRESET', '9'], ['DREQ', '3']]) wire(`v:${p}`, `uno:${q}`);
    wire('scope:CH1', 'v:LOUT');
    wire('scope:GND', 'uno:GND.2');
  }, `#include <Adafruit_VS1053.h>
#include <SPI.h>
Adafruit_VS1053 player(9, 10, 8, 3);
void setup(){ Serial.begin(115200); Serial.println(player.begin() ? "found" : "missing"); player.sineTest(0x44, 600); }
void loop(){}`, 1.0, 0.1);
  check('VS1053 begin() reads SS_VER 4', r.serial().split('\n')[0].trim(), 'found');
  check('VS1053 sine test 0x44 → 32 kHz × 4 / 128 (Hz)', r('v', 'sine'), 1000, 0.5);
  check('VS1053 LOUT carries the test tone (Hz)', r('scope', 'ch1Freq'), 1000, 40);
}

{
  const r = await run((add, wire) => {
    add('pc', 'usb-rs485', { baud: '9600' });
    add('x', 'max485');
    power(wire, 'x', 'uno');
    wire('x:DI', 'uno:11');
    wire('x:RO', 'uno:10');
    wire('x:DE', 'uno:2');
    wire('x:RE', 'uno:2');
    wire('x:A', 'pc:A');
    wire('x:B', 'pc:B');
    wire('pc:GND', 'uno:GND.2');
  }, `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void setup(){ pinMode(2, OUTPUT); s.begin(9600); delay(20); digitalWrite(2, HIGH); s.println("hello bus"); s.flush(); delay(2); digitalWrite(2, LOW); }
void loop(){}`, 0.1);
  check('MAX485 board → RS-485 → USB adapter terminal', ((r.view('pc')?.text as string) ?? '').trim(), 'hello bus');
}

{
  const r = await run((add, wire) => {
    add('c', 'reprap-smart-controller', { kill: true });
    wire('c:5V', 'uno:5V');
    wire('c:GND', 'uno:GND.1');
    for (const [p, q] of [['LCD_RS', '12'], ['LCD_EN', '11'], ['LCD_D4', '5'], ['LCD_D5', '4'], ['LCD_D6', '3'], ['LCD_D7', '2'], ['KILL', '7'], ['BEEPER', '8']]) wire(`c:${p}`, `uno:${q}`);
  }, `#include <LiquidCrystal.h>
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
void setup(){ Serial.begin(115200); pinMode(7, INPUT_PULLUP); pinMode(8, OUTPUT); lcd.begin(20, 4); lcd.setCursor(0, 3); lcd.print("Marlin ready");
  digitalWrite(8, HIGH); Serial.println(digitalRead(7)); }
void loop(){}`, 0.3);
  const lines = (r.view('c')?.lines as number[][]) ?? [];
  check('RepRap controller 20×4 LCD, line 4', String.fromCharCode(...(lines[3] ?? [])).trimEnd(), 'Marlin ready');
  check('RepRap controller: KILL pressed reads LOW, beeper on', `${nums(r)[0]} ${r('c', 'beeper')}`, '0 1');
}

for (const [label, metres, at, want] of [
  // The generator's amplitude is peak-to-peak: 10 Vpp = 5 V peak.
  ['40 kHz pair at 30 cm: received amplitude (V rms)', 0.3, 0.004, (0.004 * 5) / Math.SQRT2],
  ['40 kHz pair at 1 m: still silent 2 ms in (flight time 2.9 ms)', 1, 0.002, 0],
] as const) {
  const r = await solve((add, wire) => {
    add('fg', 'function-generator', { wave: 'sine', frequency: 40_000, amplitude: 10, offset: 0 });
    add('tx', 'ultrasonic-tx40');
    add('rx', 'ultrasonic-rx40', { distance: metres });
    add('dmm', 'multimeter');
    wire('fg:OUT', 'tx:+');
    wire('fg:COM', 'tx:-');
    wire('rx:-', 'fg:COM');
    wire('dmm:V', 'rx:+');
    wire('dmm:COM', 'rx:-');
  }, at, 0.001);
  // The generator's 50 Ω source sags a little into the 2 kΩ transducer.
  check(label, Math.sqrt(r('dmm', 'v2')), want * (2000 / 2050), 0.002);
}

{
  const r = await solve((add, wire) => {
    add('m', 'ac-mains');
    add('pen', 'ncv-pen');
    add('pen2', 'ncv-pen');
    add('lamp', 'resistor', { resistance: 1000 });
    wire('m:L', 'lamp:1');
    wire('lamp:2', 'm:N');
    wire('pen:TIP', 'm:L');
    wire('pen2:TIP', 'm:N');
  }, 0.12, 0.05);
  check('NCV pen: live beeps, neutral silent', `${r('pen', 'alert')} ${r('pen2', 'alert')}`, '1 0');
}

{
  const r = await solve((add, wire) => {
    add('mg', 'insulation-tester', { volts: '500' });
    add('ins', 'resistor', { resistance: 100e6 });
    add('mg2', 'insulation-tester', { volts: '500' });
    wire('mg:L', 'ins:1');
    wire('ins:2', 'mg:E');
  });
  check('Insulation tester: 100 MΩ at 500 V (MΩ)', r('mg', 'mohm'), 100, 0.5);
  check('Insulation tester: open leads show > 2 GΩ (MΩ)', r('mg2', 'mohm'), 2000, 1);
}

for (const [label, part, props, probe, want, tol] of [
  ['LCR meter: 1 µF capacitor (F)', 'capacitor', { capacitance: 1e-6 }, 'C', 1e-6, 0.01e-6],
  ['LCR meter: 470 Ω resistor (Ω)', 'resistor', { resistance: 470 }, 'R', 470, 1],
  ['LCR meter: 10 mH inductor (H)', 'inductor', { inductance: 0.01 }, 'L', 0.01, 0.0002],
] as const) {
  const r = await solve((add, wire) => {
    add('m', 'lcr-meter');
    add('x', part, props);
    wire('m:+', 'x:1');
    wire('m:-', 'x:2');
  }, 0.03, 0.002);
  check(label, r('m', probe), want, tol);
}

const t4 = async (build: Build) => {
  const r = await solve((add, wire) => {
    add('t', 'lcr-t4');
    build(add, wire);
  }, 0.2, 0.002);
  return { kind: r('t', 'kind'), value: r('t', 'value'), lines: (r.view('t')?.lines as string[]) ?? [] };
};
{
  const res = await t4((add, wire) => {
    add('x', 'resistor', { resistance: 1000 });
    wire('t:1', 'x:1');
    wire('t:2', 'x:2');
  });
  check('LCR-T4 identifies a 1 kΩ resistor (Ω)', res.value, 1000, 5);
  const d = await t4((add, wire) => {
    add('d', '1n4148');
    wire('t:2', 'd:A');
    wire('t:3', 'd:K');
  });
  check('LCR-T4 identifies a diode and its direction', d.lines[0], 'Diode 2▶|3');
  const q = await t4((add, wire) => {
    add('q', 'bc547');
    wire('t:1', 'q:B');
    wire('t:2', 'q:C');
    wire('t:3', 'q:E');
  });
  check('LCR-T4 identifies a BC547 pin-out', q.lines[0], 'NPN B=1 C=2 E=3');
  check('LCR-T4 BC547 hFE in its range', q.value > 100 && q.value < 600 ? 'ok' : String(q.value), 'ok');
  const p = await t4((add, wire) => {
    add('q', 'bc557');
    wire('t:3', 'q:B');
    wire('t:1', 'q:C');
    wire('t:2', 'q:E');
  });
  check('LCR-T4 identifies a BC557 pin-out', p.lines[0], 'PNP B=3 C=1 E=2');
  const c = await t4((add, wire) => {
    add('c', 'capacitor', { capacitance: 10e-6 });
    wire('t:1', 'c:1');
    wire('t:2', 'c:2');
  });
  check('LCR-T4 measures a 10 µF capacitor (F)', c.value, 10e-6, 0.3e-6);
}

{
  const r = await solve((add, wire) => {
    add('m', 'ac-mains');
    add('d', 'scr-dimmer', { level: 50 });
    add('load', 'resistor', { resistance: 1000 });
    add('dmm', 'multimeter');
    wire('m:L', 'd:L-IN');
    wire('m:N', 'd:N');
    wire('d:L-OUT', 'load:1');
    wire('load:2', 'm:N');
    wire('dmm:V', 'load:1');
    wire('dmm:COM', 'load:2');
  }, 0.2, 0.1);
  check('SCR dimmer at 50 % (90° firing): load RMS (V)', Math.sqrt(r('dmm', 'v2')), 230 / Math.SQRT2, 3);
}

const bldc = (thr: number, halls: boolean, load = 'free') =>
  solve((add, wire) => {
    add('bat', 'power-supply', { voltage: 36, limit: 30 });
    add('thr', 'power-supply', { voltage: thr });
    add('c', 'bldc-controller-500w');
    add('m', 'bldc-hub-motor', { load });
    wire('c:BAT+', 'bat:+');
    wire('c:BAT-', 'bat:-');
    wire('thr:-', 'c:GND');
    wire('thr:+', 'c:THR');
    for (const p of ['U', 'V', 'W', ...(halls ? ['HA', 'HB', 'HC'] : [])]) wire(`c:${p}`, `m:${p}`);
    wire('c:5V', 'm:5V');
    wire('c:GND', 'm:GND');
  }, 1.2, 0.05);
{
  const ke = 36 / ((280 * 2 * Math.PI) / 60);
  const wFree = (duty: number) => ((duty * 36 - (0.3 / ke) * 0.25) / ke) * (60 / (2 * Math.PI));
  check('BLDC hub, wheel up, full throttle (rpm)', (await bldc(4.2, true))('m', 'rpm'), wFree(1), 3);
  check('BLDC hub, wheel up, half throttle 2.5 V (rpm)', (await bldc(2.5, true))('m', 'rpm'), wFree(0.5), 3);
  check('BLDC controller refuses to drive with Hall sensors unplugged (rpm)', (await bldc(4.2, false))('m', 'rpm'), 0);
}

finish('batch 12');
