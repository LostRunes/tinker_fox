// Arduino Nano RP2040 Connect on the RP2040 emulator (arduino-pico core): Nano headers mapped to RP2040 GPIOs,
// the LSM6DSOX IMU on I²C (GP12/GP13) and the LED on D13 (GP6). The NINA-W102 Wi-Fi/BLE module, its RGB
// LED, A6/A7 and the PDM microphone are not modelled.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';
import { range } from './modules/sensors-i2c';
import { LSM6DS3 } from './modules/sensors-i2c4';

/** Arduino pin → RP2040 GPIO (arduino-pico's arduino_nano_connect variant). */
const GPIO: Record<string, number> = {
  D0: 1, D1: 0, D2: 25, D3: 15, D4: 16, D5: 17, D6: 18, D7: 19, D8: 20, D9: 21, D10: 5, D11: 7, D12: 4, D13: 6,
  A0: 26, A1: 27, A2: 28, A3: 29, A4: 12, A5: 13,
};
const TOP = ['D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'VUSB', 'GND.1', 'VIN'];
const BOTTOM = ['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND.2', 'RST', 'D0', 'D1'];
const W = 180;
const H = 76;
const pins: PinDef[] = [
  ...TOP.map((id, i) => ({ id, x: 25 + i * 10, y: 8 })),
  ...BOTTOM.map((id, i) => ({ id, x: 25 + i * 10, y: H - 8 })),
].map((p) => ({ ...p, label: p.id.replace(/\.\d$/, '').replace(/^D0$/, 'RX/D0').replace(/^D1$/, 'TX/D1'), ground: p.id.startsWith('GND') || undefined }));

const mcuPins: Record<string, McuPin> = {};
for (const [id, bit] of Object.entries(GPIO)) mcuPins[id] = { bit, adc: bit >= 26 ? bit - 26 : undefined };

const spec: BoardSpec = {
  fqbn: 'rp2040:rp2040:arduino_nano_connect:freq=125',
  mcu: 'rp2040',
  clockHz: 125e6,
  vcc: 3.3,
  pins: mcuPins,
  uart: [null, { tx: 'D1', rx: 'D0' }],
  i2c: { sda: 'A4', scl: 'A5' },
  spi: { mosi: 'D11', miso: 'D12', sck: 'D13' },
  defaultCode: `// Blink the LED on D13 and print the IMU's acceleration over USB serial
#include <Arduino_LSM6DSOX.h>

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  IMU.begin();
}

void loop() {
  float x, y, z;
  if (IMU.accelerationAvailable()) {
    IMU.readAcceleration(x, y, z);
    Serial.print("accel ");
    Serial.print(x); Serial.print(' ');
    Serial.print(y); Serial.print(' ');
    Serial.println(z);
  }
  digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));
  delay(500);
}
`,
};

/** LSM6DSOX: the LSM6DS3 register map with its own WHO_AM_I. */
class LSM6DSOX extends LSM6DS3 {
  constructor(...args: ConstructorParameters<typeof LSM6DS3>) {
    super(...args);
    this.regs[0x0f] = 0x6c;
  }
}

export const nanoRp2040Connect: ComponentDef = {
  type: 'arduino-nano-rp2040-connect',
  name: 'Arduino Nano RP2040 Connect',
  category: 'Microcontrollers',
  description:
    'RP2040 (dual Cortex-M0+, simulated at 125 MHz) in the Nano form, 3.3 V logic, running the arduino-pico core: D0–D13 and A0–A5 map to RP2040 GPIOs (LED on D13, Serial1 on D0/D1, I²C on A4/A5, SPI on D11–D13). The LSM6DSOX 6-axis IMU answers on I²C 0x6A (Arduino_LSM6DSOX) — tilt and turn it in the inspector. The NINA-W102 Wi-Fi/BLE module (with its RGB LED and A6/A7) and the microphone are not modelled.',
  pinLabels: false,
  width: W,
  height: H,
  pins,
  internal: [['GND.1', 'GND.2']],
  board: spec,
  props: {
    ax: range('Acceleration x', 0, -2, 2, 0.05, 'g'),
    ay: range('Acceleration y', 0, -2, 2, 0.05, 'g'),
    az: range('Acceleration z', 1, -2, 2, 0.05, 'g'),
    gz: range('Turn rate z', 0, -500, 500, 5, '°/s'),
  },
  electrical(ctx, part) {
    // USB powers VUSB; the 3.3 V buck feeds the chip and the 3V3 pin.
    ctx.add(new VoltageSource(ctx.node('VUSB'), -1, 5, 0.1));
    ctx.add(new Regulator(ctx.node('VUSB'), -1, ctx.node('3V3'), 3.3, 0.1, 0));
    ctx.add(new Resistor(ctx.node('3V3'), ctx.node('AREF'), 200));
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('D13'), mid, 470));
    const led = new Diode(mid, -1, { vf: 1.9 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
    ctx.add(new LSM6DSOX({ SDA: ctx.node('A4'), SCL: ctx.node('A5') }, ctx.node('3V3'), -1, 0x6a, true, [part.props.ax, part.props.ay, part.props.az], [0, 0, part.props.gz], 25));
  },
  Render: ({ state }) => {
    const on = Math.min(1, (state.ledL ?? 0) / 0.002);
    return (
      <g>
        <rect x={10} y={0} width={W - 10} height={H} rx={3} fill="#00878f" stroke="#005f63" />
        <rect x={-4} y={H / 2 - 9} width={18} height={18} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
        <rect x={60} y={H / 2 - 12} width={24} height={24} fill="#1e1e1e" />
        <text x={72} y={H / 2 + 2} fontSize={4} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
          RP2040
        </text>
        <rect x={100} y={H / 2 - 13} width={44} height={26} rx={1} fill="#b0b5bb" stroke="#80858b" />
        <text x={122} y={H / 2 + 2} fontSize={4.4} fill="#333" textAnchor="middle" fontFamily="sans-serif">
          NINA-W102
        </text>
        <rect x={34} y={H / 2 - 3} width={6} height={4} fill={on > 0.02 ? '#ffb300' : '#e8e2c8'} />
        {on > 0.02 && <Glow cx={37} cy={H / 2 - 1} r={8} color="#ffb300" intensity={on} />}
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
    );
  },
};
