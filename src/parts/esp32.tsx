import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';

const ESP32_BLINK = `// Blink the DevKit's blue LED (GPIO2) and print to the Serial Monitor
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  Serial.println("Hello from the ESP32!");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  Serial.printf("millis = %lu\\n", millis());
}
`;

/** Header pin → GPIO number. */
const GPIO: Record<string, number> = {
  VP: 36, VN: 39, D34: 34, D35: 35, D32: 32, D33: 33, D25: 25, D26: 26, D27: 27, D14: 14, D12: 12, D13: 13,
  D15: 15, D2: 2, D4: 4, RX2: 16, TX2: 17, D5: 5, D18: 18, D19: 19, D21: 21, RX0: 3, TX0: 1, D22: 22, D23: 23,
};
/** GPIOs wired to an ADC (ADC1: 32–39, ADC2: 0, 2, 4, 12–15, 25–27). */
const ADC = new Set([32, 33, 34, 35, 36, 39, 0, 2, 4, 12, 13, 14, 15, 25, 26, 27]);

function esp32Pins(): Record<string, McuPin> {
  const pins: Record<string, McuPin> = {};
  for (const [id, gpio] of Object.entries(GPIO)) pins[id] = { bit: gpio, adc: ADC.has(gpio) ? gpio : undefined };
  return pins;
}

// DevKit V1 (30 pins), drawn with the USB end at the left.
const topRow = ['VIN', 'GND.1', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'VN', 'VP', 'EN'];
const bottomRow = ['3V3', 'GND.2', 'D15', 'D2', 'D4', 'RX2', 'TX2', 'D5', 'D18', 'D19', 'D21', 'RX0', 'TX0', 'D22', 'D23'];
const devkitPins: PinDef[] = [
  ...topRow.map((id, i) => ({ id, x: 30 + i * 10, y: 8 })),
  ...bottomRow.map((id, i) => ({ id, x: 30 + i * 10, y: 88 })),
].map((p) => ({ ...p, label: p.id.replace(/\.\d$/, ''), ground: p.id.startsWith('GND') || undefined }));

const esp32Spec: BoardSpec = {
  fqbn: 'tinkerfox:wasm:esp32',
  mcu: 'esp32',
  clockHz: 240e6,
  vcc: 3.3,
  pins: esp32Pins(),
  // Serial is the USB bridge (Serial Monitor); Serial2 is on GPIO16/17.
  uart: [null, null, { tx: 'TX2', rx: 'RX2' }],
  i2c: { sda: 'D21', scl: 'D22' },
  spi: { mosi: 'D23', miso: 'D19', sck: 'D18' },
  defaultCode: ESP32_BLINK,
};

export const esp32DevKit: ComponentDef = {
  type: 'esp32-devkit',
  name: 'ESP32 DevKit V1 (WROOM-32)',
  category: 'Microcontrollers',
  description:
    'Dual-core ESP32 at 240 MHz, 3.3 V logic. Runs Arduino-ESP32 sketches at the API level (pins, PWM/LEDC, ADC, DAC, I²C, SPI, Serial, interrupts). Powered from USB, or VIN through the regulator.',
  pinLabels: false,
  width: 200,
  height: 96,
  pins: devkitPins,
  internal: [['GND.1', 'GND.2']],
  board: esp32Spec,
  electrical(ctx) {
    ctx.add(new VoltageSource(ctx.node('VIN'), -1, 5, 0.3));
    ctx.add(new Regulator(ctx.node('VIN'), -1, ctx.node('3V3'), 3.3, 1.1, 0.005));
    ctx.add(new Resistor(ctx.node('3V3'), ctx.node('EN'), 10_000));
    // Blue LED on GPIO2 through 1 kΩ.
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('D2'), mid, 1000));
    const led = new Diode(mid, -1, { vf: 2.8 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
  },
  Render: ({ state }) => {
    const on = Math.min(1, (state.ledL ?? 0) / 0.0003);
    return (
      <g>
        <rect x={10} y={0} width={190} height={96} rx={4} fill="#1b1b1f" stroke="#000" />
        <rect x={-6} y={36} width={22} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
        {/* WROOM-32 module with its antenna at the far end */}
        <rect x={86} y={18} width={110} height={60} rx={2} fill="#9aa0a6" stroke="#6b7076" />
        <rect x={170} y={18} width={26} height={60} fill="#2a5d36" />
        <path d="M174 26 h16 v8 h-12 v8 h12 v8 h-12 v8 h12 v8" fill="none" stroke="#d4b25a" strokeWidth={1.5} />
        <text x={126} y={46} fontSize={7} fill="#2b2b2b" fontFamily="sans-serif" fontWeight="bold" textAnchor="middle">
          ESP32-WROOM-32
        </text>
        <text x={126} y={56} fontSize={5} fill="#3a3a3a" fontFamily="sans-serif" textAnchor="middle">
          Wi-Fi · BT
        </text>
        <rect x={30} y={40} width={12} height={16} rx={1} fill="#2a2a2a" />
        <rect x={50} y={38} width={10} height={8} rx={1} fill="#e0e0e0" stroke="#999" />
        <text x={55} y={52} fontSize={4} fill="#ddd" textAnchor="middle" fontFamily="sans-serif">
          EN
        </text>
        <rect x={50} y={58} width={10} height={8} rx={1} fill="#e0e0e0" stroke="#999" />
        <text x={55} y={72} fontSize={4} fill="#ddd" textAnchor="middle" fontFamily="sans-serif">
          BOOT
        </text>
        {devkitPins.map((p) => (
          <g key={p.id}>
            <circle cx={p.x} cy={p.y} r={3.4} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
            <circle cx={p.x} cy={p.y} r={1.5} fill="#1a1a1a" />
            <text x={p.x} y={p.y < 40 ? p.y + 10 : p.y - 7} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              {p.label}
            </text>
          </g>
        ))}
        {on > 0.02 && <Glow cx={72} cy={42} r={9} color="#4aa3ff" intensity={on} />}
        <rect x={69} y={40} width={6} height={4} fill={on > 0.02 ? '#4aa3ff' : '#e8e2c8'} opacity={0.5 + on * 0.5} />
        <rect x={69} y={52} width={6} height={4} fill="#ff4b4b" opacity={0.9} />
      </g>
    );
  },
};
