import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';
import { Dip, dipPins, dipSize } from './packages';

const TINY_BLINK = `// Blink pin 1 and print to the Serial Monitor.
// ATtiny85 Serial is software-only: TX is PB0 (pin 0), RX is PB1 (pin 1).
void setup() {
  pinMode(1, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hello from the ATtiny85!");
}

void loop() {
  digitalWrite(1, HIGH);
  delay(500);
  digitalWrite(1, LOW);
  delay(500);
}
`;

/** ATtiny85 GPIO: Arduino pin n is PBn; analog inputs A0–A3 are PB5, PB2, PB4, PB3. */
function tinyPins(prefix: string): Record<string, McuPin> {
  const adc: Record<number, number> = { 5: 0, 2: 1, 4: 2, 3: 3 };
  const pins: Record<string, McuPin> = {};
  for (let i = 0; i < 6; i++) pins[`${prefix}${i}`] = { port: 'B', bit: i, adc: adc[i] };
  return pins;
}

const tinySpec = (fqbn: string, clockHz: number, prefix: string): BoardSpec => ({
  fqbn,
  mcu: 'attiny85',
  clockHz,
  vcc: 5,
  pins: tinyPins(prefix),
  defaultCode: TINY_BLINK,
});

// ── Bare ATtiny85 (DIP-8) ──────────────────────────────────────────────────
const dipIds = ['PB5', 'PB3', 'PB4', 'GND', 'PB0', 'PB1', 'PB2', 'VCC'];
const dipLabels = ['PB5/A0/RST', 'PB3/A3', 'PB4/A2', 'GND', 'PB0/SDA/TX', 'PB1/MISO', 'PB2/A1/SCL', 'VCC'];
const attinyDipPins: PinDef[] = dipPins(dipIds, dipLabels).map((p) => ({ ...p, ground: p.id === 'GND' || undefined }));

export const attiny85: ComponentDef = {
  type: 'attiny85',
  name: 'ATtiny85 (DIP-8)',
  category: 'Microcontrollers',
  description:
    '8-pin AVR at 8 MHz (internal oscillator), programmed with ATTinyCore. Wire VCC (pin 8) to 5 V and GND (pin 4). Serial is software-only and half duplex: it sends on PB0 and receives on PB1 (the analog comparator catches each start bit; nothing arrives while it is sending).',
  ...dipSize(8),
  pins: attinyDipPins,
  board: tinySpec('ATTinyCore:avr:attinyx5:chip=85,clock=8internal', 8e6, 'PB'),
  Render: () => <Dip pins={8} label="ATTINY85" />,
};

// ── Digispark (ATtiny85 USB board) ─────────────────────────────────────────
const sparkIds = ['P5', 'P4', 'P3', 'P2', 'P1', 'P0'];
const digisparkPins: PinDef[] = [
  ...sparkIds.map((id, i) => ({ id, label: id, x: 20 + i * 10, y: 72 })),
  { id: 'VIN', label: 'VIN', x: 20, y: 8 },
  { id: 'GND', label: 'GND', x: 30, y: 8, ground: true },
  { id: '5V', label: '5V', x: 40, y: 8 },
];

export const digispark: ComponentDef = {
  type: 'digispark',
  name: 'Digispark ATtiny85 USB',
  category: 'Microcontrollers',
  description:
    'Tiny ATtiny85 board, powered here from its USB plug (or VIN through the 78M05). LED on P1; P3 has the USB 1.5 kΩ pull-up. Runs at 16 MHz; Serial sends on P0 and receives on P1 (software, half duplex).',
  pinLabels: false,
  width: 90,
  height: 80,
  pins: digisparkPins,
  board: tinySpec('ATTinyCore:avr:attinyx5micr:sketchclock=16pll', 16e6, 'P'),
  electrical(ctx) {
    ctx.add(new VoltageSource(ctx.node('5V'), -1, 5, 0.1));
    ctx.add(new Regulator(ctx.node('VIN'), -1, ctx.node('5V'), 5, 1.5, 0));
    ctx.add(new Resistor(ctx.node('P3'), ctx.node('5V'), 1500));
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('P1'), mid, 1000));
    const led = new Diode(mid, -1, { vf: 1.9 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
  },
  Render: ({ state }) => {
    const on = Math.min(1, (state.ledL ?? 0) / 0.002);
    return (
      <g>
        <rect x={0} y={0} width={90} height={80} rx={3} fill="#1d4f91" stroke="#123565" />
        <rect x={-14} y={22} width={24} height={36} fill="#d8dadd" stroke="#8a8f96" />
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={-12} y={27 + i * 8} width={16} height={3} fill="#c9a74a" />
        ))}
        <rect x={42} y={28} width={22} height={22} rx={1} fill="#202020" />
        <text x={53} y={41} fontSize={3.5} fill="#bbb" textAnchor="middle" fontFamily="monospace">
          TINY85
        </text>
        {digisparkPins.map((p) => (
          <g key={p.id}>
            <circle cx={p.x} cy={p.y} r={3.4} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
            <circle cx={p.x} cy={p.y} r={1.5} fill="#1a1a1a" />
            <text x={p.x} y={p.y < 40 ? p.y + 10 : p.y - 6} fontSize={4.2} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              {p.label}
            </text>
          </g>
        ))}
        {on > 0.02 && <Glow cx={76} cy={30} r={8} color="#ff5b5b" intensity={on} />}
        <rect x={73} y={28} width={6} height={4} fill={on > 0.02 ? '#ff5b5b' : '#e8e2c8'} opacity={0.5 + on * 0.5} />
        <text x={76} y={38} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          LED
        </text>
      </g>
    );
  },
};
