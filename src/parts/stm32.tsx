// STM32 "pill" boards on the API-level WebAssembly core, with STM32duino-style pin names
// (PA0…PC15). GPIO numbers: PA0–PA15 → 0–15, PB0–PB15 → 16–31, PC13–PC15 → 45–47.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';

const gpio = (name: string) => {
  const port = name[1];
  const n = Number(name.slice(2));
  return port === 'A' ? n : port === 'B' ? 16 + n : 32 + n;
};
const ADC = ['PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1'];

const STM32_BLINK = `// Blink the green LED on PC13 (lit when LOW) and print to the Serial Monitor
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  Serial.println("Hello from the STM32!");
}

void loop() {
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
}
`;

interface Pill {
  type: string;
  name: string;
  description: string;
  fqbn: string;
  clockHz: number;
  top: string[];
  bottom: string[];
  color: string;
  chip: string;
  /** Pull-up push button on PA0 (Black Pill KEY). */
  key?: boolean;
}

function pill(p: Pill): ComponentDef {
  const n = Math.max(p.top.length, p.bottom.length);
  const width = 30 + n * 10 + 10;
  const height = 90;
  const pins: PinDef[] = [
    ...p.top.map((id, i) => ({ id, x: 30 + i * 10, y: 8 })),
    ...p.bottom.map((id, i) => ({ id, x: 30 + i * 10, y: 82 })),
  ].map((pin) => ({ ...pin, label: pin.id.replace(/\.\d$/, '').replace(/^P([ABC]\d+)$/, '$1'), ground: pin.id.startsWith('GND') || undefined }));
  const mcuPins: Record<string, McuPin> = {};
  for (const pin of pins) if (/^P[ABC]\d+$/.test(pin.id)) mcuPins[pin.id] = { bit: gpio(pin.id), adc: ADC.includes(pin.id) ? gpio(pin.id) : undefined };
  mcuPins.PC13 ??= { bit: gpio('PC13') };
  const grounds = pins.filter((pin) => pin.ground).map((pin) => pin.id);
  const v3 = pins.find((pin) => pin.id.startsWith('3V3'))!.id;
  const spec: BoardSpec = {
    fqbn: p.fqbn,
    mcu: 'stm32',
    clockHz: p.clockHz,
    vcc: 3.3,
    pins: mcuPins,
    // Serial is the Serial Monitor (USART1 on PA9/PA10 on the real board); Serial1/Serial2 on pins.
    uart: [null, { tx: 'PA9', rx: 'PA10' }, { tx: 'PA2', rx: 'PA3' }],
    i2c: { sda: 'PB7', scl: 'PB6' },
    spi: { mosi: 'PA7', miso: 'PA6', sck: 'PA5' },
    defaultCode: STM32_BLINK,
  };
  return {
    type: p.type,
    name: p.name,
    category: 'Microcontrollers',
    description: p.description,
    pinLabels: false,
    width,
    height,
    pins,
    internal: grounds.length > 1 ? [grounds] : undefined,
    board: spec,
    electrical(ctx) {
      // USB 5 V; the regulator makes 3.3 V. The PC13 LED is wired from 3.3 V (active low).
      ctx.add(new VoltageSource(ctx.node('5V'), -1, 5, 0.3));
      ctx.add(new Regulator(ctx.node('5V'), -1, ctx.node(v3), 3.3, 1.1, 0.005));
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node(v3), mid, 1000));
      const led = new Diode(mid, ctx.node('PC13'), { vf: 2.1 });
      ctx.add(led);
      ctx.probe('ledL', (v) => led.current(v));
      if (p.key) ctx.add(new Resistor(ctx.node(v3), ctx.node('PA0'), 10_000));
    },
    Render: ({ state }) => {
      const on = Math.min(1, (state.ledL ?? 0) / 0.0008);
      return (
        <g>
          <rect x={6} y={0} width={width - 6} height={height} rx={3} fill={p.color} stroke="#0d1b33" />
          <rect x={-8} y={33} width={20} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
          <rect x={width / 2 - 10} y={30} width={30} height={30} transform={`rotate(45 ${width / 2 + 5} 45)`} fill="#1e1e1e" />
          <text x={width / 2 + 5} y={47} fontSize={4} fill="#bbb" textAnchor="middle" fontFamily="monospace">
            {p.chip}
          </text>
          {pins.map((pin) => (
            <g key={pin.id}>
              <circle cx={pin.x} cy={pin.y} r={3.3} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
              <circle cx={pin.x} cy={pin.y} r={1.4} fill="#1a1a1a" />
              <text x={pin.x} y={pin.y < 40 ? pin.y + 10 : pin.y - 7} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                {pin.label}
              </text>
            </g>
          ))}
          {on > 0.02 && <Glow cx={28} cy={40} r={8} color="#7dff6a" intensity={on} />}
          <rect x={25} y={38} width={6} height={4} fill={on > 0.02 ? '#7dff6a' : '#e8e2c8'} opacity={0.5 + on * 0.5} />
          <text x={28} y={50} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
            PC13
          </text>
          <text x={width - 30} y={50} fontSize={6} fill="#fff" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">
            {p.name.includes('Black') ? 'Black Pill' : 'Blue Pill'}
          </text>
        </g>
      );
    },
  };
}

export const bluePill = pill({
  type: 'stm32-bluepill',
  name: 'STM32 Blue Pill (F103C8)',
  description:
    'STM32F103C8 Cortex-M3 at 72 MHz, 3.3 V logic. Use STM32duino pin names (PA0, PB7, PC13…). LED on PC13 (lit when LOW); I²C on PB7/PB6, SPI on PA5–PA7, Serial1 on PA9/PA10, Serial2 on PA2/PA3.',
  fqbn: 'tinkerfox:wasm:bluepill',
  clockHz: 72e6,
  top: ['PB12', 'PB13', 'PB14', 'PB15', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA15', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', '5V', 'GND.1', '3V3.1'],
  bottom: ['VBAT', 'PC13', 'PC14', 'PC15', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB10', 'PB11', 'RST', '3V3.2', 'GND.2', 'GND.3'],
  color: '#1f4e9c',
  chip: 'STM32F103',
});

export const blackPill = pill({
  type: 'stm32-blackpill-f411',
  name: 'STM32 Black Pill (F411CE)',
  description:
    'WeAct STM32F411CE Cortex-M4 at 100 MHz, 3.3 V logic. STM32duino pin names; LED on PC13 (lit when LOW), KEY button on PA0. I²C on PB7/PB6, SPI on PA5–PA7, Serial1 on PA9/PA10.',
  fqbn: 'tinkerfox:wasm:blackpill_f411',
  clockHz: 100e6,
  top: ['PB12', 'PB13', 'PB14', 'PB15', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA15', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', '5V', 'GND.1', '3V3.1'],
  bottom: ['VBAT', 'PC13', 'PC14', 'PC15', 'RST', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB2', 'PB10', '3V3.2', 'GND.2', 'GND.3'],
  color: '#1c1c1c',
  chip: 'STM32F411',
  key: true,
});

export const STM32_BOARDS = [bluePill, blackPill];
