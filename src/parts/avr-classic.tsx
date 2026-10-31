// Classic AVR chips on the AVR emulator: ATmega8 (MiniCore), ATmega16 / ATmega32 (MightyCore, DIP-40) and the
// ATtiny2313A (ATTinyCore). Bare chips for breadboard builds — power them and the clock is assumed.
import type { BoardSpec, ComponentDef, McuPin } from './types';
import { Diode, Resistor } from '../sim/solver';
import { Glow } from './common';
import { Dip, dipPins, dipSize } from './packages';

const BLINK = (who: string, led: number) => `// Blink pin ${led} and print to the Serial Monitor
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

const range = (port: McuPin['port'], bits: number[], adc = false) => Object.fromEntries(bits.map((b) => [`P${port}${b}`, { port, bit: b, ...(adc ? { adc: b } : {}) } as McuPin]));
const BITS8 = [0, 1, 2, 3, 4, 5, 6, 7];

function chip(type: string, name: string, description: string, ids: string[], labels: string[], label: string, board: BoardSpec, power: [string, string]): ComponentDef {
  const n = ids.length;
  return {
    type,
    name,
    category: 'Microcontrollers',
    description,
    ...dipSize(n),
    pins: dipPins(ids, labels).map((p) => ({ ...p, ground: p.id.startsWith('GND') || undefined })),
    internal: ids.filter((id) => id.startsWith('GND')).length > 1 ? [ids.filter((id) => id.startsWith('GND'))] : undefined,
    board,
    electrical(ctx) {
      ctx.add(new Resistor(ctx.node(power[0]), ctx.node(power[1]), 500));
    },
    Render: () => <Dip pins={n} label={label} />,
  };
}

// ── ATmega8A (DIP-28): the Uno's pinout, MiniCore ──────────────────────────
const M8_IDS = ['PC6', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'VCC', 'GND.1', 'PB6', 'PB7', 'PD5', 'PD6', 'PD7', 'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'AVCC', 'AREF', 'GND.2', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5'];
const M8_LABELS = ['RESET', 'D0/RX', 'D1/TX', 'D2/INT0', 'D3/INT1', 'D4', 'VCC', 'GND', 'XTAL1', 'XTAL2', 'D5', 'D6', 'D7', 'D8', 'D9/OC1A', 'D10/OC1B', 'D11/MOSI/OC2', 'D12/MISO', 'D13/SCK', 'AVCC', 'AREF', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4/SDA', 'A5/SCL'];
export const atmega8: ComponentDef = chip(
  'atmega8-dip',
  'ATmega8A (DIP-28)',
  'The Uno chip’s ancestor: 8 KB flash, 1 KB SRAM, same pinout as the ATmega328P, programmed with MiniCore at 16 MHz. Power VCC and AVCC (pins 7, 20), GND on 8 and 22. Sketches use Uno pin numbers (D13 is PB5, A0 is PC0); PWM on D9, D10 and D11 only (Timer0 has no compare unit). Serial on PD0/PD1.',
  M8_IDS,
  M8_LABELS,
  'ATMEGA8A',
  {
    fqbn: 'MiniCore:avr:8:clock=16MHz_external',
    mcu: 'atmega8',
    clockHz: 16e6,
    vcc: 5,
    pins: { ...range('D', BITS8), ...range('B', [0, 1, 2, 3, 4, 5]), ...range('C', [0, 1, 2, 3, 4, 5], true) },
    uart: [{ tx: 'PD1', rx: 'PD0' }],
    i2c: { sda: 'PC4', scl: 'PC5' },
    spi: { mosi: 'PB3', miso: 'PB4', sck: 'PB5' },
    defaultCode: BLINK('ATmega8', 13),
  },
  ['VCC', 'GND.1'],
);

// ── ATmega16 / ATmega32A (DIP-40), MightyCore standard pinout: D0–7 PB, D8–15 PD, D16–23 PC, D24–31 PA (A0–A7) ──
const M16_IDS = [
  ...BITS8.map((b) => `PB${b}`),
  'RESET', 'VCC', 'GND.1', 'XTAL2', 'XTAL1',
  ...BITS8.map((b) => `PD${b}`),
  ...BITS8.map((b) => `PC${b}`),
  'AVCC', 'GND.2', 'AREF',
  ...BITS8.map((b) => `PA${7 - b}`),
];
const M16_LABELS = [
  'D0/T0', 'D1/T1', 'D2/INT2', 'D3/OC0', 'D4/SS', 'D5/MOSI', 'D6/MISO', 'D7/SCK',
  'RESET', 'VCC', 'GND', 'XTAL2', 'XTAL1',
  'D8/RX', 'D9/TX', 'D10/INT0', 'D11/INT1', 'D12/OC1B', 'D13/OC1A', 'D14', 'D15/OC2',
  'D16/SCL', 'D17/SDA', 'D18', 'D19', 'D20', 'D21', 'D22', 'D23',
  'AVCC', 'GND', 'AREF',
  ...BITS8.map((b) => `A${7 - b}/D${31 - b}`),
];
const m16Spec = (mcu: 'atmega16' | 'atmega32', board: string, who: string): BoardSpec => ({
  fqbn: `MightyCore:avr:${board}:clock=16MHz_external`,
  mcu,
  clockHz: 16e6,
  vcc: 5,
  pins: { ...range('B', BITS8), ...range('D', BITS8), ...range('C', BITS8), ...range('A', BITS8, true) },
  uart: [{ tx: 'PD1', rx: 'PD0' }],
  i2c: { sda: 'PC1', scl: 'PC0' },
  spi: { mosi: 'PB5', miso: 'PB6', sck: 'PB7' },
  defaultCode: BLINK(who, 0),
});
const M16_DESC = (flash: string, sram: string) =>
  `40-pin AVR with 32 I/O on ports A–D (${flash} flash, ${sram} SRAM), programmed with MightyCore at 16 MHz. Power VCC (pin 10) and AVCC (30), GND on 11 and 31. Arduino pins follow the MightyCore standard layout: D0–D7 are PB0–PB7 (LED_BUILTIN is D0), D8–D15 PD0–PD7 (Serial on D8/D9), D16–D23 PC0–PC7 (I²C on D16/D17) and A0–A7 are PA0–PA7. PWM on D3, D12, D13 and D15.`;
export const atmega16: ComponentDef = chip('atmega16-dip', 'ATmega16A (DIP-40)', M16_DESC('16 KB', '1 KB'), M16_IDS, M16_LABELS, 'ATMEGA16A', m16Spec('atmega16', '16', 'ATmega16'), ['VCC', 'GND.1']);
export const atmega32: ComponentDef = chip('atmega32-dip', 'ATmega32A (DIP-40)', M16_DESC('32 KB', '2 KB'), M16_IDS, M16_LABELS, 'ATMEGA32A', m16Spec('atmega32', '32', 'ATmega32'), ['VCC', 'GND.1']);

// ── ATtiny2313A (DIP-20), ATTinyCore: D0/D1 PD0/PD1, D2 PA1, D3 PA0, D4–D8 PD2–PD6, D9–D16 PB0–PB7 ──
const T2313_IDS = ['PA2', 'PD0', 'PD1', 'PA1', 'PA0', 'PD2', 'PD3', 'PD4', 'PD5', 'GND', 'PD6', 'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'VCC'];
const T2313_LABELS = ['RESET', 'D0/RX', 'D1/TX', 'D2', 'D3', 'D4/INT0', 'D5/INT1', 'D6', 'D7/OC0B', 'GND', 'D8', 'D9', 'D10', 'D11/OC0A', 'D12/OC1A', 'D13/OC1B', 'D14/DI/SDA', 'D15/DO', 'D16/SCK/SCL', 'VCC'];
export const attiny2313: ComponentDef = chip(
  'attiny2313',
  'ATtiny2313A (DIP-20)',
  '20-pin AVR with a hardware UART (2 KB flash, 128 bytes SRAM, no ADC), programmed with ATTinyCore at 8 MHz (internal oscillator). Power VCC (pin 20), GND (pin 10). Serial on PD0/PD1 (D0/D1); PWM on D7, D11, D12 and D13; LED_BUILTIN is D13 (PB4).',
  T2313_IDS,
  T2313_LABELS,
  'ATTINY2313A',
  {
    fqbn: 'ATTinyCore:avr:attinyx313:chip=2313,clock=8internal',
    mcu: 'attiny2313',
    clockHz: 8e6,
    vcc: 5,
    pins: { ...range('D', [0, 1, 2, 3, 4, 5, 6]), ...range('B', BITS8), ...range('A', [0, 1, 2]) },
    uart: [{ tx: 'PD1', rx: 'PD0' }],
    defaultCode: BLINK('ATtiny2313', 13),
  },
  ['VCC', 'GND'],
);

// ── ATmega128 mini development board (MegaCore 64-pin layout) ─────────────
const ARD128: Record<string, string> = {};
BITS8.forEach((b) => {
  ARD128[`PE${b}`] = `D${b}`;
  ARD128[`PB${b}`] = `D${8 + b}`;
  ARD128[`PD${b}`] = `D${18 + b}`;
  ARD128[`PC${b}`] = `D${28 + b}`;
  ARD128[`PA${b}`] = `D${44 - b}`;
  ARD128[`PF${b}`] = `A${b}`;
});
Object.assign(ARD128, { PG0: 'D26', PG1: 'D27', PG2: 'D36', PG3: 'D16', PG4: 'D17' });
const M128_TOP = ['5V', 'GND.1', ...BITS8.map((b) => `PA${b}`), ...BITS8.map((b) => `PC${b}`), 'PG0', 'PG1', 'PG2', 'PG3', 'PG4', 'AREF'];
const M128_BOTTOM = ['5V.2', 'GND.2', ...['E', 'B', 'D', 'F'].flatMap((p) => BITS8.map((b) => `P${p}${b}`))];
const M128_W = 10 * M128_BOTTOM.length + 20;
const M128_H = 110;
const m128Label = (id: string) => (ARD128[id] ? `${id} ${ARD128[id]}` : id.replace(/\.\d$/, ''));
export const atmega128Board: ComponentDef = {
  type: 'atmega128-board',
  name: 'ATmega128 mini development board',
  category: 'Microcontrollers',
  description:
    '64-pin AVR (128 KB flash, 4 KB SRAM, 53 I/O) on a breakout with every port on headers, programmed with MegaCore at 16 MHz. Arduino pins: D0–D7 PE0–PE7 (Serial on D0/D1), D8–D15 PB0–PB7 (LED on D13 = PB5, SPI on D8–D11), D18–D25 PD0–PD7 (I²C SCL/SDA on D18/D19, Serial1 on D20/D21), D28–D35 PC0–PC7, D37–D44 PA7–PA0, A0–A7 PF0–PF7. Powered from 5 V.',
  pinLabels: false,
  width: M128_W,
  height: M128_H,
  pins: [
    ...M128_TOP.map((id, i) => ({ id, label: m128Label(id), x: 15 + i * 10, y: 8, ground: id.startsWith('GND') || undefined })),
    ...M128_BOTTOM.map((id, i) => ({ id, label: m128Label(id), x: 15 + i * 10, y: M128_H - 8, ground: id.startsWith('GND') || undefined })),
  ],
  internal: [['5V', '5V.2'], ['GND.1', 'GND.2']],
  board: {
    fqbn: 'MegaCore:avr:128:clock=16MHz_external',
    mcu: 'atmega128',
    clockHz: 16e6,
    vcc: 5,
    pins: Object.fromEntries(['A', 'B', 'C', 'D', 'E', 'F'].flatMap((p) => BITS8.map((b) => [`P${p}${b}`, { port: p, bit: b, ...(p === 'F' ? { adc: b } : {}) } as McuPin])).concat([0, 1, 2, 3, 4].map((b) => [`PG${b}`, { port: 'G', bit: b } as McuPin]))),
    uart: [{ tx: 'PE1', rx: 'PE0' }, { tx: 'PD3', rx: 'PD2' }],
    i2c: { sda: 'PD1', scl: 'PD0' },
    spi: { mosi: 'PB2', miso: 'PB3', sck: 'PB1' },
    defaultCode: BLINK('ATmega128', 13),
  },
  electrical(ctx) {
    ctx.add(new Resistor(ctx.node('5V'), ctx.node('GND.1'), 500));
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('PB5'), mid, 1000));
    const led = new Diode(mid, ctx.node('GND.1'), { vf: 1.9 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
  },
  Render: ({ state }) => {
    const on = Math.min(1, (state.ledL ?? 0) / 0.002);
    const cx = M128_W / 2;
    return (
      <g>
        <rect x={0} y={0} width={M128_W} height={M128_H} rx={4} fill="#0d47a1" stroke="#082f6b" />
        {[...M128_TOP.map((id, i) => [id, 15 + i * 10, 8] as const), ...M128_BOTTOM.map((id, i) => [id, 15 + i * 10, M128_H - 8] as const)].map(([id, x, y]) => (
          <g key={id}>
            <rect x={x - 3.5} y={y - 3.5} width={7} height={7} fill="#222" />
            <text x={x} y={y < 50 ? y + 10 : y - 7} fontSize={3.2} fill="#fff" textAnchor="middle" fontFamily="sans-serif" transform={`rotate(-90 ${x} ${y < 50 ? y + 10 : y - 7})`}>
              {m128Label(id)}
            </text>
          </g>
        ))}
        <rect x={cx - 22} y={M128_H / 2 - 22} width={44} height={44} transform={`rotate(45 ${cx} ${M128_H / 2})`} fill="#1e1e1e" />
        <text x={cx} y={M128_H / 2 + 2} fontSize={5} fill="#ddd" textAnchor="middle" fontFamily="sans-serif">
          ATMEGA128
        </text>
        <rect x={M128_W - 40} y={M128_H / 2 - 4} width={8} height={5} fill="#ddd" />
        {on > 0.02 && <Glow cx={M128_W - 36} cy={M128_H / 2 - 1.5} r={7} color="#ff5252" intensity={on} />}
        <text x={M128_W - 36} y={M128_H / 2 + 9} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          D13
        </text>
      </g>
    );
  },
};

export const AVR_CLASSIC_PARTS: ComponentDef[] = [atmega8, atmega16, atmega32, attiny2313, atmega128Board];
