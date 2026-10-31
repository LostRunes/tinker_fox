// Peripheral maps for supported AVR chips (addresses from the Microchip datasheets).
// Interrupt numbers are word addresses of the vector, i.e. (vector number − 1) × 2.
import {
  ADCReference,
  type ATtinyTimer1Config,
  type ADCConfig,
  type AVRExternalInterrupt,
  type AVRPortConfig,
  type AVRTimerConfig,
  type SPIConfig,
  type TWIConfig,
  adcConfig,
  attinyTimer1Config,
  atmega328Channels,
  portAConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  portEConfig,
  portFConfig,
  portGConfig,
  portHConfig,
  portJConfig,
  portKConfig,
  portLConfig,
  spiConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config,
} from 'avr8js';
import type { CPU } from 'avr8js';
import type { USARTConfig } from 'avr8js/dist/esm/peripherals/usart';

export type PortLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'J' | 'K' | 'L';

export interface AvrChip {
  name: string;
  flashBytes: number;
  /** Data space above the 256-byte register file (extended I/O + SRAM), up to RAMEND. */
  sramBytes: number;
  ports: Partial<Record<PortLetter, AVRPortConfig>>;
  timers: AVRTimerConfig[];
  usarts: USARTConfig[];
  adc: ADCConfig;
  twi?: TWIConfig;
  spi?: SPIConfig;
  /** ATtiny-style high-speed Timer1. */
  attinyTimer1?: ATtinyTimer1Config;
  /** Bit of ADCSRB holding MUX5 when it isn't bit 3 (avr8js assumes the 2560's layout). */
  adcMux5Bit?: number;
  /** ATmega32U4 high-speed Timer4. */
  timer4?: boolean;
  /** Native USB device controller (ATmega32U4): Serial is USB CDC. */
  usb?: boolean;
  /** Pins of a software-only Serial (TX is decoded into the Serial Monitor). */
  softSerial?: { port: PortLetter; tx: number; rx: number; comparator?: { acsr: number; vector: number } };
  /** Extra register plumbing once the peripherals exist (classic AVRs' combined registers). */
  install?(cpu: CPU): void;
}

export const ATMEGA328P: AvrChip = {
  name: 'ATmega328P',
  flashBytes: 0x8000,
  sramBytes: 0x800, // RAMEND 0x08FF
  ports: { B: portBConfig, C: portCConfig, D: portDConfig },
  timers: [timer0Config, timer1Config, timer2Config],
  usarts: [usart0Config],
  adc: adcConfig,
  twi: twiConfig,
  spi: spiConfig,
};

// ── ATmega2560 ──────────────────────────────────────────────────────────────
const vec = (n: number) => (n - 1) * 2;
const PORT = { B: 0x25, D: 0x2b, E: 0x2e, G: 0x34, H: 0x102, L: 0x10b };

const ext = (index: number, vector: number): AVRExternalInterrupt => ({
  EICR: index < 4 ? 0x69 : 0x6a,
  EIMSK: 0x3d,
  EIFR: 0x3c,
  index,
  iscOffset: (index % 4) * 2,
  interrupt: vec(vector),
});

const timer16 = (base: number, tifr: number, timsk: number, firstVector: number, oc: [number, number][], clock: [number, number]): AVRTimerConfig => ({
  ...timer1Config,
  TCCRA: base,
  TCCRB: base + 1,
  TCCRC: base + 2,
  TCNT: base + 4,
  ICR: base + 6,
  OCRA: base + 8,
  OCRB: base + 10,
  OCRC: base + 12,
  TIFR: tifr,
  TIMSK: timsk,
  captureInterrupt: vec(firstVector),
  compAInterrupt: vec(firstVector + 1),
  compBInterrupt: vec(firstVector + 2),
  compCInterrupt: vec(firstVector + 3),
  ovfInterrupt: vec(firstVector + 4),
  compPortA: oc[0][0],
  compPinA: oc[0][1],
  compPortB: oc[1][0],
  compPinB: oc[1][1],
  compPortC: oc[2][0],
  compPinC: oc[2][1],
  OCFC: 8,
  OCIEC: 8,
  externalClockPort: clock[0],
  externalClockPin: clock[1],
});

const usart = (base: number, rxVector: number): USARTConfig => ({
  UCSRA: base,
  UCSRB: base + 1,
  UCSRC: base + 2,
  UBRRL: base + 4,
  UBRRH: base + 5,
  UDR: base + 6,
  rxCompleteInterrupt: vec(rxVector),
  dataRegisterEmptyInterrupt: vec(rxVector + 1),
  txCompleteInterrupt: vec(rxVector + 2),
});

const mux2560: ADCConfig['muxChannels'] = { ...atmega328Channels };
for (let i = 0; i < 8; i++) mux2560[0x20 + i] = { type: 0, channel: 8 + i } as ADCConfig['muxChannels'][number];

export const ATMEGA2560: AvrChip = {
  name: 'ATmega2560',
  flashBytes: 0x40000,
  sramBytes: 0x2100, // extended I/O 0x100–0x1FF + 8 KB SRAM, RAMEND 0x21FF
  ports: {
    A: portAConfig,
    B: { ...portBConfig, pinChange: { ...portBConfig.pinChange!, pinChangeInterrupt: vec(10) } },
    C: portCConfig,
    D: { ...portDConfig, pinChange: undefined, externalInterrupts: [ext(0, 2), ext(1, 3), ext(2, 4), ext(3, 5)] },
    E: { ...portEConfig, externalInterrupts: [null, null, null, null, ext(4, 6), ext(5, 7), ext(6, 8), ext(7, 9)] },
    F: portFConfig,
    G: portGConfig,
    H: portHConfig,
    J: portJConfig,
    K: { ...portKConfig, pinChange: { PCIE: 2, PCICR: 0x68, PCIFR: 0x3b, PCMSK: 0x6d, pinChangeInterrupt: vec(12), mask: 0xff, offset: 0 } },
    L: portLConfig,
  },
  timers: [
    { ...timer0Config, compAInterrupt: vec(22), compBInterrupt: vec(23), ovfInterrupt: vec(24), compPortA: PORT.B, compPinA: 7, compPortB: PORT.G, compPinB: 5, externalClockPort: PORT.D, externalClockPin: 7 },
    { ...timer1Config, captureInterrupt: vec(17), compAInterrupt: vec(18), compBInterrupt: vec(19), compCInterrupt: vec(20), ovfInterrupt: vec(21), OCRC: 0x8c, compPortA: PORT.B, compPinA: 5, compPortB: PORT.B, compPinB: 6, compPortC: PORT.B, compPinC: 7, OCFC: 8, OCIEC: 8, externalClockPort: PORT.D, externalClockPin: 6 },
    { ...timer2Config, compAInterrupt: vec(14), compBInterrupt: vec(15), ovfInterrupt: vec(16), compPortA: PORT.B, compPinA: 4, compPortB: PORT.H, compPinB: 6 },
    timer16(0x90, 0x38, 0x71, 32, [[PORT.E, 3], [PORT.E, 4], [PORT.E, 5]], [PORT.E, 6]),
    timer16(0xa0, 0x39, 0x72, 42, [[PORT.H, 3], [PORT.H, 4], [PORT.H, 5]], [PORT.H, 7]),
    timer16(0x120, 0x3a, 0x73, 47, [[PORT.L, 3], [PORT.L, 4], [PORT.L, 5]], [PORT.L, 2]),
  ],
  usarts: [usart(0xc0, 26), usart(0xc8, 37), usart(0xd0, 52), usart(0x130, 55)],
  adc: { ...adcConfig, adcInterrupt: vec(30), numChannels: 16, muxInputMask: 0x3f, muxChannels: mux2560 },
  twi: { ...twiConfig, twiInterrupt: vec(40) },
  spi: { ...spiConfig, spiInterrupt: vec(25) },
};

// ── ATmega32U4 (Leonardo, Micro, Pro Micro) ─────────────────────────────────
// Its vector table lines up with the 2560's for everything shared; Timer4 isn't modelled yet.
const mux32u4: ADCConfig['muxChannels'] = {
  ...atmega328Channels,
  0x1e: { type: 2, voltage: 1.1 },
  0x1f: { type: 2, voltage: 0 },
} as ADCConfig['muxChannels'];
for (const ch of [2, 3, 14, 15]) delete mux32u4[ch];
for (let i = 0; i < 6; i++) mux32u4[0x20 + i] = { type: 0, channel: 8 + i } as ADCConfig['muxChannels'][number];

export const ATMEGA32U4: AvrChip = {
  name: 'ATmega32U4',
  flashBytes: 0x8000,
  sramBytes: 0xa00, // 2.5 KB SRAM, RAMEND 0x0AFF
  ports: {
    B: { ...portBConfig, pinChange: { ...portBConfig.pinChange!, pinChangeInterrupt: vec(10) } },
    C: portCConfig,
    D: { ...portDConfig, pinChange: undefined, externalInterrupts: [ext(0, 2), ext(1, 3), ext(2, 4), ext(3, 5)] },
    E: { ...portEConfig, externalInterrupts: [null, null, null, null, null, null, ext(6, 8), null] },
    F: portFConfig,
  },
  timers: [
    { ...timer0Config, compAInterrupt: vec(22), compBInterrupt: vec(23), ovfInterrupt: vec(24), compPortA: PORT.B, compPinA: 7, compPortB: PORT.D, compPinB: 0, externalClockPort: PORT.D, externalClockPin: 7 },
    { ...timer1Config, captureInterrupt: vec(17), compAInterrupt: vec(18), compBInterrupt: vec(19), compCInterrupt: vec(20), ovfInterrupt: vec(21), OCRC: 0x8c, compPortA: PORT.B, compPinA: 5, compPortB: PORT.B, compPinB: 6, compPortC: PORT.B, compPinC: 7, OCFC: 8, OCIEC: 8, externalClockPort: PORT.D, externalClockPin: 6 },
    // Timer3 has only OC3A (PC6); B and C point at unbonded PORTC bits.
    timer16(0x90, 0x38, 0x71, 32, [[0x28, 6], [0x28, 4], [0x28, 5]], [0x28, 3]),
  ],
  usarts: [usart(0xc8, 26)],
  usb: true,
  adcMux5Bit: 5,
  timer4: true,
  adc: { ...adcConfig, adcInterrupt: vec(30), numChannels: 14, muxInputMask: 0x3f, muxChannels: mux32u4 },
  twi: { ...twiConfig, twiInterrupt: vec(37) },
  spi: { ...spiConfig, spiInterrupt: vec(25) },
};

// ── ATtiny85 (one-word interrupt vectors: address = vector number − 1) ──────
const TINY_PORTB = 0x38;
export const ATTINY85: AvrChip = {
  name: 'ATtiny85',
  flashBytes: 0x2000,
  sramBytes: 0x160, // RAMEND 0x025F
  ports: {
    B: {
      PIN: 0x36,
      DDR: 0x37,
      PORT: TINY_PORTB,
      pinChange: { PCIE: 5, PCICR: 0x5b, PCIFR: 0x5a, PCMSK: 0x35, pinChangeInterrupt: 2, mask: 0x3f, offset: 0 },
      externalInterrupts: [null, null, { EICR: 0x55, EIMSK: 0x5b, EIFR: 0x5a, index: 6, iscOffset: 0, interrupt: 1 }],
    },
  },
  timers: [
    {
      ...timer0Config,
      compAInterrupt: 10,
      compBInterrupt: 11,
      ovfInterrupt: 5,
      TIFR: 0x58,
      OCRA: 0x49,
      OCRB: 0x48,
      TCNT: 0x52,
      TCCRA: 0x4a,
      TCCRB: 0x53,
      TIMSK: 0x59,
      compPortA: TINY_PORTB,
      compPinA: 0,
      compPortB: TINY_PORTB,
      compPinB: 1,
      externalClockPort: TINY_PORTB,
      externalClockPin: 2,
      TOV: 0x02,
      OCFA: 0x10,
      OCFB: 0x08,
      TOIE: 0x02,
      OCIEA: 0x10,
      OCIEB: 0x08,
    },
  ],
  attinyTimer1: attinyTimer1Config,
  usarts: [],
  softSerial: { port: 'B', tx: 0, rx: 1, comparator: { acsr: 0x28, vector: 7 } }, // ATTinyCore's TinySoftwareSerial (AIN0/AIN1, ANA_COMP)
  adc: {
    ...adcConfig,
    ADMUX: 0x27,
    ADCSRA: 0x26,
    ADCSRB: 0x23,
    ADCL: 0x24,
    ADCH: 0x25,
    DIDR0: 0x34,
    adcInterrupt: 8,
    numChannels: 4,
    muxInputMask: 0x0f,
    muxChannels: {
      0: { type: 0, channel: 0 },
      1: { type: 0, channel: 1 },
      2: { type: 0, channel: 2 },
      3: { type: 0, channel: 3 },
      12: { type: 2, voltage: 1.1 },
      13: { type: 2, voltage: 0 },
    } as ADCConfig['muxChannels'],
    adcReferences: [ADCReference.AVCC, ADCReference.AREF, ADCReference.Internal1V1, ADCReference.Internal2V56],
  },
};
