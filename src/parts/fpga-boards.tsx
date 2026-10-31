// MCU + FPGA boards: Vicharak Shrike-lite (RP2040 + FPGA), Vicharak ShrikeFi (ESP32-S3 + FPGA) and the
// QuickLogic Thing Plus EOS S3 (Cortex-M4F + eFPGA). The fabric runs the logic equations set in the inspector
// (see src/sim/logic-eq.ts) instead of a synthesised bitstream; some MCU GPIOs are wired to fabric pins inside
// the board so the two halves can talk.
import type { BoardSpec, ComponentDef, McuPin, PinDef, PropSpec } from './types';
import { PinDevice } from '../sim/device';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { type Equations, EquationError, evaluate, parseEquations } from '../sim/logic-eq';
import { Glow } from './common';
import { espBoard, pinId } from './esp32-family';

type N = Record<string, number>;

/** Programmable fabric: pins named in `pins`, combinational and registered equations, an internal CLK. */
export class FpgaFabric extends PinDevice {
  private readonly values = new Map<string, boolean>();
  readonly eq: Equations | null;
  readonly error: string;
  private readonly outs: string[];
  private readonly clkPeriod: number;
  constructor(n: N, vcc: number, text: string, pins: string[], clockHz: number) {
    let eq: Equations | null = null;
    let error = '';
    try {
      eq = parseEquations(text);
    } catch (e) {
      error = e instanceof EquationError ? e.message : String(e);
    }
    const outs = eq ? pins.filter((p) => eq!.writes.has(p)) : [];
    super(n, vcc, -1, { inputs: pins.filter((p) => !outs.includes(p)), outputs: outs, vmin: 1.6, thresholds: [0.8, 2.0] });
    this.eq = eq;
    this.error = error;
    this.outs = outs;
    this.clkPeriod = 1 / Math.max(0.1, clockHz);
  }
  private get(n: string) {
    if (n === 'CLK' || !this.opts.inputs?.includes(n)) return this.values.get(n) ?? false;
    return this.level(n);
  }
  /** Settles the combinational equations, then drives the fabric's outputs. */
  private settle() {
    if (!this.eq) return;
    for (let i = 0; i < 16; i++) {
      let changed = false;
      for (const c of this.eq.combos) {
        const v = evaluate(c.expr, (k) => this.get(k));
        if (this.values.get(c.out) !== v) {
          this.values.set(c.out, v);
          changed = true;
        }
      }
      for (const r of this.eq.regs) if (r.reset && this.get(r.reset) && this.values.get(r.out)) {
        this.values.set(r.out, false);
        changed = true;
      }
      if (!changed) break;
    }
    for (const o of this.outs) this.drive(o, this.values.get(o) ?? false);
    this.flush();
  }
  /** Registers clocked by `name` take their next value on this edge. */
  private clock(name: string, rising: boolean) {
    if (!this.eq) return;
    const next = this.eq.regs.filter((r) => r.clk === name && rising !== r.neg && !(r.reset && this.get(r.reset))).map((r) => [r.out, evaluate(r.expr, (k) => this.get(k))] as const);
    for (const [o, v] of next) this.values.set(o, v);
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.values.clear();
    this.settle();
    // Inputs are read after onPower: settle again once they are known.
    this.after(1e-6, () => this.settle());
    if (this.eq?.reads.has('CLK')) this.tick(false);
  }
  private tick(level: boolean) {
    if (!this.powered) return;
    this.values.set('CLK', level);
    this.clock('CLK', level);
    this.settle();
    this.after(this.clkPeriod / 2, () => this.tick(!level));
  }
  protected onEdge(pin: string, high: boolean) {
    this.clock(pin, high);
    this.settle();
  }
  /** Internal and register signals, for the inspector. */
  signals() {
    return [...this.values.entries()].filter(([k]) => k !== 'CLK');
  }
}

const fabricProps = (example: string, clockHz: number): Record<string, PropSpec> => ({
  logic: { type: 'text', label: 'Fabric logic (equations)', default: example },
  clock: { type: 'number', label: 'Fabric clock (CLK)', default: clockHz, unit: 'Hz', min: 0.1 },
});

const fabricNote =
  'The FPGA runs logic equations typed in the inspector — one per line: OUT = A & ~B (operators ~ ! & | ^ ?:), Q <= D @ CLK for a flip-flop (@ negedge for the falling edge, `reset R` to clear), with CLK the fabric clock; names are fabric pins or internal wires. (A real bitstream from Verilog is not simulated.)';

function FabricBadge({ x, y, error, label }: { x: number; y: number; error: string; label: string }) {
  return (
    <g>
      <rect x={x} y={y} width={44} height={30} rx={2} fill="#4a148c" stroke="#2a0a52" />
      <text x={x + 22} y={y + 13} fontSize={5} fill="#e1bee7" textAnchor="middle" fontFamily="sans-serif">
        {label}
      </text>
      <text x={x + 22} y={y + 23} fontSize={4} fill={error ? '#ff8a80' : '#b9f6ca'} textAnchor="middle" fontFamily="sans-serif">
        {error ? 'logic error' : 'logic loaded'}
      </text>
    </g>
  );
}

// ── Vicharak Shrike-lite: RP2040 + FPGA ────────────────────────────────────
const SHRIKE_FPGA = Array.from({ length: 12 }, (_, i) => `F${i}`);
/** RP2040 GP16–GP19 reach fabric pins F12–F15 inside the board. */
const SHRIKE_LINK: [string, string][] = [
  ['GP16', 'F12'],
  ['GP17', 'F13'],
  ['GP18', 'F14'],
  ['GP19', 'F15'],
];
const SHRIKE_MCU = ['GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12', 'GP13', 'GP14', 'GP15', 'GP26', 'GP27', 'GP28'];
const SH_W = 20 + 10 * Math.max(SHRIKE_MCU.length + 3, SHRIKE_FPGA.length + 3);
const SH_H = 110;
const shrikePins: PinDef[] = [
  ...['3V3', 'GND.1', 'VBUS', ...SHRIKE_MCU].map((id, i) => ({ id, label: id.replace(/\.\d$/, ''), x: 15 + i * 10, y: 8 })),
  ...['3V3.2', 'GND.2', 'FLED', ...SHRIKE_FPGA].map((id, i) => ({ id, label: id.replace(/\.\d$/, ''), x: 15 + i * 10, y: SH_H - 8 })),
].map((p) => ({ ...p, ground: p.id.startsWith('GND') || undefined }));
const shrikeMcuPins: Record<string, McuPin> = {};
for (const id of [...SHRIKE_MCU, ...SHRIKE_LINK.map(([g]) => g), 'GP25']) {
  const bit = Number(id.slice(2));
  shrikeMcuPins[id] = { bit, adc: bit >= 26 ? bit - 26 : undefined };
}
const shrikeSpec: BoardSpec = {
  fqbn: 'rp2040:rp2040:rpipico:freq=125',
  mcu: 'rp2040',
  clockHz: 125e6,
  vcc: 3.3,
  pins: shrikeMcuPins,
  uart: [null, { tx: 'GP0', rx: 'GP1' }, { tx: 'GP8', rx: 'GP9' }],
  i2c: { sda: 'GP4', scl: 'GP5' },
  spi: { mosi: 'GP19', miso: 'GP16', sck: 'GP18' },
  defaultCode: `// The RP2040 counts the fabric's divided clock on GP16 (fabric pin F12) and toggles F13 via GP17
void setup() {
  Serial.begin(115200);
  pinMode(16, INPUT);
  pinMode(17, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  int edges = 0, last = digitalRead(16);
  unsigned long t = millis();
  while (millis() - t < 1000) { int v = digitalRead(16); if (v && !last) edges++; last = v; }
  digitalWrite(17, !digitalRead(17));
  digitalWrite(LED_BUILTIN, digitalRead(17));
  Serial.printf("fabric ticks per second: %d\\n", edges);
}
`,
};
export const shrikeLite: ComponentDef = {
  type: 'vicharak-shrike-lite',
  name: 'Vicharak Shrike-lite (RP2040 + FPGA)',
  category: 'Microcontrollers',
  description: `Open-source MCU + FPGA board: an RP2040 (running Arduino sketches, 125 MHz) next to a small FPGA. Top header: RP2040 GPIOs; bottom header: fabric pins F0–F11 and the fabric LED (FLED). Inside the board GP16–GP19 connect to fabric pins F12–F15. ${fabricNote}`,
  pinLabels: false,
  width: SH_W,
  height: SH_H,
  pins: shrikePins,
  internal: [['GND.1', 'GND.2'], ['3V3', '3V3.2']],
  board: shrikeSpec,
  props: fabricProps('# A 4-bit counter on the fabric clock; F12 (the RP2040\'s GP16) is bit 1\nQ0 <= ~Q0 @ CLK\nQ1 <= Q1 ^ Q0 @ CLK\nF12 = Q1\nFLED = F13\nF0 = F1 & F2', 20),
  electrical(ctx, part) {
    ctx.add(new VoltageSource(ctx.node('VBUS'), -1, 5, 0.1));
    ctx.add(new Regulator(ctx.node('VBUS'), -1, ctx.node('3V3'), 3.3, 1, 0));
    // RP2040 LED on GP25 and the fabric LED.
    for (const [id, key] of [
      ['GP25', 'led'],
      ['FLED', 'fled'],
    ] as const) {
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node(id), mid, 470));
      const d = new Diode(mid, -1, { vf: 1.9 });
      ctx.add(d);
      ctx.probe(key, (v) => d.current(v));
    }
    const n: N = {};
    for (const p of [...SHRIKE_FPGA, 'FLED']) n[p] = ctx.node(p);
    for (const [g, f] of SHRIKE_LINK) n[f] = ctx.node(g);
    const fab = new FpgaFabric(n, ctx.node('3V3'), String(part.props.logic), [...SHRIKE_FPGA, 'FLED', ...SHRIKE_LINK.map(([, f]) => f)], Number(part.props.clock));
    ctx.add(fab);
  },
  Render: ({ part, state }) => {
    const err = (() => {
      try {
        parseEquations(String(part.props.logic));
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    })();
    const led = Math.min(1, (state.led ?? 0) / 0.002);
    const fled = Math.min(1, (state.fled ?? 0) / 0.002);
    return (
      <g>
        <rect x={5} y={0} width={SH_W - 10} height={SH_H} rx={4} fill="#263238" stroke="#000" />
        <rect x={40} y={SH_H / 2 - 16} width={32} height={32} fill="#1e1e1e" />
        <text x={56} y={SH_H / 2 + 2} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
          RP2040
        </text>
        <FabricBadge x={110} y={SH_H / 2 - 15} error={err} label="FPGA" />
        {[
          [170, led, '#4caf50', 'GP25'],
          [190, fled, '#ff9800', 'FLED'],
        ].map(([x, on, color, l]) => (
          <g key={String(l)}>
            {(on as number) > 0.03 && <Glow cx={x as number} cy={SH_H / 2} r={7} color={color as string} intensity={on as number} />}
            <rect x={(x as number) - 3} y={SH_H / 2 - 2} width={6} height={4} fill={(on as number) > 0.03 ? (color as string) : '#e8e2c8'} />
          </g>
        ))}
        {shrikePins.map((p) => (
          <g key={p.id}>
            <circle cx={p.x} cy={p.y} r={3.2} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
            <text x={p.x} y={p.y < SH_H / 2 ? p.y + 9 : p.y - 6} fontSize={3.2} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              {p.label}
            </text>
          </g>
        ))}
      </g>
    );
  },
};

// ── ShrikeFi (ESP32-S3 + FPGA) and QuickLogic EOS S3 (Cortex-M4F + eFPGA) ──
function fabricEspBoard(o: {
  type: string;
  name: string;
  description: string;
  fqbn: string;
  clockHz: number;
  mcuTop: (number | string)[];
  fabric: string[];
  links: [number, string][];
  example: string;
  module: string;
  color: string;
  led: number;
}): ComponentDef {
  return espBoard({
    type: o.type,
    name: o.name,
    description: `${o.description} ${fabricNote}`,
    fqbn: o.fqbn,
    clockHz: o.clockHz,
    top: o.mcuTop,
    bottom: ['GND.2', ...o.fabric],
    adc: [],
    uart: [null, null, null],
    i2c: [o.mcuTop.find((p) => typeof p === 'number') as number, o.mcuTop.filter((p) => typeof p === 'number')[1] as number],
    spi: [0, 0, 0],
    leds: [{ gpio: o.led, color: '#4aa3ff', label: `IO${o.led}`, x: 26, y: 30 }],
    hiddenPins: Object.fromEntries(o.links.map(([g]) => [pinId(g), { bit: g }])),
    props: fabricProps(o.example, 10),
    extra: (ctx, part) => {
      const n: N = {};
      for (const f of o.fabric) n[f] = ctx.node(f);
      for (const [g, f] of o.links) n[f] = ctx.node(pinId(g));
      const fab = new FpgaFabric(n, ctx.node('3V3'), String(part.props.logic), [...o.fabric, ...o.links.map(([, f]) => f)], Number(part.props.clock));
      ctx.add(fab);
    },
    usbPin: '5V',
    v3Pin: '3V3',
    color: o.color,
    module: o.module,
    defaultCode: `// Drive fabric pin ${o.links[0][1]} from GPIO${o.links[0][0]} and read the fabric's answer on GPIO${o.links[1][0]}
void setup() {
  Serial.begin(115200);
  pinMode(${o.links[0][0]}, OUTPUT);
  pinMode(${o.links[1][0]}, INPUT);
}

void loop() {
  for (int v = 0; v < 2; v++) {
    digitalWrite(${o.links[0][0]}, v);
    delay(100);
    Serial.printf("sent %d, fabric says %d\\n", v, digitalRead(${o.links[1][0]}));
  }
}
`,
  });
}
export const shrikeFi = fabricEspBoard({
  type: 'vicharak-shrikefi',
  name: 'Vicharak ShrikeFi (ESP32-S3 + FPGA)',
  description: 'ESP32-S3 (Wi-Fi/BLE, 240 MHz, sketches on the simulated ESP32 core) paired with FPGA fabric: fabric pins F0–F7 on the lower header; inside the board GPIO10–GPIO13 reach fabric pins F8–F11.',
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  mcuTop: ['5V', 'GND.1', '3V3', 1, 2, 4, 5, 6, 7, 8, 9, 17, 18, 43, 44],
  fabric: ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'],
  links: [
    [10, 'F8'],
    [11, 'F9'],
    [12, 'F10'],
    [13, 'F11'],
  ],
  example: '# The fabric inverts what GPIO10 sends and hands it back on GPIO11\nF9 = ~F8\nF0 = F1 ^ F2\nF3 <= ~F3 @ CLK',
  module: 'ESP32-S3 + FPGA',
  color: '#263238',
  led: 48,
});
export const eosS3 = fabricEspBoard({
  type: 'quicklogic-eos-s3',
  name: 'QuickLogic Thing Plus EOS S3 (MCU + eFPGA)',
  description: 'SparkFun Feather-style board with QuickLogic’s EOS S3: a Cortex-M4F (80 MHz, Arduino-style sketches on the simulated core) and an embedded FPGA (eFPGA). Fabric pins F0–F7 on the lower header; inside the chip IO_4–IO_7 reach fabric pins F8–F11.',
  fqbn: 'tinkerfox:wasm:eos_s3',
  clockHz: 80e6,
  mcuTop: ['5V', 'GND.1', '3V3', 0, 1, 2, 3, 14, 15, 16, 17, 18, 19],
  fabric: ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'],
  links: [
    [4, 'F8'],
    [5, 'F9'],
    [6, 'F10'],
    [7, 'F11'],
  ],
  example: '# Half adder: sum on F9, carry on F10, from IO_4 (F8) and fabric pin F0\nF9 = F8 ^ F0\nF10 = F8 & F0',
  module: 'EOS S3',
  color: '#c62828',
  led: 21,
});

export const FPGA_BOARDS: ComponentDef[] = [shrikeLite, shrikeFi, eosS3];
