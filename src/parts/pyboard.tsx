// MicroPython Pyboard PYB1.1 (STM32F405): Python on the simulator's Python runtime with the pyb and machine
// modules — X/Y pins, four LEDs, the USR switch and the MMA7660 accelerometer on I²C (X9/X10).
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Glow } from './common';
import { interactive } from './modules/sensors';
import { range } from './modules/sensors-i2c';
import { Regs } from './modules/sensors-i2c3';

const X = [...Array.from({ length: 12 }, (_, i) => `X${i + 1}`), ...Array.from({ length: 6 }, (_, i) => `X${i + 17}`)];
const Y = Array.from({ length: 12 }, (_, i) => `Y${i + 1}`);
const TOP = [...X, 'VIN', 'GND.1'];
const BOTTOM = [...Y, '3V3', 'GND.2', 'RST'];
const W = 20 + 10 * TOP.length;
const H = 110;
const ADC = new Set(['X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'X8', 'X11', 'X12', 'X19', 'X20', 'X21', 'X22', 'Y11', 'Y12']);
const gpioOf = (id: string) => (id.startsWith('X') ? Number(id.slice(1)) - 1 : 31 + Number(id.slice(1)));

const pins: PinDef[] = [
  ...TOP.map((id, i) => ({ id, label: id.replace(/\.\d$/, ''), x: 15 + i * 10, y: 8, ground: id.startsWith('GND') || undefined })),
  ...BOTTOM.map((id, i) => ({ id, label: id.replace(/\.\d$/, ''), x: 15 + i * 10, y: H - 8, ground: id.startsWith('GND') || undefined })),
];
const mcuPins: Record<string, McuPin> = {};
for (const id of [...X, ...Y]) mcuPins[id] = { bit: gpioOf(id), adc: ADC.has(id) ? gpioOf(id) : undefined };
const LEDS = [
  ['LED1', '#ff3b2f', 'red'],
  ['LED2', '#3dff6a', 'green'],
  ['LED3', '#ffd54f', 'yellow'],
  ['LED4', '#4aa8ff', 'blue'],
] as const;
LEDS.forEach(([id], i) => (mcuPins[id] = { bit: 60 + i }));
mcuPins.USR = { bit: 64 };

const spec: BoardSpec = {
  fqbn: 'python:pyboard',
  mcu: 'rpi',
  language: 'python',
  clockHz: 168e6,
  vcc: 3.3,
  pins: mcuPins,
  // REPL on the Serial Monitor; UART(1) on X9/X10, UART(2) on X3/X4.
  uart: [null, { tx: 'X9', rx: 'X10' }, { tx: 'X3', rx: 'X4' }],
  i2c: { sda: 'X10', scl: 'X9' },
  spi: { mosi: 'X8', miso: 'X7', sck: 'X6' },
  defaultCode: `# Blink the four LEDs and show the accelerometer; press USR to stop
import pyb

leds = [pyb.LED(i) for i in range(1, 5)]
accel = pyb.Accel()
sw = pyb.Switch()
print("Hello from the Pyboard!")

n = 0
while not sw():
    leds[n % 4].toggle()
    print("tilt x=%d y=%d z=%d" % (accel.x(), accel.y(), accel.z()))
    n += 1
    pyb.delay(250)
print("USR pressed")
`,
};

/** MMA7660FC: 6-bit X/Y/Z (≈ 21.3 counts per g) at 0x00–0x02, TILT at 0x03, MODE at 0x07. */
class Mma7660 extends Regs {
  constructor(
    n: Record<string, number>,
    vcc: number,
    readonly g: [number, number, number],
  ) {
    super(n, vcc, -1, 0x4c);
  }
  protected beforeRead() {
    this.g.forEach((v, i) => (this.regs[i] = Math.round(Math.max(-1.5, Math.min(1.45, v)) * 21.33) & 0x3f));
    // TILT: front/back (bits 6–5) and left/right (bits 4–2) from the dominant axes.
    const [x, , z] = this.g;
    this.regs[3] = (z >= 0 ? 0x01 : 0x02) | (x > 0.3 ? 0x04 : x < -0.3 ? 0x08 : 0);
  }
}

export const pyboard: ComponentDef = {
  type: 'pyboard-v11',
  name: 'MicroPython Pyboard PYB1.1 (STM32F405)',
  category: 'Microcontrollers',
  description:
    'The original MicroPython board: write Python with the pyb module (pyb.LED(1–4), pyb.Switch(), pyb.Pin("X1"), pyb.ADC, pyb.DAC on X5/X6, pyb.Timer callbacks and PWM channels, pyb.UART(1/2), pyb.I2C(1), pyb.SPI(1), pyb.Accel(), pyb.delay/millis) or machine (Pin, ADC, PWM, I2C, SPI, UART, Timer) and utime. LEDs: red, green, yellow, blue (LED 4 dims with intensity()); the USR switch reads True while pressed; the MMA7660 accelerometer sits on I2C(1) (X9 SCL, X10 SDA) — tilt it in the inspector. 3.3 V logic.',
  pinLabels: false,
  width: W,
  height: H,
  pins,
  internal: [['GND.1', 'GND.2']],
  board: spec,
  props: {
    usr: { type: 'boolean', label: 'USR switch pressed', default: false },
    tiltX: range('Tilt x', 0, -1.5, 1.5, 0.05, 'g'),
    tiltY: range('Tilt y', 0, -1.5, 1.5, 0.05, 'g'),
  },
  electrical(ctx, part) {
    // USB powers the board: VIN at 5 V, the regulator makes 3.3 V.
    const v3 = ctx.node('3V3');
    ctx.add(new VoltageSource(ctx.node('VIN'), -1, 5, 0.1));
    ctx.add(new VoltageSource(v3, -1, 3.3, 0.05));
    LEDS.forEach(([id], i) => {
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node(id), mid, 330));
      const d = new Diode(mid, -1, { vf: 1.9 });
      ctx.add(d);
      ctx.probe(`led${i}`, (v) => d.current(v));
    });
    const usr = ctx.node('USR');
    ctx.add(new Resistor(usr, v3, 10_000));
    if (part.props.usr) ctx.add(new Resistor(usr, -1, 100));
    const z = Math.sqrt(Math.max(0, 1 - part.props.tiltX ** 2 - part.props.tiltY ** 2));
    ctx.add(new Mma7660({ SDA: ctx.node('X10'), SCL: ctx.node('X9') }, v3, [part.props.tiltX, part.props.tiltY, z]));
  },
  Render: ({ part, state, running, setProp }) => (
    <g>
      <rect x={5} y={0} width={W - 10} height={H} rx={4} fill="#1a237e" stroke="#0d1240" />
      <rect x={-4} y={H / 2 - 9} width={16} height={18} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={W / 2 - 22} y={H / 2 - 18} width={36} height={36} fill="#1e1e1e" />
      <text x={W / 2 - 4} y={H / 2 + 2} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
        STM32F405
      </text>
      <text x={W / 2 + 60} y={H / 2 - 18} fontSize={7} fill="#fff" textAnchor="middle" fontFamily="sans-serif" fontWeight="bold">
        MicroPython
      </text>
      {LEDS.map(([id, color], i) => {
        const on = Math.min(1, (state[`led${i}`] ?? 0) / 0.002);
        const x = W / 2 + 36 + i * 12;
        return (
          <g key={id}>
            {on > 0.03 && <Glow cx={x} cy={H / 2} r={7} color={color} intensity={on} />}
            <rect x={x - 3} y={H / 2 - 2} width={6} height={4} fill={on > 0.03 ? color : '#e8e2c8'} />
          </g>
        );
      })}
      <g {...interactive(running)} onPointerDown={(e) => { if (!running) return; e.stopPropagation(); setProp('usr', true); }} onPointerUp={() => running && setProp('usr', false)}>
        <rect x={30} y={H / 2 + 8} width={14} height={14} rx={1} fill="#9e9e9e" stroke="#555" />
        <circle cx={37} cy={H / 2 + 15} r={4} fill="#212121" opacity={part.props.usr ? 0.55 : 1} />
        <text x={37} y={H / 2 + 30} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          USR
        </text>
      </g>
      {pins.map((p) => (
        <g key={p.id}>
          <circle cx={p.x} cy={p.y} r={3.2} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
          <circle cx={p.x} cy={p.y} r={1.3} fill="#1a1a1a" />
          <text x={p.x} y={p.y < H / 2 ? p.y + 9 : p.y - 6} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
            {p.label}
          </text>
        </g>
      ))}
    </g>
  ),
};
