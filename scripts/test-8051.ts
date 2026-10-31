// 8051 (MCS-51 emulator, SDCC C): the trainer board's default program, arithmetic through SDCC's runtime
// (MUL/DIV, 32-bit and float library code), Timer 0 interrupts, INT0 edge counting and the UART both ways.
import { check, circuit, finish, measure } from './testkit';

const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

{
  const r = await measure(circuit((add) => add('b', '8051-dev-board')), 2.2, 2);
  check('8051 board: default program greets over the serial port', lines(r)[0] ?? '', 'Hello from the 8051 board!');
  // P2.0 toggles every 500 ms from the Timer 0 interrupt: the LED is lit about half the time.
  check('8051 board: Timer 0 interrupt blinks the P2.0 LED (mean mA)', r('b', 'led0') * 1000, 1.55, 0.35);
}

const CALC = `#include <8052.h>
volatile unsigned int edges = 0;
void int0_isr(void) __interrupt(0) { edges++; }
void putc(char c) { while (!TI); TI = 0; SBUF = c; }
void putu(unsigned long v) { char b[11]; int i = 0; do { b[i++] = '0' + v % 10; v /= 10; } while (v); while (i) putc(b[--i]); }
void puts(const char *s) { while (*s) putc(*s++); }
unsigned char rx(void) { while (!RI); RI = 0; return SBUF; }
void wait_ms(unsigned int ms) { while (ms--) { TH0 = 0xFC; TL0 = 0x66; TF0 = 0; TR0 = 1; while (!TF0); TR0 = 0; } }
void main(void) {
  unsigned long sum = 0; unsigned int i; float f = 3.14159f; __idata unsigned char *p;
  SCON = 0x50; TMOD = 0x21; TH1 = 0xFD; TR1 = 1; TI = 1;
  for (i = 1; i <= 100; i++) sum += (unsigned long)i * i;
  putu(sum); putc(' ');
  putu(1234567UL / 89); putc(' ');
  putu((unsigned long)(f * 1000.0f)); putc(' ');
  p = (__idata unsigned char *)0xF0; *p = 0xA5; putu(*p); puts("\\r\\n");
  IT0 = 1; EX0 = 1; EA = 1; edges = 0;
  wait_ms(1000);
  EX0 = 0;
  puts("edges "); putu(edges); puts("\\r\\n");
  while (1) { unsigned char c = rx(); if (c >= 'a' && c <= 'z') c -= 32; putc(c); }
}`;

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('mcu', 'at89s52-dip');
        add('ps', 'power-supply', { voltage: 5 });
        add('fg', 'function-generator', { wave: 'square', frequency: 100, amplitude: 5, offset: 2.5 });
        wire('ps:+', 'mcu:VCC');
        wire('ps:-', 'mcu:GND');
        wire('fg:OUT', 'mcu:P3.2');
        wire('fg:COM', 'mcu:GND');
      },
      { mcu: CALC },
    ),
    2,
    0.01,
    { board: 'mcu', text: 'hello', at: 1.5 },
  );
  const out = lines(r);
  check('AT89S52: sum of squares, 32-bit division, float and 256-byte RAM via SDCC', out[0] ?? '', '338350 13871 3141 165');
  // wait_ms(1000) runs a little long (loop overhead on top of 922 timer cycles per ms), as on the real chip.
  check('AT89S52: INT0 counts 100 Hz falling edges for ≈ 1 s (Timer 0 timed)', Number((out[1] ?? '').replace('edges ', '')), 101, 2);
  check('AT89S52: UART receive and echo in upper case', out[2] ?? r.serial().slice(-20), 'HELLO');
}

{
  const r = await measure(circuit((add, wire) => {
    add('mcu', 'at89s51-dip');
    add('ps', 'power-supply', { voltage: 5 });
    wire('ps:+', 'mcu:VCC');
    wire('ps:-', 'mcu:GND');
  }), 0.2);
  check('AT89S51: default program (4 KB) greets', lines(r)[0] ?? '', 'Hello from the AT89S51!');
}

finish('8051');
