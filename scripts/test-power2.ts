// Power modules (power2) and switching boards: converters, ±12 V, isolated 5 V, MB102, PD
// trigger, 30 A / solid-state relays, MOSFET modules, PC817 boards and level shifters.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds = 0.02) => measure(circuit(build), seconds);
/** Reads a node voltage as the current through a 10 MΩ resistor to `ground`. */
const probe = (add: Add, wire: Connect, id: string, node: string, ground: string) => {
  add(id, 'resistor', { resistance: 10e6 });
  wire(`${id}:1`, node);
  wire(`${id}:2`, ground);
};
const volts = (r: Awaited<ReturnType<typeof measure>>, id: string) => r(id, 'current') * 10e6;

/** A converter from `vin` into a resistive load; returns the output voltage. */
async function convert(type: string, vin: number, load: number, props: Record<string, unknown> = {}) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: vin, limit: 5 });
    add('c', type, props);
    add('load', 'resistor', { resistance: load });
    wire('c:IN+', 'psu:+');
    wire('c:IN-', 'psu:-');
    wire('c:OUT+', 'load:1');
    wire('load:2', 'c:OUT-');
  });
  return r('load', 'current') * load;
}

check('LM2577 boost 5 V → 12 V into 120 Ω (V)', await convert('lm2577', 5, 120, { vout: 12 }), 12, 0.05);
check('Fixed 5 V buck from 12 V (V)', await convert('buck-5v-fixed', 12, 50), 5, 0.05);
check('Mini-360 buck 12 V → 3.3 V (V)', await convert('mini-360', 12, 33, { vout: 3.3 }), 3.3, 0.05);
check('ZK-DP2 buck-boost 5.5 V → 9 V (V)', await convert('zk-dp2', 5.5, 90, { vout: 9 }), 9, 0.05);
check('Power-bank boost from a 3.7 V cell (V)', await convert('powerbank-boost', 3.7, 50), 5, 0.05);

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('d', 'dual-rail-12v');
    add('rp', 'resistor', { resistance: 1000 });
    add('rn', 'resistor', { resistance: 1000 });
    wire('d:VIN', 'psu:+');
    wire('d:GND', 'psu:-');
    wire('d:+12V', 'rp:1');
    wire('rp:2', 'd:COM');
    wire('d:COM', 'rn:1');
    wire('rn:2', 'd:-12V');
  });
  check('±12 V converter: +12 V rail (mA into 1 kΩ)', r('rp', 'current') * 1000, 12, 0.1);
  check('±12 V converter: −12 V rail (mA from COM into 1 kΩ)', r('rn', 'current') * 1000, 12, 0.1);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('b', 'b0505s');
    add('load', 'resistor', { resistance: 1000 });
    wire('b:VIN', 'psu:+');
    wire('b:GND', 'psu:-');
    wire('b:+VO', 'load:1');
    wire('load:2', 'b:0V');
  });
  check('B0505S isolated output into 1 kΩ (V)', r('load', 'current') * 1000, 5, 0.03);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 9 });
    add('mb', 'mb102', { railA: '5', railB: '3.3' });
    add('ra', 'resistor', { resistance: 100 });
    add('rb', 'resistor', { resistance: 100 });
    wire('mb:VIN', 'psu:+');
    wire('mb:GND', 'psu:-');
    wire('mb:A+', 'ra:1');
    wire('ra:2', 'mb:A-');
    wire('mb:B+', 'rb:1');
    wire('rb:2', 'mb:B-');
  });
  check('MB102 rail A = 5 V (V across 100 Ω)', r('ra', 'current') * 100, 5, 0.03);
  check('MB102 rail B = 3.3 V (V across 100 Ω)', r('rb', 'current') * 100, 3.3, 0.03);
}

{
  const r = await solve((add, wire) => {
    add('pd', 'usb-pd-trigger', { volts: '20' });
    add('load', 'resistor', { resistance: 1000 });
    wire('pd:VOUT', 'load:1');
    wire('load:2', 'pd:GND');
  });
  check('USB-C PD trigger at 20 V (mA into 1 kΩ)', r('load', 'current') * 1000, 20, 0.01);
}

{
  // Two-channel 30 A board, active low: IN1 low (on), IN2 high (off).
  const r = await solve((add, wire) => {
    add('logic', 'power-supply', { voltage: 5 });
    add('load', 'power-supply', { voltage: 12 });
    add('k', 'relay-30a-2ch');
    add('r1', 'resistor', { resistance: 100 });
    add('r2', 'resistor', { resistance: 100 });
    wire('k:VCC', 'logic:+');
    wire('k:GND', 'logic:-');
    wire('k:IN1', 'logic:-');
    wire('k:IN2', 'logic:+');
    wire('load:+', 'k:COM1');
    wire('k:NO1', 'r1:1');
    wire('r1:2', 'load:-');
    wire('load:+', 'k:COM2');
    wire('k:NC2', 'r2:1');
    wire('r2:2', 'load:-');
  });
  check('30 A relay ch1 energised: COM–NO (A)', r('r1', 'current'), 0.12, 0.002);
  check('30 A relay ch2 idle: COM–NC (A)', r('r2', 'current'), 0.12, 0.002);
}

{
  const r = await solve((add, wire) => {
    add('logic', 'power-supply', { voltage: 5 });
    add('load', 'power-supply', { voltage: 12 });
    add('k', 'ssr-1ch');
    add('r1', 'resistor', { resistance: 100 });
    wire('k:VCC', 'logic:+');
    wire('k:GND', 'logic:-');
    wire('k:IN1', 'logic:-');
    wire('load:+', 'k:COM1');
    wire('k:NO1', 'r1:1');
    wire('r1:2', 'load:-');
  });
  check('SSR on (active low): load current (A)', r('r1', 'current'), 12 / 100.5, 0.002);
}

for (const [sig, lo, hi] of [[0, -1e-6, 1e-6], [10, 1.15, 1.2]] as const) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12, limit: 5 });
    add('g', 'power-supply', { voltage: sig });
    add('m', 'irf540-module');
    add('load', 'resistor', { resistance: 10 });
    wire('m:VIN', 'psu:+');
    wire('m:GND2', 'psu:-');
    wire('m:V+', 'load:1');
    wire('load:2', 'm:V-');
    wire('g:+', 'm:SIG');
    wire('g:-', 'psu:-');
  });
  const amps = r('load', 'current');
  check(`IRF540 module, SIG = ${sig} V: load current within range (A)`, amps >= lo && amps <= hi ? 1 : 0, 1);
}

{
  const r = await solve((add, wire) => {
    add('a', 'power-supply', { voltage: 5 });
    add('b', 'power-supply', { voltage: 5 });
    add('o', 'pc817-2ch');
    wire('o:IN1', 'a:+');
    wire('o:IN2', 'a:-');
    wire('o:G', 'a:-');
    wire('o:V2', 'b:+');
    wire('o:G2', 'b:-');
    probe(add, wire, 'p1', 'o:OUT1', 'b:-');
    probe(add, wire, 'p2', 'o:OUT2', 'b:-');
  });
  check('PC817 IN1 high pulls OUT1 low (V)', volts(r, 'p1'), 0.1, 0.15);
  check('PC817 IN2 low leaves OUT2 high (V)', volts(r, 'p2'), 5, 0.01);
}

{
  const r = await solve((add, wire) => {
    add('lv', 'power-supply', { voltage: 3.3 });
    add('hv', 'power-supply', { voltage: 5 });
    add('s', 'level-shifter-4ch');
    wire('s:LV', 'lv:+');
    wire('s:HV', 'hv:+');
    wire('s:GND', 'lv:-');
    wire('lv:-', 'hv:-');
    wire('s:LV1', 'lv:-'); // low side drives 0
    wire('s:HV2', 'hv:-'); // high side drives 0
    probe(add, wire, 'h1', 's:HV1', 'hv:-');
    probe(add, wire, 'l2', 's:LV2', 'hv:-');
    probe(add, wire, 'h3', 's:HV3', 'hv:-');
    probe(add, wire, 'l3', 's:LV3', 'hv:-');
  });
  check('Level shifter: LV1 low → HV1 low (V)', volts(r, 'h1'), 0, 0.1);
  check('Level shifter: HV2 low → LV2 low (V)', volts(r, 'l2'), 0, 0.4);
  check('Level shifter: idle HV3 pulled to 5 V', volts(r, 'h3'), 5, 0.02);
  check('Level shifter: idle LV3 pulled to 3.3 V', volts(r, 'l3'), 3.3, 0.02);
}

finish('power 2');
