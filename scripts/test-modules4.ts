// Module wave 4: amplifier, pulse generator, thermostat, keypad, Li-ion charging and protection,
// RC chain (receiver → reverser/servo, ESCs, RC switch), power module and panel meter.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds = 0.02, window = 0.001) => measure(circuit(build), seconds, window);
const probe = (add: Add, wire: Connect, id: string, node: string, ground: string) => {
  add(id, 'resistor', { resistance: 10e6 });
  wire(`${id}:1`, node);
  wire(`${id}:2`, ground);
};
const volts = (r: Awaited<ReturnType<typeof measure>>, id: string) => r(id, 'current') * 10e6;

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('fg', 'function-generator', { wave: 'sine', frequency: 1000, amplitude: 0.2, offset: 0 });
    add('a', 'pam8403');
    add('spk', 'speaker', { impedance: '8' });
    wire('a:VCC', 'psu:+');
    wire('a:GND', 'psu:-');
    wire('fg:COM', 'psu:-');
    wire('fg:OUT', 'a:INL');
    wire('a:L+', 'spk:+');
    wire('a:L-', 'spk:-');
  }, 0.05, 0.02);
  check('PAM8403 drives the speaker at the input frequency (Hz)', r('spk', 'voltageFreq'), 1000, 30);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('g', 'ne555-module', { frequency: 1000, duty: 25 });
    add('load', 'resistor', { resistance: 1000 });
    wire('g:VCC', 'psu:+');
    wire('g:GND', 'psu:-');
    wire('g:OUT', 'load:1');
    wire('load:2', 'psu:-');
  }, 0.05, 0.02);
  check('NE555 module 1 kHz at 25 % duty: average output (V)', r('load', 'current') * 1000, 1.25, 0.1);
}

for (const [temp, want] of [[20, 0.12], [30, 0]] as const) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('t', 'xh-w1209', { value: temp, setpoint: 25, hysteresis: 1, mode: 'heat' });
    add('heater', 'resistor', { resistance: 100 });
    wire('t:V+', 'psu:+');
    wire('t:GND', 'psu:-');
    wire('psu:+', 't:COM');
    wire('t:NO', 'heater:1');
    wire('heater:2', 'psu:-');
  });
  check(`W1209 heating at ${temp} °C (set 25 °C): heater current (A)`, r('heater', 'current'), want, 0.002);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('k', 'keypad-4x3', { key: 4 });
    add('load', 'resistor', { resistance: 1000 });
    wire('psu:+', 'k:R2');
    wire('k:C2', 'load:1');
    wire('load:2', 'psu:-');
  });
  check('Keypad 4×3: key "5" joins R2 and C2 (mA)', r('load', 'current') * 1000, 5, 0.3);
}

{
  const r = await solve((add, wire) => {
    add('usb', 'power-supply', { voltage: 5, limit: 3 });
    add('c', 'tp4056');
    add('cell', 'li-ion-cell', { capacity: '2600', charge: 50 });
    add('shunt', 'resistor', { resistance: 0.01 });
    wire('c:IN+', 'usb:+');
    wire('c:IN-', 'usb:-');
    wire('c:B+', 'shunt:1');
    wire('shunt:2', 'cell:+');
    wire('cell:-', 'c:B-');
  }, 0.5);
  check('TP4056 charges a half-full cell at 1 A (A)', r('shunt', 'current'), 1, 0.02);
}

{
  const r = await solve((add, wire) => {
    add('pack', 'power-supply', { voltage: 2.3 });
    add('b', 'bms', { cells: '1' });
    add('load', 'resistor', { resistance: 10 });
    wire('b:B+', 'pack:+');
    wire('b:B-', 'pack:-');
    wire('b:P+', 'load:1');
    wire('load:2', 'b:P-');
  }, 0.1);
  check('BMS cuts off an over-discharged cell (2.3 V)', r('b', 'open'), 1);
  check('BMS cut-off: no load current (A)', r('load', 'current'), 0, 1e-6);
}

{
  // Receiver CH1 (+50 → 1.75 ms) through the reverser (→ 1.25 ms) to an SG90.
  const r = await solve((add, wire) => {
    add('bec', 'power-supply', { voltage: 5 });
    add('rx', 'rc-receiver', { ch1: 50 });
    add('rev', 'servo-reverser');
    add('s', 'servo-sg90');
    wire('rx:+', 'bec:+');
    wire('rx:-', 'bec:-');
    wire('rev:+', 'bec:+');
    wire('rev:-', 'bec:-');
    wire('rx:CH1', 'rev:S');
    wire('rev:OUT', 's:PWM');
    wire('s:V+', 'bec:+');
    wire('s:GND', 'bec:-');
  }, 0.2);
  check('Receiver → reverser → servo (°)', r('s', 'angle'), ((1.25e-3 - 544e-6) / (2400e-6 - 544e-6)) * 180, 2);
}

{
  const r = await solve((add, wire) => {
    add('bat', 'power-supply', { voltage: 12, limit: 5 });
    add('rx', 'rc-receiver', { ch2: -100, ch3: -40, ch5: 100 });
    add('esc', 'brushed-esc');
    add('motor', 'resistor', { resistance: 100 });
    add('bl', 'bldc-fpv');
    add('sw', 'rc-switch');
    add('lamp', 'resistor', { resistance: 100 });
    wire('esc:B+', 'bat:+');
    wire('esc:B-', 'bat:-');
    wire('esc:BEC+', 'rx:+');
    wire('esc:BEC-', 'rx:-');
    wire('rx:CH2', 'esc:S');
    wire('esc:M+', 'motor:1');
    wire('motor:2', 'esc:M-');
    wire('bl:B+', 'bat:+');
    wire('bl:B-', 'bat:-');
    wire('rx:CH3', 'bl:S');
    wire('sw:+', 'rx:+');
    wire('sw:-', 'rx:-');
    wire('rx:CH5', 'sw:S');
    wire('sw:BAT-', 'bat:-');
    wire('bat:+', 'lamp:1');
    wire('lamp:2', 'sw:LOAD-');
  }, 0.2);
  check('Brushed ESC full reverse: motor current (A)', r('motor', 'current'), -0.12, 0.005);
  // CH3 at −40 → 1.3 ms → throttle (1.3 − 1.05) / 0.9 (kept low: full power would exceed the bench supply's 5 A).
  check('Brushless ESC at 1.3 ms on 12 V: rpm = KV × V × throttle', r('bl', 'rpm'), 1900 * 12 * (0.25 / 0.9), 300);
  check('RC switch on at 2 ms: lamp current (A)', r('lamp', 'current'), 0.12, 0.002);
}

{
  const r = await solve((add, wire) => {
    add('bat', 'power-supply', { voltage: 12, limit: 10 });
    add('pm', 'apm-power-module');
    add('load', 'resistor', { resistance: 2.4 });
    wire('pm:IN+', 'bat:+');
    wire('pm:IN-', 'bat:-');
    wire('pm:OUT+', 'load:1');
    wire('load:2', 'pm:OUT-');
    probe(add, wire, 'pv', 'pm:VOLT', 'bat:-');
    probe(add, wire, 'pc', 'pm:CURR', 'bat:-');
  });
  check('Power module VOLT pin = V / 10.1 (V)', volts(r, 'pv'), 12 / 10.1, 0.02);
  check('Power module CURR pin at 5 A (V)', volts(r, 'pc'), 0.0588 * 5, 0.01);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12, limit: 5 });
    add('m', 'dsn-vc288');
    add('load', 'resistor', { resistance: 6 });
    wire('m:VCC', 'psu:+');
    wire('m:GND', 'psu:-');
    wire('m:V', 'psu:+');
    wire('psu:+', 'load:1');
    wire('load:2', 'm:A-');
  });
  check('Panel meter shows the voltage (V)', r('m', 'volts'), 12, 0.05);
  check('Panel meter shows the load current (A)', Math.abs(r('m', 'amps')), 2, 0.02);
}

finish('modules 4');
