// STM8 boards on the STM8 emulator, programmed in C with SDCC: the STM8S103F3P6 minimum system board (also the
// STM8S003F3) and the STM8S105K4T6 board. Both run from their own 3.3 V regulator with a user LED lit LOW.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';

const PROGRAM = (o: { chip: string; uart: string; led: string; ledPort: string; ledBit: number }) => `// ${o.chip} board: the LED on ${o.led} (lit when low) blinks from a 1 ms TIM4 interrupt, and ${o.uart}
// (PD5 TX, PD6 RX) greets at 9600 baud. Registers come from stm8s.h (PB_ODR, TIM4_CR1, ${o.uart}_SR...).
#include <stm8s.h>

volatile uint16_t ms = 0;

void tim4_isr(void) __interrupt(TIM4_ISR) {
  TIM4_SR &= ~(1 << TIM_SR1_UIF);
  ms++;
}

void uart_putc(char c) {
  while (!(${o.uart}_SR & (1 << UART_SR_TXE)));
  ${o.uart}_DR = c;
}

void uart_puts(const char *s) {
  while (*s) uart_putc(*s++);
}

void main(void) {
  uint16_t last = 0;
  CLK_CKDIVR = 0;                    // 16 MHz (2 MHz after reset)

  P${o.ledPort}_DDR |= 1 << ${o.ledBit};              // LED pin: push-pull output
  P${o.ledPort}_CR1 |= 1 << ${o.ledBit};

  // 9600 baud: 16 MHz / 9600 = 1667 = 0x0683 -> BRR2 = 0x03, BRR1 = 0x68
  ${o.uart}_BRR2 = 0x03;
  ${o.uart}_BRR1 = 0x68;
  ${o.uart}_CR2 = (1 << UART_CR2_TEN) | (1 << UART_CR2_REN);

  // TIM4: 16 MHz / 128 = 125 kHz; 125 counts = 1 ms
  TIM4_PSCR = 7;
  TIM4_ARR = 124;
  TIM4_IER = 1 << TIM_IER_UIE;
  TIM4_CR1 = 1 << TIM_CR1_CEN;
  enableInterrupts();

  uart_puts("Hello from the ${o.chip}!\\r\\n");
  while (1) {
    if ((uint16_t)(ms - last) >= 500) {
      last += 500;
      P${o.ledPort}_ODR ^= 1 << ${o.ledBit};
    }
  }
}
`;

const pin = (id: string, adc?: number): McuPin => ({ port: id[1] as McuPin['port'], bit: Number(id[2]), ...(adc !== undefined ? { adc } : {}) });

type BoardOpts = {
  type: string;
  name: string;
  chip: 'STM8S103' | 'STM8S105';
  label: string;
  codeSize: number;
  uart: string;
  led: string;
  top: string[];
  bottom: string[];
  adc: Record<string, number>;
  description: string;
  color: string;
};

function stm8Board(o: BoardOpts): ComponentDef {
  const gpio = [...o.top, ...o.bottom].filter((id) => /^P[A-F]\d$/.test(id));
  const spec: BoardSpec = {
    fqbn: `sdcc:stm8:${o.codeSize}:${o.chip}`,
    mcu: 'stm8',
    language: 'c',
    clockHz: 16e6,
    vcc: 3.3,
    codeSize: o.codeSize,
    pins: Object.fromEntries(gpio.map((id) => [id, pin(id, o.adc[id])])),
    uart: [{ tx: 'PD5', rx: 'PD6' }],
    i2c: { sda: 'PB5', scl: 'PB4' },
    spi: { mosi: 'PC6', miso: 'PC7', sck: 'PC5' },
    defaultCode: PROGRAM({ chip: o.label, uart: o.uart, led: o.led, ledPort: o.led[1], ledBit: Number(o.led[2]) }),
  };
  const W = 20 + 10 * Math.max(o.top.length, o.bottom.length);
  const H = 64;
  const pins: PinDef[] = [
    ...o.top.map((id, i) => ({ id, label: id.replace(/\.\d$/, ''), x: 15 + i * 10, y: 6 })),
    ...o.bottom.map((id, i) => ({ id, label: id.replace(/\.\d$/, ''), x: 15 + i * 10, y: H - 6 })),
  ].map((p) => ({ ...p, ground: p.id.startsWith('GND') || undefined }));
  const grounds = pins.filter((p) => p.id.startsWith('GND')).map((p) => p.id);
  return {
    type: o.type,
    name: o.name,
    category: 'Microcontrollers',
    description: o.description,
    pinLabels: false,
    width: W,
    height: H,
    pins,
    internal: grounds.length > 1 ? [grounds] : undefined,
    board: spec,
    electrical(ctx) {
      // USB power (5 V) and the AMS1117 3.3 V regulator.
      const v5 = ctx.node('5V');
      const gnd = ctx.node(grounds[0]);
      ctx.add(new VoltageSource(v5, gnd, 5, 0.1));
      ctx.add(new Regulator(v5, gnd, ctx.node('3V3'), 3.3, 0.5, 0.005));
      ctx.add(new Resistor(ctx.node('3V3'), gnd, 2000));
      // NRST pulled up on the board.
      ctx.add(new Resistor(ctx.node('NRST'), ctx.node('3V3'), 10_000));
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node('3V3'), mid, 470));
      const d = new Diode(mid, ctx.node(o.led), { vf: 1.9 });
      ctx.add(d);
      ctx.probe('led', (v) => d.current(v));
    },
    Render: ({ state }) => {
      const on = Math.min(1, (state.led ?? 0) / 0.002);
      return (
        <g>
          <rect x={4} y={0} width={W - 8} height={H} rx={3} fill={o.color} stroke="#0b1e3a" />
          <rect x={W / 2 - 22} y={20} width={30} height={24} rx={1} fill="#1e1e1e" transform={`rotate(45 ${W / 2 - 7} 32)`} />
          <text x={W / 2 - 7} y={34} fontSize={4.4} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
            {o.label}
          </text>
          <rect x={10} y={24} width={14} height={14} rx={1} fill="#bdbdbd" stroke="#757575" />
          <text x={17} y={46} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
            USB
          </text>
          {on > 0.03 && <Glow cx={W - 24} cy={30} r={6} color="#2f7bff" intensity={on} />}
          <rect x={W - 27} y={28} width={6} height={4} rx={0.8} fill={on > 0.03 ? '#82b1ff' : '#1a237e'} />
          <text x={W - 24} y={38} fontSize={3.2} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
            {o.led}
          </text>
          {pins.map((p) => (
            <g key={p.id}>
              <circle cx={p.x} cy={p.y} r={3} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
              <text x={p.x} y={p.y < H / 2 ? p.y + 8.5 : p.y - 5.5} fontSize={3} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                {p.label}
              </text>
            </g>
          ))}
        </g>
      );
    },
  };
}

const NOTE =
  'Programmed in C with SDCC: #include <stm8s.h> for the registers (PB_ODR, CLK_CKDIVR, TIM4_CR1, ADC_CSR, I2C_SR1...) and write interrupts as void isr(void) __interrupt(TIM4_ISR). The CPU starts at 2 MHz (HSI / 8); CLK_CKDIVR = 0 gives 16 MHz. Modelled: GPIO with pull-ups and external interrupts (EXTI_CR1), the UART (Serial Monitor on PD5 / PD6), TIM1 / TIM2 PWM, TIM4, the 10-bit ADC, the I²C master (PB4 SCL, PB5 SDA, open drain), SPI (PC5 SCK, PC6 MOSI, PC7 MISO) and the data EEPROM (unlock with FLASH_DUKR = 0xAE, 0x56).';

export const stm8s103Board = stm8Board({
  type: 'stm8s103f3-board',
  name: 'STM8S103F3P6 minimum system board',
  chip: 'STM8S103',
  label: 'STM8S103',
  codeSize: 8192,
  uart: 'UART1',
  led: 'PB5',
  top: ['PD4', 'PD5', 'PD6', 'NRST', 'PA1', 'PA2', 'GND', '5V', '3V3', 'PA3'],
  bottom: ['PB5', 'PB4', 'PC3', 'PC4', 'PC5', 'PC6', 'PC7', 'PD1', 'PD2', 'PD3'],
  adc: { PC4: 2, PD2: 3, PD3: 4, PD5: 5, PD6: 6 },
  color: '#1565c0',
  description: `The little blue STM8 board: an STM8S103F3 (16 MHz, 8 KB flash, 1 KB RAM, 640 bytes EEPROM; the STM8S003F3 is the same chip with 128 bytes EEPROM) with a 3.3 V regulator on micro-USB (power only), a SWIM header on PD1 and the test LED on PB5 (lit when low). Analog inputs AIN2 PC4, AIN3 PD2, AIN4 PD3, AIN5 PD5, AIN6 PD6. ${NOTE}`,
});

export const stm8s105Board = stm8Board({
  type: 'stm8s105k4-board',
  name: 'STM8S105K4T6 development board',
  chip: 'STM8S105',
  label: 'STM8S105',
  codeSize: 16384,
  uart: 'UART2',
  led: 'PE5',
  top: ['PD7', 'PD6', 'PD5', 'PD4', 'PD3', 'PD2', 'PD1', 'PD0', 'PC7', 'PC6', 'PC5', 'PC4', 'PC3', 'PC2', 'PC1', 'GND', '5V'],
  bottom: ['NRST', 'PA1', 'PA2', 'PF4', 'PB5', 'PB4', 'PB3', 'PB2', 'PB1', 'PB0', 'PE5', 'GND.2', '3V3'],
  adc: { PB0: 0, PB1: 1, PB2: 2, PB3: 3, PB4: 4, PB5: 5, PF4: 12 },
  color: '#0d47a1',
  description: `The larger STM8 board: an STM8S105K4 (16 MHz, 16 KB flash, 2 KB RAM, 1 KB EEPROM, 25 I/Os) with a 3.3 V regulator, SWIM header and a user LED on PE5 (lit when low). Its serial port is UART2 (PD5 TX, PD6 RX); TIM3 adds PWM on PD2 / PD0 and the ADC reads AIN0–AIN5 on PB0–PB5 and AIN12 on PF4. ${NOTE}`,
});

export const STM8_PARTS: ComponentDef[] = [stm8s103Board, stm8s105Board];
