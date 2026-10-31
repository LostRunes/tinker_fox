// Batch 15: LM565, TCA785, MC1496, AD7705, active balancer, solar charge controller, solar manager, Qi pair,
// DIY PSU kit, 555 + 4017 chaser kit, Peltier kit and the mini Tesla coil.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const solve = (build: Build, seconds = 0.02, window?: number) => measure(circuit(build), seconds, window);
const run = (build: Build, code: string, seconds: number) => measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Result) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';

const pll = (fin: number) =>
  solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('u', 'lm565');
    add('r1', 'resistor', { resistance: 10_000 });
    add('c1', 'capacitor', { capacitance: 10e-9 });
    add('scope', 'oscilloscope', { timeDiv: '0.001', trigLevel: 6 });
    add('dmm', 'multimeter');
    wire('u:V+', 'psu:+');
    wire('u:V-', 'psu:-');
    wire('psu:+', 'r1:1');
    wire('r1:2', 'u:R1');
    wire('u:C1', 'c1:1');
    wire('c1:2', 'psu:-');
    wire('u:VCO', 'u:PD');
    if (fin) {
      add('fg', 'function-generator', { wave: 'sine', frequency: fin, amplitude: 0.4, offset: 0 });
      wire('fg:OUT', 'u:IN+');
      wire('fg:COM', 'u:IN-');
      wire('u:IN-', 'psu:-');
    }
    wire('scope:CH1', 'u:VCO');
    wire('scope:GND', 'psu:-');
    wire('dmm:V', 'u:DEMOD');
    wire('dmm:COM', 'u:REF');
  }, 0.06, 0.03);
{
  const free = await pll(0);
  check('LM565 free-running VCO ≈ 0.3 / (R1·C1) (Hz)', free('scope', 'ch1Freq'), 3000, 120);
  const locked = await pll(3300);
  check('LM565 locks to a 3.3 kHz input (Hz)', locked('scope', 'ch1Freq'), 3300, 60);
  check('LM565 reports lock', locked('u', 'locked'), 1, 0.05);
  check('LM565 demod output moves with the input offset (V)', locked('dmm', 'v'), -(0.1 / (8 / 12)), 0.06);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 15 });
    add('fg', 'function-generator', { wave: 'sine', frequency: 50, amplitude: 10, offset: 0 });
    add('u', 'tca785');
    add('r9', 'resistor', { resistance: 33_000 });
    add('c10', 'capacitor', { capacitance: 100e-9 });
    add('rs', 'resistor', { resistance: 10_000 });
    add('ctl', 'power-supply', { voltage: 5.17 });
    wire('u:VS', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('fg:COM', 'psu:-');
    wire('fg:OUT', 'rs:1');
    wire('rs:2', 'u:VSYNC');
    wire('u:R9', 'r9:1');
    wire('r9:2', 'psu:-');
    wire('u:C10', 'c10:1');
    wire('c10:2', 'psu:-');
    wire('ctl:-', 'psu:-');
    wire('ctl:+', 'u:V11');
  }, 0.1, 0.02);
  check('TCA785 fires at ≈ 90° with V11 at half the ramp peak (°)', r('u', 'angle'), 90, 5);
}

for (const [label, carrier, want] of [
  ['MC1496 output with carrier +0.5 V (V)', 0.5, -0.78],
  ['MC1496 output flips with the carrier (V)', -0.5, 0.78],
] as const) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('m', 'power-supply', { voltage: 8 });
    add('u', 'mc1496');
    add('re', 'resistor', { resistance: 1000 });
    add('r5', 'resistor', { resistance: 6800 });
    add('rl1', 'resistor', { resistance: 3900 });
    add('rl2', 'resistor', { resistance: 3900 });
    add('sig', 'power-supply', { voltage: 0.1 });
    add('car', 'power-supply', { voltage: Math.abs(carrier) });
    add('dmm', 'multimeter');
    // Single 12 V supply: inputs biased at 4 V (signal) and 8 V (carrier).
    add('b4', 'power-supply', { voltage: 4 });
    wire('u:V-', 'psu:-');
    wire('m:-', 'psu:-');
    wire('b4:-', 'psu:-');
    wire('b4:+', 'u:SIG2');
    wire('sig:-', 'u:SIG2');
    wire('sig:+', 'u:SIG1');
    wire('u:GAIN1', 're:1');
    wire('re:2', 'u:GAIN2');
    wire('psu:+', 'r5:1');
    wire('r5:2', 'u:BIAS');
    wire('psu:+', 'rl1:1');
    wire('rl1:2', 'u:OUT1');
    wire('psu:+', 'rl2:1');
    wire('rl2:2', 'u:OUT2');
    if (carrier > 0) {
      wire('m:+', 'u:CAR2');
      wire('car:-', 'u:CAR2');
      wire('car:+', 'u:CAR1');
    } else {
      wire('m:+', 'u:CAR1');
      wire('car:-', 'u:CAR1');
      wire('car:+', 'u:CAR2');
    }
    wire('dmm:V', 'u:OUT1');
    wire('dmm:COM', 'u:OUT2');
  });
  check(label, r('dmm', 'v'), want, 0.06);
}

{
  const r = await run((add, wire) => {
    add('a', 'ad7705');
    add('ref', 'power-supply', { voltage: 2.5 });
    add('vin', 'power-supply', { voltage: 1.25 });
    wire('a:VDD', 'uno:5V');
    wire('a:GND', 'uno:GND.1');
    wire('ref:-', 'uno:GND.2');
    wire('ref:+', 'a:REF+');
    wire('a:REF-', 'uno:GND.2');
    wire('vin:-', 'uno:GND.2');
    wire('vin:+', 'a:AIN1+');
    wire('a:AIN1-', 'uno:GND.2');
    for (const [p, q] of [['SCLK', '13'], ['DIN', '11'], ['DOUT', '12'], ['CS', '10'], ['DRDY', '9']]) wire(`a:${p}`, `uno:${q}`);
  }, `#include <SPI.h>
void tx(byte b){ digitalWrite(10, LOW); SPI.transfer(b); digitalWrite(10, HIGH); }
void setup(){ Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); pinMode(9, INPUT); SPI.begin(); SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE3));
  for (int i = 0; i < 4; i++) tx(0xFF);
  tx(0x20); tx(0x0C); tx(0x10); tx(0x40);
  while (digitalRead(9)); while (!digitalRead(9) == 0); while (digitalRead(9));
  digitalWrite(10, LOW); SPI.transfer(0x38); unsigned v = SPI.transfer(0) << 8; v |= SPI.transfer(0); digitalWrite(10, HIGH);
  Serial.println(v); }
void loop(){}`, 0.3);
  check('AD7705 bipolar code for 1.25 V of 2.5 V', Number(lastLine(r)), 49152, 2);
}

{
  const r = await solve((add, wire) => {
    add('c1', 'power-supply', { limit: 5, voltage: 3.9 });
    add('c2', 'power-supply', { limit: 5, voltage: 3.7 });
    add('c3', 'power-supply', { limit: 5, voltage: 3.8 });
    add('bal', 'active-balancer', { cells: '3' });
    wire('c1:+', 'c2:-');
    wire('c2:+', 'c3:-');
    wire('bal:B0', 'c1:-');
    wire('bal:B1', 'c1:+');
    wire('bal:B2', 'c2:+');
    wire('bal:B3', 'c3:+');
  });
  // ≈ 6 A per volt, softly saturating at 1.2 A: 1.2·tanh(6·ΔV / 1.2).
  check('Active balancer moves charge from cell 1 (3.9 V) up to cell 2 (3.7 V) (A)', r('bal', 'i1'), 1.2 * Math.tanh(1), 0.1);
  check('Active balancer moves charge from cell 3 (3.8 V) down to cell 2 (A)', r('bal', 'i2'), -1.2 * Math.tanh(0.5), 0.1);
}

for (const [label, vbat, want] of [
  ['Solar controller charges a 12.6 V battery with all the panel gives (A)', 12.6, 3],
  ['Solar controller stops charging a full 14.6 V battery (A)', 14.6, 0],
] as const) {
  // The battery is a bench supply that can sink current; the panel is a 20 V source limited to 3 A.
  const r = await solve((add, wire) => {
    add('pv', 'power-supply', { voltage: 20, limit: 3 });
    add('cc', 'solar-charge-controller');
    add('bat', 'power-supply', { voltage: vbat, limit: 10 });
    add('load', 'resistor', { resistance: 100 });
    wire('pv:+', 'cc:PV+');
    wire('pv:-', 'cc:PV-');
    wire('cc:BAT+', 'bat:+');
    wire('bat:-', 'cc:BAT-');
    wire('cc:LOAD+', 'load:1');
    wire('load:2', 'cc:LOAD-');
  });
  check(label, r('cc', 'charging'), want, 0.05);
  check(`Solar controller load output on at ${vbat} V`, r('cc', 'load'), 1);
}
{
  const r = await solve((add, wire) => {
    add('bat', 'power-supply', { voltage: 10.2 });
    add('cc', 'solar-charge-controller');
    add('load', 'resistor', { resistance: 100 });
    wire('bat:+', 'cc:BAT+');
    wire('bat:-', 'cc:BAT-');
    wire('cc:LOAD+', 'load:1');
    wire('load:2', 'cc:LOAD-');
  });
  check('Solar controller low-voltage disconnect at 10.2 V (load A)', r('load', 'current'), 0, 0.001);
}

{
  const r = await solve((add, wire) => {
    add('pv', 'power-supply', { voltage: 12, limit: 2 });
    add('m', 'waveshare-solar-manager');
    add('cell', 'power-supply', { voltage: 3.7, limit: 5 });
    add('load', 'resistor', { resistance: 10 });
    wire('pv:+', 'm:SOLAR+');
    wire('pv:-', 'm:SOLAR-');
    wire('cell:+', 'm:BAT+');
    wire('cell:-', 'm:BAT-');
    wire('m:5V', 'load:1');
    wire('load:2', 'm:GND');
  });
  check('Solar manager charges the cell at 0.9 A', r('m', 'charging'), 0.9, 0.01);
  check('Solar manager 5 V boost output (A into 10 Ω)', r('load', 'current'), 0.5, 0.01);
}

for (const [label, distance, want] of [
  ['Qi receiver on the pad: 5 V into 10 Ω (A)', 3, 0.5],
  ['Qi receiver 20 mm away: no output (A)', 20, 0],
] as const) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5, limit: 3 });
    add('tx', 'qi-transmitter');
    add('rx', 'qi-receiver', { distance });
    add('load', 'resistor', { resistance: 10 });
    wire('tx:5V', 'psu:+');
    wire('tx:GND', 'psu:-');
    wire('rx:5V', 'load:1');
    wire('load:2', 'rx:GND');
  });
  check(label, r('load', 'current'), want, 0.01);
  if (distance < 8) check('Qi transmitter draws Pout / 70 % (A)', r('psu', 'i'), (2.5 / 0.7) / 5 + 0.01, 0.03);
}

for (const [label, props, want, probe] of [
  ['DIY PSU kit: 12 V setting into 100 Ω (V)', { volts: 12, amps: 1 }, 12, 'v'],
  ['DIY PSU kit: 50 mA limit into 100 Ω (A)', { volts: 12, amps: 0.05 }, 0.05, 'i'],
] as const) {
  const r = await solve((add, wire) => {
    add('m', 'ac-mains');
    add('t', 'transformer', { secondary: '12' });
    add('k', 'diy-psu-kit', props);
    add('load', 'resistor', { resistance: 100 });
    add('dmm', 'multimeter');
    wire('m:L', 't:P1');
    wire('m:N', 't:P2');
    wire('t:S1', 'k:AC1');
    wire('t:S2', 'k:AC2');
    wire('k:OUT+', 'load:1');
    wire('load:2', 'k:OUT-');
    wire('dmm:V', 'k:OUT+');
    wire('dmm:COM', 'k:OUT-');
  }, 0.3, 0.1);
  check(label, probe === 'v' ? r('dmm', 'v') : r('load', 'current'), want, probe === 'v' ? 0.15 : 0.002);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 9 });
    add('kit', 'ne555-cd4017-chaser', { speed: 100 });
    wire('kit:V+', 'psu:+');
    wire('kit:GND', 'psu:-');
  }, 1.5, 1.4);
  const lit = Array.from({ length: 10 }, (_, i) => r('kit', `led${i}`)).filter((x) => x > 0.0005).length;
  check('555 + 4017 chaser: the light runs along several LEDs within 1.4 s', lit >= 4 ? 'running' : `${lit} lit`, 'running');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12, limit: 10 });
    add('kit', 'peltier-cooling-kit', { ambient: 30 });
    add('tc', 'mini-tesla-coil');
    add('psu2', 'power-supply', { voltage: 12, limit: 3 });
    wire('kit:+12V', 'psu:+');
    wire('kit:GND', 'psu:-');
    wire('tc:+', 'psu2:+');
    wire('tc:-', 'psu2:-');
  }, 200, 1);
  check('Peltier kit cold plate after 200 s at 12 V (°C)', r('kit', 'cold'), 30 - 1.6 * 12, 0.3);
  check('Peltier kit draws ≈ 5.8 A', r('psu', 'i'), 12 / 2.15 + 12 / 66, 0.05);
  check('Mini Tesla coil arcs at 12 V and draws ≈ 1.7 A', `${r('tc', 'arc')} ${r('psu2', 'i').toFixed(1)}`, '1 1.7');
}

finish('batch 15');
