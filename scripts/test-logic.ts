// Headless checks of the digital logic engine and ICs.
import { check, circuit, finish, measure } from './testkit';

const lit = (r: Awaited<ReturnType<typeof measure>>, id: string) => (r(id, 'current') > 0.001 ? 1 : 0);

// 1. 74HC00 NAND truth table, inputs tied to the rails, output read by a multimeter.
for (const [a, b] of [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
]) {
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('u', '7400');
      add('dmm', 'multimeter');
      wire('psu:+', 'u:VCC');
      wire('psu:-', 'u:GND');
      wire(a ? 'psu:+' : 'psu:-', 'u:1A');
      wire(b ? 'psu:+' : 'psu:-', 'u:1B');
      wire('dmm:V', 'u:1Y');
      wire('dmm:COM', 'psu:-');
    }),
    0.002,
  );
  check(`74HC00 NAND(${a},${b}) output (V)`, r('dmm', 'v'), a && b ? 0 : 5, 0.1);
}

// 2. 74LS00 with a floating input: TTL inputs float high, so NAND(1, open) = 0 … output low ≈ 0.25 V.
{
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('u', '7400', { family: 'LS' });
      add('dmm', 'multimeter');
      wire('psu:+', 'u:VCC');
      wire('psu:-', 'u:GND');
      wire('psu:+', 'u:1A');
      wire('dmm:V', 'u:1Y');
      wire('dmm:COM', 'psu:-');
    }),
    0.002,
  );
  check('74LS00 with floating input reads high → low out (V)', r('dmm', 'v'), 0.25, 0.1);
}

// 3. 7490 as a BCD counter: 100 Hz clock for 75 ms = 7 falling edges → 0111.
{
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('clk', 'clock-generator', { frequency: '100' });
      add('u', '7490');
      for (const q of ['QA', 'QB', 'QC', 'QD']) {
        add(`r${q}`, 'resistor', { resistance: 330 });
        add(`led${q}`, 'led');
        wire(`u:${q}`, `r${q}:1`);
        wire(`r${q}:2`, `led${q}:A`);
        wire(`led${q}:C`, 'psu:-');
      }
      wire('psu:+', 'u:VCC');
      wire('psu:-', 'u:GND');
      wire('psu:-', 'clk:GND');
      wire('clk:CLK', 'u:CKA');
      wire('u:QA', 'u:CKB');
      for (const p of ['R0(1)', 'R0(2)', 'R9(1)', 'R9(2)']) wire('psu:-', `u:${p}`);
    }),
    0.075,
    0.0005,
  );
  const n = lit(r, 'ledQA') + 2 * lit(r, 'ledQB') + 4 * lit(r, 'ledQC') + 8 * lit(r, 'ledQD');
  check('7490 count after 7 clock pulses', n, 7);
}

// 4. Arduino shiftOut into a 74HC595, plain and with a capacitor forcing time-stepped mode.
for (const withCap of [false, true]) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('u', '74595');
        wire('uno:5V', 'u:VCC');
        wire('uno:GND.1', 'u:GND');
        wire('uno:5V', 'u:~SRCLR');
        wire('uno:GND.2', 'u:~OE');
        wire('uno:11', 'u:SER');
        wire('uno:12', 'u:SRCLK');
        wire('uno:8', 'u:RCLK');
        for (const q of ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH']) {
          add(`r${q}`, 'resistor', { resistance: 330 });
          add(`led${q}`, 'led');
          wire(`u:${q}`, `r${q}:1`);
          wire(`r${q}:2`, `led${q}:A`);
          wire(`led${q}:C`, 'uno:GND.3');
        }
        if (withCap) {
          add('c', 'capacitor', { capacitance: 100e-9 });
          wire('c:1', 'uno:5V');
          wire('c:2', 'uno:GND.3');
        }
      },
      {
        uno: `void setup() {
  pinMode(8, OUTPUT); pinMode(11, OUTPUT); pinMode(12, OUTPUT);
  digitalWrite(8, LOW);
  shiftOut(11, 12, MSBFIRST, 0b10110001);
  digitalWrite(8, HIGH);
}
void loop() {}`,
      },
    ),
    0.05,
  );
  const bits = ['QH', 'QG', 'QF', 'QE', 'QD', 'QC', 'QB', 'QA'].map((q) => lit(r, `led${q}`)).join('');
  check(`74HC595 via shiftOut ${withCap ? '(time-stepped)' : '(event mode)'}`, bits, '10110001');
  if (withCap) check('  …circuit really was time-stepped', r.dynamic ? 1 : 0, 1);
}

// 5. 555 (~10 Hz) clocking a 4017: exactly one of the ten LEDs lit at any time, and it moves.
{
  const build = () =>
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 9 });
      add('t', 'ne555');
      add('r1', 'resistor', { resistance: 1000 });
      add('r2', 'resistor', { resistance: 68000 });
      add('c1', 'electrolytic', { capacitance: 1e-6 });
      add('u', 'cd4017');
      wire('psu:+', 't:VCC');
      wire('psu:+', 't:RESET');
      wire('psu:-', 't:GND');
      wire('psu:+', 'r1:1');
      wire('r1:2', 't:DIS');
      wire('t:DIS', 'r2:1');
      wire('r2:2', 't:THR');
      wire('t:THR', 't:TRIG');
      wire('t:THR', 'c1:+');
      wire('c1:-', 'psu:-');
      wire('psu:+', 'u:VDD');
      wire('psu:-', 'u:VSS');
      wire('psu:-', 'u:RESET');
      wire('psu:-', 'u:CLK INH');
      wire('t:OUT', 'u:CLK');
      for (let i = 0; i < 10; i++) {
        add(`rl${i}`, 'resistor', { resistance: 1000 });
        add(`led${i}`, 'led');
        wire(`u:Q${i}`, `rl${i}:1`);
        wire(`rl${i}:2`, `led${i}:A`);
        wire(`led${i}:C`, 'psu:-');
      }
    });
  const litIndex = (r: Awaited<ReturnType<typeof measure>>) => {
    const on = Array.from({ length: 10 }, (_, i) => lit(r, `led${i}`));
    return on.reduce((a, b) => a + b, 0) === 1 ? on.indexOf(1) : -1;
  };
  const early = litIndex(await measure(build(), 0.15, 0.0005));
  const later = litIndex(await measure(build(), 0.45, 0.0005));
  check('4017 chaser: one LED lit (early)', early >= 0 ? 1 : 0, 1);
  check('4017 chaser: one LED lit (later)', later >= 0 ? 1 : 0, 1);
  check('4017 chaser: the lit LED moved', later !== early ? 1 : 0, 1);
}

// 6. Ring oscillator (three 74HC04 inverters): never settles, so it must switch to time steps and oscillate.
{
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('u', '7404');
      add('scope', 'oscilloscope', { timeDiv: '0.000001', trigLevel: 2.5 });
      wire('psu:+', 'u:VCC');
      wire('psu:-', 'u:GND');
      wire('u:1Y', 'u:2A');
      wire('u:2Y', 'u:3A');
      wire('u:3Y', 'u:1A');
      wire('scope:CH1', 'u:1Y');
      wire('scope:GND', 'psu:-');
    }),
    0.002,
    0.001,
  );
  check('Ring oscillator runs (frequency > 100 kHz)', r('scope', 'ch1Freq') > 1e5 ? 1 : 0, 1);
}

// 7. Digital trainer: switch S1 (on) wired to LED indicator L1; S2 (off) to L2.
{
  const r = await measure(
    circuit((add, wire) => {
      add('kit', 'trainer-digital', { switches: '10000000' });
      wire('kit:SW1.1', 'kit:LED1.1');
      wire('kit:SW2.1', 'kit:LED2.1');
    }),
    0.01,
  );
  check('Digital trainer: S1 on → L1 input (V)', r('kit', 'led1'), 5, 0.05);
  check('Digital trainer: S2 off → L2 input (V)', r('kit', 'led2'), 0, 0.05);
}

// 8. Analog trainer: variable supply at 7.5 V read by the built-in voltmeter.
{
  const r = await measure(
    circuit((add, wire) => {
      add('kit', 'trainer-analog', { vvar: 7.5 });
      wire('kit:VAR.1', 'kit:VM+.1');
      wire('kit:AGND.1', 'kit:VM-.1');
    }),
    0.01,
  );
  check('Analog trainer: voltmeter reads variable supply (V)', r('kit', 'vm'), 7.5, 0.01);
}

finish('logic');
