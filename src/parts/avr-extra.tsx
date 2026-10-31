// More ATmega328P targets on the AVR emulator: the bare DIP-28 chip and the LilyPad wearable board.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Glow } from './common';
import { Dip, dipPins, dipSize } from './packages';

const BLINK = (who: string, led: string) => `// Blink ${led} and print to the Serial Monitor
void setup() {
  pinMode(${led}, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hello from the ${who}!");
}

void loop() {
  digitalWrite(${led}, HIGH);
  delay(500);
  digitalWrite(${led}, LOW);
  delay(500);
}
`;

// ── Bare ATmega328P (DIP-28) ───────────────────────────────────────────────
const DIP_IDS = ['PC6', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'VCC', 'GND.1', 'PB6', 'PB7', 'PD5', 'PD6', 'PD7', 'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'AVCC', 'AREF', 'GND.2', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5'];
const DIP_LABELS = ['RESET', 'D0/RX', 'D1/TX', 'D2', 'D3', 'D4', 'VCC', 'GND', 'XTAL1', 'XTAL2', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11/MOSI', 'D12/MISO', 'D13/SCK', 'AVCC', 'AREF', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4/SDA', 'A5/SCL'];
const dipMcuPins: Record<string, McuPin> = {};
for (let i = 0; i < 8; i++) dipMcuPins[`PD${i}`] = { port: 'D', bit: i };
for (let i = 0; i < 6; i++) dipMcuPins[`PB${i}`] = { port: 'B', bit: i };
for (let i = 0; i < 6; i++) dipMcuPins[`PC${i}`] = { port: 'C', bit: i, adc: i };

export const atmega328pDip: ComponentDef = {
  type: 'atmega328p-dip',
  name: 'ATmega328P (DIP-28, Arduino bootloader)',
  category: 'Microcontrollers',
  description:
    'The bare Arduino Uno chip for breadboard builds: power VCC and AVCC (pins 7, 20) from 5 V, GND on pins 8 and 22, keep RESET (pin 1) high with 10 kΩ and fit a 16 MHz crystal on XTAL1/XTAL2 (the clock is assumed). Sketches use Uno pin numbers: D13 is PB5 (pin 19), A0 is PC0 (pin 23). Serial is on PD0/PD1.',
  ...dipSize(28),
  pins: dipPins(DIP_IDS, DIP_LABELS).map((p) => ({ ...p, ground: p.id.startsWith('GND') || undefined })),
  internal: [['GND.1', 'GND.2']],
  board: {
    fqbn: 'arduino:avr:uno',
    mcu: 'atmega328p',
    clockHz: 16e6,
    vcc: 5,
    pins: dipMcuPins,
    uart: [{ tx: 'PD1', rx: 'PD0' }],
    i2c: { sda: 'PC4', scl: 'PC5' },
    spi: { mosi: 'PB3', miso: 'PB4', sck: 'PB5' },
    defaultCode: BLINK('ATmega328P', '13'),
  },
  electrical(ctx) {
    ctx.add(new Resistor(ctx.node('VCC'), ctx.node('GND.1'), 500));
  },
  Render: () => <Dip pins={28} label="ATMEGA328P" />,
};

// ── LilyPad Arduino (ATmega328P, 8 MHz) ────────────────────────────────────
const PETALS = ['+', '-', '2', '3', '5', '6', '9', '10', '11', '12', '13', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
const R = 52;
const C = 60;
const lilyPins: PinDef[] = PETALS.map((id, i) => {
  const a = (i / PETALS.length) * 2 * Math.PI - Math.PI / 2;
  return { id, label: id, x: Math.round(C + R * Math.cos(a)), y: Math.round(C + R * Math.sin(a)), ground: id === '-' || undefined };
});
const lilyMcuPins: Record<string, McuPin> = {};
for (const d of [2, 3, 5, 6]) lilyMcuPins[`${d}`] = { port: 'D', bit: d };
for (const d of [9, 10, 11, 12, 13]) lilyMcuPins[`${d}`] = { port: 'B', bit: d - 8 };
for (let i = 0; i < 6; i++) lilyMcuPins[`A${i}`] = { port: 'C', bit: i, adc: i };
lilyMcuPins['0'] = { port: 'D', bit: 0 };
lilyMcuPins['1'] = { port: 'D', bit: 1 };
const lilySpec: BoardSpec = {
  fqbn: 'arduino:avr:lilypad:cpu=atmega328',
  mcu: 'atmega328p',
  clockHz: 8e6,
  vcc: 3.3,
  pins: lilyMcuPins,
  uart: [{ tx: '1', rx: '0' }],
  i2c: { sda: 'A4', scl: 'A5' },
  spi: { mosi: '11', miso: '12', sck: '13' },
  defaultCode: BLINK('LilyPad', '13'),
};

export const lilypad: ComponentDef = {
  type: 'arduino-lilypad',
  name: 'Arduino LilyPad (ATmega328P)',
  category: 'Microcontrollers',
  description:
    'Round wearable board for sewn circuits: ATmega328P at 8 MHz, run from a 3.3–3.7 V cell on the + / − petals (supplied here from its FTDI programming header). Sew-tab petals D2–D13 and A0–A5; LED on D13. Uses the Uno pin numbers; Serial via the FTDI header.',
  pinLabels: false,
  width: 120,
  height: 120,
  pins: lilyPins,
  board: lilySpec,
  electrical(ctx) {
    ctx.add(new VoltageSource(ctx.node('+'), -1, 3.3, 0.2));
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('13'), mid, 330));
    const led = new Diode(mid, -1, { vf: 1.9 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
  },
  Render: ({ state }) => {
    const on = Math.min(1, (state.ledL ?? 0) / 0.002);
    return (
      <g>
        <circle cx={C} cy={C} r={58} fill="#6a1b9a" stroke="#38006b" />
        <circle cx={C} cy={C} r={34} fill="#7b1fa2" />
        <rect x={C - 11} y={C - 11} width={22} height={22} transform={`rotate(45 ${C} ${C})`} fill="#1e1e1e" />
        <text x={C} y={C + 24} fontSize={6} fill="#fff" textAnchor="middle" fontFamily="sans-serif" fontWeight="bold">
          LilyPad
        </text>
        {lilyPins.map((p) => (
          <g key={p.id}>
            <circle cx={p.x} cy={p.y} r={5} fill="#d7d7d7" stroke="#9e9e9e" />
            <circle cx={p.x} cy={p.y} r={2.4} fill="#4a148c" />
            <text x={C + (p.x - C) * 0.72} y={C + (p.y - C) * 0.72 + 2} fontSize={4.4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              {p.label}
            </text>
          </g>
        ))}
        {on > 0.02 && <Glow cx={C + 14} cy={C - 14} r={8} color="#7dff6a" intensity={on} />}
        <rect x={C + 11} y={C - 16} width={6} height={4} fill={on > 0.02 ? '#7dff6a' : '#e8e2c8'} opacity={0.5 + on * 0.5} />
      </g>
    );
  },
};

export const AVR_EXTRA: ComponentDef[] = [atmega328pDip, lilypad];
