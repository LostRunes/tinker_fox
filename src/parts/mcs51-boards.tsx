// 8051 parts on the MCS-51 emulator, programmed in C with SDCC: the AT89S51 / AT89S52 (and AT89C51) DIP-40
// chips and a classic AT89S52 trainer board with LEDs, buttons and a USB-serial link.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Glow } from './common';
import { interactive } from './modules/sensors';
import { Dip, dipPins, dipSize } from './packages';

const BITS = [0, 1, 2, 3, 4, 5, 6, 7];
/** Pins named Px.y map to emulator pin port × 8 + bit. */
const portPins = () => Object.fromEntries([0, 1, 2, 3].flatMap((p) => BITS.map((b) => [`P${p}.${b}`, { bit: p * 8 + b } as McuPin])));

const PROGRAM = (who: string, ledPort: string) => `// ${who}: a greeting on the serial port (9600 baud), then a Timer 0 interrupt blinks ${ledPort}.0
#include <8052.h>

volatile unsigned char ticks = 0;

void timer0_isr(void) __interrupt(1) {
  TH0 = 0x4C;          // 50 ms at 11.0592 MHz
  TL0 = 0x00;
  if (++ticks == 10) { // every 500 ms
    ticks = 0;
    ${ledPort}_0 = !${ledPort}_0;
  }
}

void putc(char c) {
  while (!TI);
  TI = 0;
  SBUF = c;
}

void puts(const char *s) {
  while (*s) putc(*s++);
}

void main(void) {
  SCON = 0x50;          // UART mode 1
  TMOD = 0x21;          // Timer 1 mode 2 (baud), Timer 0 mode 1
  TH1 = 0xFD;           // 9600 baud at 11.0592 MHz
  TR1 = 1;
  TI = 1;
  puts("Hello from the ${who}!\\r\\n");
  TH0 = 0x4C;
  TL0 = 0x00;
  ET0 = 1;
  EA = 1;
  TR0 = 1;
  while (1) {
  }
}
`;

const spec51 = (fqbnSize: number, who: string, ledPort: string, uart: { tx: string; rx: string }): BoardSpec => ({
  // The plain 8051 has 128 bytes of internal RAM, the 8052 256.
  fqbn: `sdcc:mcs51:${fqbnSize}:${fqbnSize > 4096 ? 256 : 128}`,
  mcu: 'mcs51',
  language: 'c',
  clockHz: 11.0592e6,
  vcc: 5,
  pins: portPins(),
  codeSize: fqbnSize,
  uart: [uart],
  defaultCode: PROGRAM(who, ledPort),
});

// ── DIP-40 chips ───────────────────────────────────────────────────────────
const DIP_IDS = [
  ...BITS.map((b) => `P1.${b}`),
  'RST',
  ...BITS.map((b) => `P3.${b}`),
  'XTAL2',
  'XTAL1',
  'GND',
  ...BITS.map((b) => `P2.${b}`),
  'PSEN',
  'ALE',
  'EA',
  ...BITS.map((b) => `P0.${7 - b}`),
  'VCC',
];
const P3_LABELS = ['P3.0/RXD', 'P3.1/TXD', 'P3.2/INT0', 'P3.3/INT1', 'P3.4/T0', 'P3.5/T1', 'P3.6/WR', 'P3.7/RD'];
const DIP_LABELS = DIP_IDS.map((id) => (id.startsWith('P3.') ? P3_LABELS[Number(id[3])] : id === 'EA' ? 'EA/VPP' : id));

function chip(type: string, name: string, size: number, label: string, desc: string): ComponentDef {
  return {
    type,
    name,
    category: 'Microcontrollers',
    description: desc,
    ...dipSize(40),
    pins: dipPins(DIP_IDS, DIP_LABELS).map((p) => ({ ...p, ground: p.id === 'GND' || undefined })),
    board: spec51(size, label, 'P1', { tx: 'P3.1', rx: 'P3.0' }),
    electrical(ctx) {
      ctx.add(new Resistor(ctx.node('VCC'), ctx.node('GND'), 500));
    },
    Render: () => <Dip pins={40} label={label} />,
  };
}
const CHIP_NOTE =
  'Programmed in C with SDCC (#include <8052.h>; sbit names like P1_0, TI, TR0; interrupts as void isr(void) __interrupt(n)). Power VCC (pin 40) and GND (pin 20), tie EA (pin 31) high; the 11.0592 MHz crystal on XTAL1/XTAL2 and the reset RC on RST are assumed. Ports are quasi-bidirectional: write 1 to read a pin (weak pull-up; P0 is open-drain and needs external pull-ups). Serial on P3.0 RXD / P3.1 TXD.';
export const at89s51: ComponentDef = chip('at89s51-dip', 'AT89S51 / AT89C51 8051 (DIP-40)', 4096, 'AT89S51', `Classic 8051: 4 KB flash, 128 bytes RAM, two timers, a UART and five interrupts. The AT89C51 is the same chip programmed in parallel. ${CHIP_NOTE}`);
export const at89s52: ComponentDef = chip('at89s52-dip', 'AT89S52 8052 (DIP-40)', 8192, 'AT89S52', `The 8052 version: 8 KB flash, 256 bytes RAM and a third, auto-reload timer (Timer 2, also a baud generator). ${CHIP_NOTE}`);

// ── AT89S52 trainer board ──────────────────────────────────────────────────
const TOP = ['VCC', 'GND.1', ...BITS.map((b) => `P0.${b}`), ...BITS.map((b) => `P1.${b}`)];
const BOTTOM = ['VCC.2', 'GND.2', ...BITS.map((b) => `P3.${b}`), 'P2.0'];
const W = 20 + 10 * TOP.length;
const H = 120;
const boardPins: PinDef[] = [
  ...TOP.map((id, i) => ({ id, label: id.replace(/^(VCC|GND)\.\d$/, '$1'), x: 15 + i * 10, y: 8 })),
  ...BOTTOM.map((id, i) => ({ id, label: id.replace(/^(VCC|GND)\.\d$/, '$1'), x: 15 + i * 10, y: H - 8 })),
].map((p) => ({ ...p, ground: p.id.startsWith('GND') || undefined }));
const BUTTONS = [
  ['k1', 'P3.2', 'INT0'],
  ['k2', 'P3.3', 'INT1'],
] as const;
export const at89Trainer: ComponentDef = {
  type: '8051-dev-board',
  name: '8051 AT89S52 development board',
  category: 'Microcontrollers',
  description: `The classic 8051 trainer: an AT89S52 at 11.0592 MHz with eight LEDs on P2 (lit LOW), push buttons K1/K2 on P3.2 (INT0) and P3.3 (INT1) to GND, a USB-serial bridge on P3.0/P3.1 (the Serial Monitor, 9600 baud with TH1 = 0xFD) and headers for P0, P1 and P3. Programmed in C with SDCC (#include <8052.h>).`,
  pinLabels: false,
  width: W,
  height: H,
  pins: boardPins,
  internal: [['GND.1', 'GND.2'], ['VCC', 'VCC.2']],
  board: { ...spec51(8192, '8051 board', 'P2', { tx: 'P3.1', rx: 'P3.0' }) },
  props: Object.fromEntries(BUTTONS.map(([k, pin, l]) => [k, { type: 'boolean' as const, label: `${k.toUpperCase()} (${pin}, ${l}) pressed`, default: false }])),
  electrical(ctx, part) {
    const vcc = ctx.node('VCC');
    ctx.add(new VoltageSource(vcc, -1, 5, 0.1));
    BITS.forEach((b) => {
      // LED from VCC through 1 kΩ into the port pin: lit when the pin is low.
      const pin = ctx.node(`P2.${b}`);
      const mid = ctx.internal();
      ctx.add(new Resistor(vcc, mid, 1000));
      const d = new Diode(mid, pin, { vf: 1.9 });
      ctx.add(d);
      ctx.probe(`led${b}`, (v) => d.current(v));
    });
    for (const [k, pin] of BUTTONS) if (part.props[k]) ctx.add(new Resistor(ctx.node(pin), -1, 100));
  },
  Render: ({ part, state, running, setProp }) => (
    <g>
      <rect x={5} y={0} width={W - 10} height={H} rx={4} fill="#1b5e20" stroke="#0b3010" />
      <rect x={30} y={30} width={90} height={26} fill="#1e1e1e" />
      <text x={75} y={47} fontSize={7} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
        AT89S52
      </text>
      {BITS.map((b) => {
        const on = Math.min(1, (state[`led${b}`] ?? 0) / 0.002);
        const x = 140 + b * 12;
        return (
          <g key={b}>
            {on > 0.03 && <Glow cx={x} cy={44} r={6} color="#ff3b2f" intensity={on} />}
            <circle cx={x} cy={44} r={3.5} fill={on > 0.03 ? '#ff5252' : '#5d1f1f'} />
            <text x={x} y={56} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              P2.{b}
            </text>
          </g>
        );
      })}
      {BUTTONS.map(([k, pin, l], i) => (
        <g
          key={k}
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            setProp(k, true);
          }}
          onPointerUp={() => running && setProp(k, false)}
        >
          <rect x={40 + i * 30} y={68} width={18} height={18} rx={2} fill="#9e9e9e" stroke="#555" />
          <circle cx={49 + i * 30} cy={77} r={5} fill="#212121" opacity={part.props[k] ? 0.55 : 1} />
          <text x={49 + i * 30} y={94} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
            {k.toUpperCase()} {l}
          </text>
          <title>{pin}</title>
        </g>
      ))}
      {boardPins.map((p) => (
        <g key={p.id}>
          <circle cx={p.x} cy={p.y} r={3.2} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
          <text x={p.x} y={p.y < H / 2 ? p.y + 9 : p.y - 6} fontSize={3.2} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
            {p.label}
          </text>
        </g>
      ))}
    </g>
  ),
};

export const MCS51_PARTS: ComponentDef[] = [at89s51, at89s52, at89Trainer];
