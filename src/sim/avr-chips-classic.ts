// Classic AVRs (ATmega8, ATmega16/32, ATtiny2313): everything in the I/O space, timers sharing TIMSK/TIFR,
// combined TCCR0/TCCR2 registers and UCSRC sharing its address with UBRRH (URSEL selects). avr8js models the
// modern layout, so combined registers are split onto spare bytes above RAMEND, which firmware never touches.
import { ADCReference, type ADCConfig, type AVRExternalInterrupt, type AVRTimerConfig, type CPU, adcConfig, timer0Config, timer1Config, timer2Config } from 'avr8js';
import type { USARTConfig } from 'avr8js/dist/esm/peripherals/usart';
import type { AvrChip } from './avr-chips';

const PORTB = 0x38;
const PORTD = 0x32;
const port = (pin: number) => ({ PIN: pin, DDR: pin + 1, PORT: pin + 2, externalInterrupts: [] as (AVRExternalInterrupt | null)[] });

/** Hands out spare bytes for split registers. */
const spare = (from: number) => {
  let next = from;
  return () => next++;
};

/** INT0/INT1 sense control in MCUCR, enables in GICR/GIMSK, flags in GIFR. */
const ext = (index: 6 | 7, interrupt: number): AVRExternalInterrupt => ({ EICR: 0x55, EIMSK: 0x5b, EIFR: 0x5a, index, iscOffset: (index - 6) * 2, interrupt });

/**
 * A combined 8-bit timer control register (FOC b7, WGM0 b6, COM b5:4, WGM1 b3, CS b2:0) written through to
 * the separate TCCRA / TCCRB avr8js expects.
 */
function splitTccr(cpu: CPU, real: number, a: number, b: number) {
  cpu.writeHooks[real] = (v) => {
    cpu.data[real] = v & 0x7f;
    cpu.writeData(a, (((v >> 4) & 3) << 6) | (((v >> 3) & 1) << 1) | ((v >> 6) & 1));
    cpu.writeData(b, (v & 0x80) | (v & 7));
    return true;
  };
}

/** UBRRH and UCSRC at one address: URSEL (bit 7) set selects UCSRC. */
function splitUcsrc(cpu: CPU, real: number, ucsrc: number, ubrrh: number) {
  cpu.writeHooks[real] = (v) => {
    cpu.data[real] = v;
    if (v & 0x80) cpu.writeData(ucsrc, v & 0x7f);
    else cpu.writeData(ubrrh, v & 0x0f);
    return true;
  };
}

const usart = (ucsrc: number, ubrrh: number, rx: number, udre: number, tx: number): USARTConfig => ({
  UCSRA: 0x2b,
  UCSRB: 0x2a,
  UCSRC: ucsrc,
  UBRRL: 0x29,
  UBRRH: ubrrh,
  UDR: 0x2c,
  rxCompleteInterrupt: rx,
  dataRegisterEmptyInterrupt: udre,
  txCompleteInterrupt: tx,
});

const muxChannels = (count: number, bandgap: number, gndCode: number) => {
  const m: Record<number, unknown> = {};
  for (let i = 0; i < count; i++) m[i] = { type: 0, channel: i };
  m[gndCode - 1] = { type: 2, voltage: bandgap };
  m[gndCode] = { type: 2, voltage: 0 };
  return m as ADCConfig['muxChannels'];
};

const NO_FLAGS = { OCFA: 0, OCFB: 0, OCIEA: 0, OCIEB: 0, compAInterrupt: 0, compBInterrupt: 0, compPortA: 0, compPinA: 0, compPortB: 0, compPinB: 0 };

interface Vectors {
  int0: number;
  int1: number;
  t2comp: number;
  t2ovf: number;
  t1capt: number;
  t1compa: number;
  t1compb: number;
  t1ovf: number;
  t0ovf: number;
  spi: number;
  rx: number;
  udre: number;
  tx: number;
  adc: number;
  twi: number;
  t0comp?: number;
}

/** ATmega8 / ATmega16 / ATmega32: same register map; the DIP-40 parts add PORTA and an OC0 compare unit. */
function classicMega(name: string, flashBytes: number, ramEnd: number, v: Vectors, dip40: boolean): AvrChip {
  const sramBytes = ramEnd + 1 - 0x100;
  const next = spare(ramEnd + 1);
  const t0a = next(), t0b = dip40 ? next() : 0x53, t2a = next(), t2b = next(), ucsrc = next(), ubrrh = next();
  const dummy = { ocr0b: next(), ocr0a: dip40 ? 0x5c : next(), ocr2b: next(), adcsrb: next(), didr0: next(), twamr: next() };
  // OC1A/OC1B and OC2 move from PORTB (ATmega8) to PORTD on the 40-pin parts.
  const oc1 = dip40 ? ([PORTD, 5, PORTD, 4] as const) : ([PORTB, 1, PORTB, 2] as const);
  const timers: AVRTimerConfig[] = [
    {
      ...timer0Config,
      ...NO_FLAGS,
      TCCRA: t0a,
      TCCRB: t0b,
      TCNT: 0x52,
      OCRA: dummy.ocr0a,
      OCRB: dummy.ocr0b,
      TIFR: 0x58,
      TIMSK: 0x59,
      TOV: 0x01,
      TOIE: 0x01,
      ovfInterrupt: v.t0ovf,
      ...(dip40 ? { OCFA: 0x02, OCIEA: 0x02, compAInterrupt: v.t0comp!, compPortA: PORTB, compPinA: 3 } : {}),
      externalClockPort: dip40 ? PORTB : PORTD,
      externalClockPin: dip40 ? 0 : 4,
    },
    {
      ...timer1Config,
      TCCRA: 0x4f,
      TCCRB: 0x4e,
      TCCRC: 0,
      TCNT: 0x4c,
      OCRA: 0x4a,
      OCRB: 0x48,
      OCRC: 0,
      ICR: 0x46,
      TIFR: 0x58,
      TIMSK: 0x59,
      TOV: 0x04,
      OCFB: 0x08,
      OCFA: 0x10,
      TOIE: 0x04,
      OCIEB: 0x08,
      OCIEA: 0x10,
      captureInterrupt: v.t1capt,
      compAInterrupt: v.t1compa,
      compBInterrupt: v.t1compb,
      ovfInterrupt: v.t1ovf,
      compPortA: oc1[0],
      compPinA: oc1[1],
      compPortB: oc1[2],
      compPinB: oc1[3],
      externalClockPort: dip40 ? PORTB : PORTD,
      externalClockPin: dip40 ? 1 : 5,
    },
    {
      ...timer2Config,
      ...NO_FLAGS,
      TCCRA: t2a,
      TCCRB: t2b,
      TCNT: 0x44,
      OCRA: 0x43,
      OCRB: dummy.ocr2b,
      TIFR: 0x58,
      TIMSK: 0x59,
      TOV: 0x40,
      TOIE: 0x40,
      OCFA: 0x80,
      OCIEA: 0x80,
      compAInterrupt: v.t2comp,
      ovfInterrupt: v.t2ovf,
      compPortA: dip40 ? PORTD : PORTB,
      compPinA: dip40 ? 7 : 3,
    },
  ];
  return {
    name,
    flashBytes,
    sramBytes: sramBytes + 0x20,
    ports: {
      ...(dip40 ? { A: port(0x39) } : {}),
      B: port(0x36),
      C: port(0x33),
      D: { ...port(0x30), externalInterrupts: [null, null, ext(6, v.int0), ext(7, v.int1)] },
    },
    timers,
    usarts: [usart(ucsrc, ubrrh, v.rx, v.udre, v.tx)],
    adc: {
      ...adcConfig,
      ADMUX: 0x27,
      ADCSRA: 0x26,
      ADCSRB: dummy.adcsrb,
      ADCL: 0x24,
      ADCH: 0x25,
      DIDR0: dummy.didr0,
      adcInterrupt: v.adc,
      numChannels: 8,
      muxInputMask: dip40 ? 0x1f : 0x0f,
      muxChannels: dip40 ? muxChannels(8, 1.22, 0x1f) : muxChannels(8, 1.3, 0x0f),
      adcReferences: [ADCReference.AREF, ADCReference.AVCC, ADCReference.Reserved, ADCReference.Internal2V56],
    },
    twi: { twiInterrupt: v.twi, TWBR: 0x20, TWSR: 0x21, TWAR: 0x22, TWDR: 0x23, TWCR: 0x56, TWAMR: dummy.twamr },
    spi: { spiInterrupt: v.spi, SPCR: 0x2d, SPSR: 0x2e, SPDR: 0x2f },
    install(cpu) {
      if (dip40) splitTccr(cpu, 0x53, t0a, t0b);
      splitTccr(cpu, 0x45, t2a, t2b);
      splitUcsrc(cpu, 0x40, ucsrc, ubrrh);
    },
  };
}

// ATmega8: one-word vectors (address = vector number − 1).
export const ATMEGA8 = classicMega(
  'ATmega8',
  0x2000,
  0x45f,
  { int0: 1, int1: 2, t2comp: 3, t2ovf: 4, t1capt: 5, t1compa: 6, t1compb: 7, t1ovf: 8, t0ovf: 9, spi: 10, rx: 11, udre: 12, tx: 13, adc: 14, twi: 17 },
  false,
);

// ATmega16/32: two-word vectors.
const MEGA16_VECTORS: Vectors = { int0: 2, int1: 4, t2comp: 6, t2ovf: 8, t1capt: 10, t1compa: 12, t1compb: 14, t1ovf: 16, t0ovf: 18, spi: 20, rx: 22, udre: 24, tx: 26, adc: 28, twi: 34, t0comp: 38 };
export const ATMEGA16 = classicMega('ATmega16', 0x4000, 0x45f, MEGA16_VECTORS, true);
// The ATmega32 moves INT2 to vector 4 and T0 COMP ahead of T0 OVF.
export const ATMEGA32 = classicMega(
  'ATmega32',
  0x8000,
  0x85f,
  { int0: 2, int1: 4, t2comp: 8, t2ovf: 10, t1capt: 12, t1compa: 14, t1compb: 16, t1ovf: 18, t0comp: 20, t0ovf: 22, spi: 24, rx: 26, udre: 28, tx: 30, adc: 32, twi: 38 },
  true,
);

// ── ATtiny2313A: 128 bytes of SRAM (RAMEND 0xDF), a real USART, no ADC, USI instead of SPI/TWI ──
const tinyNext = spare(0xe0);
const tinyAdc = { ADMUX: tinyNext(), ADCSRA: tinyNext(), ADCSRB: tinyNext(), ADCL: tinyNext(), ADCH: tinyNext(), DIDR0: tinyNext() };
export const ATTINY2313: AvrChip = {
  name: 'ATtiny2313A',
  flashBytes: 0x800,
  sramBytes: 0,
  ports: {
    A: port(0x39),
    B: { ...port(0x36), pinChange: { PCIE: 5, PCICR: 0x5b, PCIFR: 0x5a, PCMSK: 0x40, pinChangeInterrupt: 11, mask: 0xff, offset: 0 } },
    D: { ...port(0x30), externalInterrupts: [null, null, ext(6, 1), ext(7, 2)] },
  },
  timers: [
    {
      ...timer0Config,
      TCCRA: 0x50,
      TCCRB: 0x53,
      TCNT: 0x52,
      OCRA: 0x56,
      OCRB: 0x5c,
      TIFR: 0x58,
      TIMSK: 0x59,
      TOV: 0x02,
      OCFA: 0x01,
      OCFB: 0x04,
      TOIE: 0x02,
      OCIEA: 0x01,
      OCIEB: 0x04,
      ovfInterrupt: 6,
      compAInterrupt: 13,
      compBInterrupt: 14,
      compPortA: PORTB,
      compPinA: 2,
      compPortB: PORTD,
      compPinB: 5,
      externalClockPort: PORTD,
      externalClockPin: 4,
    },
    {
      ...timer1Config,
      TCCRA: 0x4f,
      TCCRB: 0x4e,
      TCCRC: 0x42,
      TCNT: 0x4c,
      OCRA: 0x4a,
      OCRB: 0x48,
      ICR: 0x44,
      TIFR: 0x58,
      TIMSK: 0x59,
      TOV: 0x80,
      OCFA: 0x40,
      OCFB: 0x20,
      TOIE: 0x80,
      OCIEA: 0x40,
      OCIEB: 0x20,
      captureInterrupt: 3,
      compAInterrupt: 4,
      compBInterrupt: 12,
      ovfInterrupt: 5,
      compPortA: PORTB,
      compPinA: 3,
      compPortB: PORTB,
      compPinB: 4,
      externalClockPort: PORTD,
      externalClockPin: 5,
    },
  ],
  usarts: [usart(0x23, 0x22, 7, 8, 9)],
  adc: { ...adcConfig, ...tinyAdc, adcInterrupt: 0, numChannels: 0, muxChannels: {} as ADCConfig['muxChannels'] },
};

// ── ATmega128: 64-pin, ports A–G (PORTF/PORTG in extended I/O), two USARTs, Timer3, two-word vectors ──
const m128 = spare(0x1100);
const m128x = { t0a: m128(), t0b: m128(), t2a: m128(), t2b: m128(), ocr0b: m128(), ocr2b: m128(), adcsrb: m128(), didr0: m128(), twamr: m128() };
const ext128 = (n: number): AVRExternalInterrupt => ({ EICR: n < 4 ? 0x6a : 0x5a, EIMSK: 0x59, EIFR: 0x58, index: n, iscOffset: (n % 4) * 2, interrupt: 2 + 2 * n });
const PORTE = 0x23;
const usart128 = (b: { UDR: number; UCSRA: number; UCSRB: number; UBRRL: number; UBRRH: number; UCSRC: number }, rx: number): USARTConfig => ({
  ...b,
  rxCompleteInterrupt: rx,
  dataRegisterEmptyInterrupt: rx + 2,
  txCompleteInterrupt: rx + 4,
});
export const ATMEGA128: AvrChip = {
  name: 'ATmega128',
  flashBytes: 0x20000,
  sramBytes: 0x1000 + 0x20, // RAMEND 0x10FF
  ports: {
    A: port(0x39),
    B: port(0x36),
    C: port(0x33),
    D: { ...port(0x30), externalInterrupts: [ext128(0), ext128(1), ext128(2), ext128(3)] },
    E: { ...port(0x21), externalInterrupts: [null, null, null, null, ext128(4), ext128(5), ext128(6), ext128(7)] },
    F: { PIN: 0x20, DDR: 0x61, PORT: 0x62, externalInterrupts: [] },
    G: { ...port(0x63) },
  },
  timers: [
    // Timer0 is the asynchronous one here (Timer2-style prescaler); Timer2 has Timer0's.
    { ...timer0Config, ...NO_FLAGS, dividers: timer2Config.dividers, TCCRA: m128x.t0a, TCCRB: m128x.t0b, TCNT: 0x52, OCRA: 0x51, OCRB: m128x.ocr0b, TIFR: 0x56, TIMSK: 0x57, TOV: 0x01, TOIE: 0x01, OCFA: 0x02, OCIEA: 0x02, ovfInterrupt: 32, compAInterrupt: 30, compPortA: PORTB, compPinA: 4, externalClockPort: 0, externalClockPin: 0 },
    {
      ...timer1Config,
      TCCRA: 0x4f, TCCRB: 0x4e, TCCRC: 0x7a, TCNT: 0x4c, OCRA: 0x4a, OCRB: 0x48, OCRC: 0x78, ICR: 0x46, TIFR: 0x56, TIMSK: 0x57,
      TOV: 0x04, OCFB: 0x08, OCFA: 0x10, TOIE: 0x04, OCIEB: 0x08, OCIEA: 0x10, OCFC: 0, OCIEC: 0,
      captureInterrupt: 22, compAInterrupt: 24, compBInterrupt: 26, compCInterrupt: 0, ovfInterrupt: 28,
      compPortA: PORTB, compPinA: 5, compPortB: PORTB, compPinB: 6, compPortC: PORTB, compPinC: 7, externalClockPort: PORTD, externalClockPin: 6,
    },
    { ...timer2Config, ...NO_FLAGS, dividers: timer0Config.dividers, TCCRA: m128x.t2a, TCCRB: m128x.t2b, TCNT: 0x44, OCRA: 0x43, OCRB: m128x.ocr2b, TIFR: 0x56, TIMSK: 0x57, TOV: 0x40, TOIE: 0x40, OCFA: 0x80, OCIEA: 0x80, ovfInterrupt: 20, compAInterrupt: 18, compPortA: PORTB, compPinA: 7, externalClockPort: PORTD, externalClockPin: 7 },
    {
      ...timer1Config,
      TCCRA: 0x8b, TCCRB: 0x8a, TCCRC: 0x8c, TCNT: 0x88, OCRA: 0x86, OCRB: 0x84, OCRC: 0x82, ICR: 0x80, TIFR: 0x7c, TIMSK: 0x7d,
      TOV: 0x04, OCFA: 0x10, OCFB: 0x08, OCFC: 0x02, TOIE: 0x04, OCIEA: 0x10, OCIEB: 0x08, OCIEC: 0x02,
      captureInterrupt: 50, compAInterrupt: 52, compBInterrupt: 54, compCInterrupt: 56, ovfInterrupt: 58,
      compPortA: PORTE, compPinA: 3, compPortB: PORTE, compPinB: 4, compPortC: PORTE, compPinC: 5, externalClockPort: PORTE, externalClockPin: 6,
    },
  ],
  usarts: [
    usart128({ UDR: 0x2c, UCSRA: 0x2b, UCSRB: 0x2a, UBRRL: 0x29, UBRRH: 0x90, UCSRC: 0x95 }, 36),
    usart128({ UDR: 0x9c, UCSRA: 0x9b, UCSRB: 0x9a, UBRRL: 0x99, UBRRH: 0x98, UCSRC: 0x9d }, 60),
  ],
  adc: {
    ...adcConfig,
    ADMUX: 0x27, ADCSRA: 0x26, ADCSRB: m128x.adcsrb, ADCL: 0x24, ADCH: 0x25, DIDR0: m128x.didr0,
    adcInterrupt: 42, numChannels: 8, muxInputMask: 0x1f, muxChannels: muxChannels(8, 1.23, 0x1f),
    adcReferences: [ADCReference.AREF, ADCReference.AVCC, ADCReference.Reserved, ADCReference.Internal2V56],
  },
  twi: { twiInterrupt: 66, TWBR: 0x70, TWSR: 0x71, TWAR: 0x72, TWDR: 0x73, TWCR: 0x74, TWAMR: m128x.twamr },
  spi: { spiInterrupt: 34, SPCR: 0x2d, SPSR: 0x2e, SPDR: 0x2f },
  install(cpu) {
    splitTccr(cpu, 0x53, m128x.t0a, m128x.t0b);
    splitTccr(cpu, 0x45, m128x.t2a, m128x.t2b);
  },
};
