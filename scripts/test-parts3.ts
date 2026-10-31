// ICs (ics2), passives/discretes (passives2) and switches/relays (switches2) against textbook values.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds = 0.02, window = 0.001) => measure(circuit(build), seconds, window);
const probe = (add: Add, wire: Connect, id: string, node: string, ground: string) => {
  add(id, 'resistor', { resistance: 10e6 });
  wire(`${id}:1`, node);
  wire(`${id}:2`, ground);
};
const volts = (r: Awaited<ReturnType<typeof measure>>, id: string) => r(id, 'current') * 10e6;

// ── Regulators ──
{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('u', '7809');
    add('load', 'resistor', { resistance: 1000 });
    wire('u:IN', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('u:OUT', 'load:1');
    wire('load:2', 'psu:-');
  });
  check('7809 from 12 V (V)', r('load', 'current') * 1000, 9, 0.05);
}
{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 10 });
    add('u', '7905');
    add('load', 'resistor', { resistance: 1000 });
    wire('psu:+', 'u:GND');
    wire('psu:-', 'u:IN');
    wire('u:GND', 'load:1');
    wire('load:2', 'u:OUT');
  });
  check('7905 from −10 V: OUT is 5 V below GND (V)', r('load', 'current') * 1000, 5, 0.05);
}
{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 15 });
    add('u', 'lm337');
    add('r1', 'resistor', { resistance: 120 });
    add('r2', 'resistor', { resistance: 720 });
    wire('psu:+', 'r2:2');
    wire('psu:-', 'u:IN');
    wire('u:OUT', 'r1:1');
    wire('r1:2', 'u:ADJ');
    wire('u:ADJ', 'r2:1');
    probe(add, wire, 'p', 'psu:+', 'u:OUT');
  });
  check('LM337 with 120 Ω / 720 Ω: −1.25 × 7 (V below GND)', volts(r, 'p'), 8.75, 0.1);
}

// ── Op-amp and comparator ──
{
  const r = await solve((add, wire) => {
    add('pos', 'power-supply', { voltage: 12 });
    add('neg', 'power-supply', { voltage: 12 });
    add('vin', 'power-supply', { voltage: 1 });
    add('u', 'tl082');
    add('rf', 'resistor', { resistance: 10_000 });
    add('rg', 'resistor', { resistance: 10_000 });
    wire('pos:-', 'neg:+'); // ground = the junction
    wire('u:V+', 'pos:+');
    wire('u:V-', 'neg:-');
    wire('vin:-', 'pos:-');
    wire('vin:+', 'u:IN1+');
    wire('u:OUT1', 'rf:1');
    wire('rf:2', 'u:IN1-');
    wire('u:IN1-', 'rg:1');
    wire('rg:2', 'pos:-');
    probe(add, wire, 'p', 'u:OUT1', 'pos:-');
  });
  check('TL082 non-inverting ×2 on ±12 V (V)', volts(r, 'p'), 2, 0.01);
}
for (const [plus, minus, want] of [[2, 3, 0], [3, 2, 5]] as const) {
  const r = await solve((add, wire) => {
    add('vcc', 'power-supply', { voltage: 5 });
    add('a', 'power-supply', { voltage: plus });
    add('b', 'power-supply', { voltage: minus });
    add('u', 'lm393');
    add('pu', 'resistor', { resistance: 10_000 });
    wire('u:VCC', 'vcc:+');
    wire('u:GND', 'vcc:-');
    wire('a:-', 'vcc:-');
    wire('b:-', 'vcc:-');
    wire('a:+', 'u:IN1+');
    wire('b:+', 'u:IN1-');
    wire('vcc:+', 'pu:1');
    wire('pu:2', 'u:OUT1');
    probe(add, wire, 'p', 'u:OUT1', 'vcc:-');
  });
  check(`LM393 IN+ ${plus} V vs IN− ${minus} V → OUT (V)`, volts(r, 'p'), want, 0.3);
}

// ── ULN2803, optos ──
{
  const r = await solve((add, wire) => {
    add('vcc', 'power-supply', { voltage: 5 });
    add('vm', 'power-supply', { voltage: 12 });
    add('u', 'uln2803');
    add('load', 'resistor', { resistance: 100 });
    wire('vm:-', 'vcc:-');
    wire('u:GND', 'vcc:-');
    wire('u:COM', 'vm:+');
    wire('u:IN1', 'vcc:+');
    wire('vm:+', 'load:1');
    wire('load:2', 'u:OUT1');
  });
  check('ULN2803 channel 1 sinks a 100 Ω load (A)', r('load', 'current'), 0.11, 0.006);
}
{
  const r = await solve((add, wire) => {
    add('a', 'power-supply', { voltage: 5 });
    add('b', 'power-supply', { voltage: 5 });
    add('u', 'pc817');
    add('rl', 'resistor', { resistance: 1000 });
    add('pu', 'resistor', { resistance: 10_000 });
    wire('a:+', 'rl:1');
    wire('rl:2', 'u:A');
    wire('u:K', 'a:-');
    wire('b:+', 'pu:1');
    wire('pu:2', 'u:C');
    wire('u:E', 'b:-');
    probe(add, wire, 'p', 'u:C', 'b:-');
  });
  check('PC817: LED on pulls the collector low (V)', volts(r, 'p'), 0.1, 0.15);
}
{
  const r = await solve((add, wire) => {
    add('a', 'power-supply', { voltage: 5 });
    add('b', 'power-supply', { voltage: 15 });
    add('u', 'tlp250');
    add('rl', 'resistor', { resistance: 330 });
    add('gate', 'resistor', { resistance: 1000 });
    wire('a:+', 'rl:1');
    wire('rl:2', 'u:A');
    wire('u:K', 'a:-');
    wire('u:VCC', 'b:+');
    wire('u:VEE', 'b:-');
    wire('u:VO', 'gate:1');
    wire('gate:2', 'b:-');
    probe(add, wire, 'p', 'u:VO', 'b:-');
  });
  check('TLP250: LED on drives VO near VCC (V)', volts(r, 'p'), 14.5, 0.6);
}

// ── Thyristor, batteries, NTC, solar, fuse ──
for (const gated of [false, true]) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('scr', 'bt169');
    add('load', 'resistor', { resistance: 100 });
    add('rg', 'resistor', { resistance: 10_000 });
    wire('psu:+', 'load:1');
    wire('load:2', 'scr:A');
    wire('scr:K', 'psu:-');
    if (gated) wire('psu:+', 'rg:1');
    wire('rg:2', 'scr:G');
  });
  check(`BT169 SCR ${gated ? 'fired by gate current' : 'blocks without gate'} (A)`, r('load', 'current'), gated ? 0.11 : 0, 0.006);
}
{
  const r = await solve((add, wire) => {
    add('b', 'battery-4aa');
    add('load', 'resistor', { resistance: 1000 });
    wire('b:+', 'load:1');
    wire('load:2', 'b:-');
  });
  check('4× AA pack (V into 1 kΩ)', r('load', 'current') * 1000, 6, 0.01);
}
for (const [t, want] of [[25, 10_000], [50, 10_000 * Math.exp(3950 * (1 / 323.15 - 1 / 298.15))]] as const) {
  const r2 = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 1 });
    add('t', 'ntc-thermistor', { temperature: t });
    add('s', 'resistor', { resistance: 1 });
    wire('psu:+', 't:1');
    wire('t:2', 's:1');
    wire('s:2', 'psu:-');
  });
  check(`NTC 10 kΩ at ${t} °C (Ω)`, 1 / r2('s', 'current') - 1, want, want * 0.002);
}
{
  const short = await solve((add, wire) => {
    add('pv', 'solar-panel', { rating: '6v100', light: 100 });
    add('load', 'resistor', { resistance: 1 });
    wire('pv:+', 'load:1');
    wire('load:2', 'pv:-');
  });
  check('Solar panel 6 V 100 mA short-circuit current (A)', short('load', 'current'), 0.1, 0.005);
  const half = await solve((add, wire) => {
    add('pv', 'solar-panel', { rating: '6v100', light: 50 });
    probe(add, wire, 'p', 'pv:+', 'pv:-');
  });
  check('Solar panel open-circuit at 50 % sun (V)', volts(half, 'p'), 6.7, 0.4);
}
{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12, limit: 5 });
    add('f', 'fuse', { rating: '1' });
    add('load', 'resistor', { resistance: 6 });
    wire('psu:+', 'f:1');
    wire('f:2', 'load:1');
    wire('load:2', 'psu:-');
  }, 1);
  check('1 A fuse blows on a 2 A load', r('f', 'blown'), 1);
  check('Blown fuse stops the current (A)', r('load', 'current'), 0, 1e-6);
}

// ── AC: transformer and Hi-Link ──
{
  const r = await solve((add, wire) => {
    add('ac', 'ac-mains', { mains: '230/50' });
    add('t', 'transformer', { secondary: '12', primary: '230' });
    add('d', 'bridge-rectifier');
    add('c', 'electrolytic', { capacitance: 1000e-6 });
    add('load', 'resistor', { resistance: 1000 });
    wire('ac:L', 't:P1');
    wire('ac:N', 't:P2');
    wire('t:S1', 'd:AC1');
    wire('t:CT', 'd:AC2');
    wire('d:+', 'c:+');
    wire('d:-', 'c:-');
    wire('c:+', 'load:1');
    wire('load:2', 'c:-');
  }, 0.3, 0.02);
  // 12 V RMS half-winding → ~17 V peak, minus two diode drops, small ripple at 1 kΩ / 1000 µF.
  check('Transformer 12-0-12 + bridge + 1000 µF (V DC)', r('load', 'current') * 1000, 15.6, 0.8);
}
{
  const r = await solve((add, wire) => {
    add('ac', 'ac-mains', { mains: '230/50' });
    add('h', 'hlk-pm01', { vout: '5' });
    add('load', 'resistor', { resistance: 50 });
    wire('ac:L', 'h:L');
    wire('ac:N', 'h:N');
    wire('h:+VO', 'load:1');
    wire('load:2', 'h:-VO');
  }, 0.2, 0.02);
  check('Hi-Link HLK-PM01 on 230 V AC (V DC)', r('load', 'current') * 50, 5, 0.05);
}

// ── Switches and relays ──
{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('s', 'toggle-dpdt', { position: '2' });
    add('a', 'resistor', { resistance: 100 });
    add('b', 'resistor', { resistance: 100 });
    wire('psu:+', 's:COM2');
    wire('s:2.2', 'a:1');
    wire('a:2', 'psu:-');
    wire('s:2.1', 'b:1');
    wire('b:2', 'psu:-');
  });
  check('DPDT toggle in position 2: COM2–2.2 closed (A)', r('a', 'current'), 0.05, 0.001);
  check('DPDT toggle in position 2: COM2–2.1 open (A)', r('b', 'current'), 0, 1e-6);
}
{
  const r = await solve((add, wire) => {
    add('coil', 'power-supply', { voltage: 5 });
    add('load', 'power-supply', { voltage: 12 });
    add('k', 'relay-spdt', { coil: '5' });
    add('no', 'resistor', { resistance: 100 });
    add('nc', 'resistor', { resistance: 100 });
    wire('coil:+', 'k:COIL1');
    wire('k:COIL2', 'coil:-');
    wire('load:+', 'k:COM');
    wire('k:NO', 'no:1');
    wire('no:2', 'load:-');
    wire('k:NC', 'nc:1');
    wire('nc:2', 'load:-');
  }, 0.05);
  check('SPDT relay energised: NO carries the load (A)', r('no', 'current'), 0.12, 0.002);
  check('SPDT relay energised: NC open (A)', r('nc', 'current'), 0, 1e-6);
  check('SPDT relay reports ON', r('k', 'on'), 1);
}

finish('parts 3');
