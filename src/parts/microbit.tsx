// BBC micro:bit V2 (nRF52833) on the WebAssembly core: edge-connector pins P0–P20, the 5×5 LED matrix
// (Adafruit_Microbit), buttons A/B, the touch logo, the speaker and the LSM303AGR accelerometer.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Glow } from './common';
import { interactive } from './modules/sensors';
import { range } from './modules/sensors-i2c';
import { LIS3DH } from './modules/sensors-i2c3';

const W = 240;
const H = 180;
const EDGE = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '19', '20', '3V', 'GND'];
const BIG = new Set(['0', '1', '2', '3V', 'GND']);
const pins: PinDef[] = EDGE.map((id, i) => ({ id, label: BIG.has(id) ? id : `P${id}`, x: 20 + i * 10, y: H, ground: id === 'GND' || undefined }));
const ADC = ['0', '1', '2', '3', '4', '10'];

const mcuPins: Record<string, McuPin> = {};
for (const id of EDGE) if (/^\d+$/.test(id)) mcuPins[id] = { bit: Number(id), adc: ADC.includes(id) ? Number(id) : undefined };
// On-board extras (no edge pads): touch logo, speaker, microphone, and the matrix LEDs.
for (const [id, bit] of [['LOGO', 26], ['SPK', 27], ['MIC', 29]] as const) mcuPins[id] = { bit, adc: id === 'MIC' ? bit : undefined };
for (let i = 0; i < 25; i++) mcuPins[`M${i}`] = { bit: 100 + i };

const spec: BoardSpec = {
  fqbn: 'tinkerfox:wasm:microbit_v2',
  mcu: 'esp32',
  clockHz: 64e6,
  vcc: 3.3,
  pins: mcuPins,
  uart: [null],
  i2c: { sda: '20', scl: '19' },
  spi: { mosi: '15', miso: '14', sck: '13' },
  defaultCode: `// Show a heart, then scroll a greeting; button A toggles the heart
#include <Adafruit_Microbit.h>
Adafruit_Microbit_Matrix matrix;

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_A, INPUT);
  matrix.begin();
  matrix.scrollText("Hello", 60);
  Serial.println("Hello from the micro:bit!");
}

void loop() {
  if (digitalRead(BUTTON_A) == LOW) matrix.show(matrix.HEART);
  else matrix.show(matrix.EMPTYHEART);
  delay(50);
}
`,
};

const BUTTONS = [
  { key: 'btnA', label: 'A', pin: '5', x: 22 },
  { key: 'btnB', label: 'B', pin: '11', x: W - 22 },
] as const;

export const microbitV2: ComponentDef = {
  type: 'bbc-microbit-v2',
  name: 'BBC micro:bit V2 (nRF52833)',
  category: 'Microcontrollers',
  description:
    'The classroom board: nRF52833 at 64 MHz, 3.3 V, with a 5×5 red LED matrix (Adafruit_Microbit: show bitmaps, print and scrollText), buttons A and B (BUTTON_A = 5, BUTTON_B = 11, LOW when pressed), the touch logo (pin 26, LOW when touched), a speaker on pin 27 (tone) and a microphone level on analog pin 29. The LSM303AGR accelerometer answers on I²C 0x19 (Adafruit LIS3DH or LSM303 libraries) — tilt it with the sliders. Edge pins P0–P20 use their connector numbers; analog on 0–4 and 10, I²C on 19/20, SPI on 13–15. BLE and the magnetometer are not modelled.',
  pinLabels: false,
  width: W,
  height: H,
  pins,
  board: spec,
  props: {
    btnA: { type: 'boolean', label: 'Button A pressed', default: false },
    btnB: { type: 'boolean', label: 'Button B pressed', default: false },
    logo: { type: 'boolean', label: 'Logo touched', default: false },
    tiltX: range('Tilt left/right (x)', 0, -1, 1, 0.05, 'g'),
    tiltY: range('Tilt forward/back (y)', 0, -1, 1, 0.05, 'g'),
    sound: range('Sound level at the microphone', 40, 30, 110, 1, 'dB'),
  },
  electrical(ctx, part) {
    const v3 = ctx.node('3V');
    ctx.add(new VoltageSource(v3, -1, 3.3, 0.1));
    for (let i = 0; i < 25; i++) {
      const mid = ctx.internal();
      const d = new Diode(mid, -1, { vf: 1.8 });
      ctx.add(new Resistor(ctx.node(`M${i}`), mid, 220));
      ctx.add(d);
      ctx.probe(`m${i}`, (v) => d.current(v));
    }
    for (const b of BUTTONS) {
      const pin = ctx.node(b.pin);
      ctx.add(new Resistor(pin, v3, 10_000));
      if (part.props[b.key]) ctx.add(new Resistor(pin, -1, 100));
    }
    const logo = ctx.node('LOGO');
    ctx.add(new Resistor(logo, v3, 100_000));
    if (part.props.logo) ctx.add(new Resistor(logo, -1, 1000));
    // Speaker: an 8 Ω-ish load behind the driver transistor; the probe follows the drive.
    const spk = ctx.node('SPK');
    ctx.add(new Resistor(spk, -1, 1000));
    ctx.probe('spk', (v) => v[spk] ?? 0);
    // Microphone envelope: 0.4 V at 30 dB up to 3 V at 110 dB.
    ctx.add(new VoltageSource(ctx.node('MIC'), -1, 0.4 + ((Math.min(110, Math.max(30, part.props.sound)) - 30) / 80) * 2.6, 1000));
    const g: [number, number, number] = [part.props.tiltX, part.props.tiltY, Math.sqrt(Math.max(0, 1 - part.props.tiltX ** 2 - part.props.tiltY ** 2))];
    ctx.add(new LIS3DH({ SDA: ctx.node('20'), SCL: ctx.node('19') }, v3, -1, 0x19, g));
  },
  Render: ({ part, state, running, setProp }) => {
    const press = (key: string, on: boolean) => running && setProp(key, on);
    const spk = Math.abs(state.spk ?? 0) > 0.5;
    return (
      <g>
        <rect x={0} y={0} width={W} height={H - 4} rx={10} fill="#1b1b1b" stroke="#000" />
        {/* Touch logo */}
        <g {...interactive(running)} onPointerDown={(e) => { e.stopPropagation(); press('logo', true); }} onPointerUp={() => press('logo', false)}>
          <rect x={W / 2 - 14} y={10} width={28} height={12} rx={6} fill="none" stroke={part.props.logo ? '#ffd54f' : '#c9a227'} strokeWidth={2.4} />
          <circle cx={W / 2 - 6} cy={16} r={2} fill="#c9a227" />
          <circle cx={W / 2 + 6} cy={16} r={2} fill="#c9a227" />
        </g>
        {/* LED matrix */}
        {Array.from({ length: 25 }, (_, i) => {
          const on = Math.min(1, (state[`m${i}`] ?? 0) / 0.004);
          const x = W / 2 - 40 + (i % 5) * 20;
          const y = 40 + Math.floor(i / 5) * 20;
          return (
            <g key={i}>
              {on > 0.05 && <Glow cx={x + 2} cy={y + 4} r={8} color="#ff2a1a" intensity={on} />}
              <rect x={x} y={y} width={4} height={8} rx={1} fill={on > 0.05 ? '#ff3b2f' : '#4a1c1c'} />
            </g>
          );
        })}
        {BUTTONS.map((b) => (
          <g key={b.key} {...interactive(running)} onPointerDown={(e) => { e.stopPropagation(); press(b.key, true); }} onPointerUp={() => press(b.key, false)}>
            <rect x={b.x - 11} y={72} width={22} height={22} rx={2} fill="#9e9e9e" stroke="#555" />
            <circle cx={b.x} cy={83} r={7} fill="#212121" opacity={part.props[b.key] ? 0.55 : 1} />
            <text x={b.x} y={106} fontSize={8} fill="#fff" textAnchor="middle" fontFamily="sans-serif" fontWeight="bold">
              {b.label}
            </text>
          </g>
        ))}
        <text x={W / 2} y={152} fontSize={7} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
          micro:bit {spk ? '♪' : ''}
        </text>
        {/* Edge connector */}
        <rect x={10} y={H - 14} width={W - 20} height={10} fill="#3a3a3a" />
        {pins.map((p) => (
          <g key={p.id}>
            <rect x={p.x - (BIG.has(p.id) ? 4.5 : 3)} y={H - 14} width={BIG.has(p.id) ? 9 : 6} height={10} fill="#d4af37" />
            <text x={p.x} y={H - 18} fontSize={BIG.has(p.id) ? 5 : 3.4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              {p.label}
            </text>
          </g>
        ))}
      </g>
    );
  },
};

export const MICROBIT_PARTS: ComponentDef[] = [microbitV2];
