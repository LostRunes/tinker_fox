// STM8 (STM8 emulator, SDCC C): both boards' default programs, then arithmetic through SDCC's runtime, the
// UART both ways, EXTI, TIM2 PWM, the ADC, EEPROM and the I²C master.
import { check, circuit, finish, measure } from './testkit';

const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

for (const [type, chip] of [['stm8s103f3-board', 'STM8S103'], ['stm8s105k4-board', 'STM8S105']]) {
  const r = await measure(circuit((add) => add('b', type)), 2.2, 2);
  check(`${chip} board: default program greets over the UART`, lines(r)[0] ?? '', `Hello from the ${chip}!`);
  // The LED toggles every 500 ms from the TIM4 interrupt: lit about half the time.
  check(`${chip} board: TIM4 interrupt blinks the LED (mean mA)`, r('b', 'led') * 1000, 1.5, 0.5);
}

const PERIPHERALS = `#include <stm8s.h>
#include <stdio.h>
volatile uint16_t ms = 0, edges = 0;
void tim4_isr(void) __interrupt(TIM4_ISR) { TIM4_SR = 0; ms++; }
void portc_isr(void) __interrupt(EXTI_PORTC_ISR) { edges++; }
int putchar(int c) { while (!(UART1_SR & (1 << UART_SR_TXE))); UART1_DR = c; return c; }
uint16_t adc(uint8_t ch) {
  uint8_t lo, hi;
  ADC_CSR = ch;
  ADC_CR2 = 1 << ADC_CR2_ALIGN;
  ADC_CR1 |= 1; // power up
  ADC_CR1 |= 1; // start
  while (!(ADC_CSR & (1 << ADC_CSR_EOC)));
  lo = ADC_DRL;
  hi = ADC_DRH;
  ADC_CSR &= ~(1 << ADC_CSR_EOC);
  return (hi << 8) | lo;
}
void main(void) {
  unsigned long sum = 0; unsigned int i; float f = 3.14159f; int s = -12345; uint16_t start;
  CLK_CKDIVR = 0;
  UART1_BRR2 = 0x0B; UART1_BRR1 = 0x08; // 115200 baud
  UART1_CR2 = (1 << UART_CR2_TEN) | (1 << UART_CR2_REN);
  TIM4_PSCR = 7; TIM4_ARR = 124; TIM4_IER = 1; TIM4_CR1 = 1;
  PC_CR2 |= 1 << 3; EXTI_CR1 = 2 << 4; // PC3 falling edges
  // TIM2 CH1 on PD4 at 25 %, TIM1 CH4 on PC4 at 75 %
  TIM2_PSCR = 0; TIM2_ARRH = 999 >> 8; TIM2_ARRL = 999 & 0xff; TIM2_CCR1H = 0; TIM2_CCR1L = 250;
  TIM2_CCMR1 = 0x60; TIM2_CCER1 = 1; TIM2_CR1 = 1;
  TIM1_ARRH = 999 >> 8; TIM1_ARRL = 999 & 0xff; TIM1_CCR4H = 750 >> 8; TIM1_CCR4L = 750 & 0xff;
  TIM1_CCMR4 = 0x60; TIM1_CCER2 = 0x10; TIM1_BKR = 0x80; TIM1_CR1 = 1;
  enableInterrupts();
  for (i = 1; i <= 100; i++) sum += (unsigned long)i * i;
  printf("%lu %lu %ld %d %ld\\r\\n", sum, 1234567UL / 89, (long)(f * 1000.0f), s / 7, (long)s * -3);
  printf("adc %u\\r\\n", adc(4));
  FLASH_DUKR = 0xAE; FLASH_DUKR = 0x56;
  while (!(FLASH_IAPSR & (1 << FLASH_IAPSR_DUL)));
  *(volatile uint8_t *)0x4000 = 0x5A;
  while (!(FLASH_IAPSR & (1 << FLASH_IAPSR_EOP)));
  FLASH_IAPSR &= ~(1 << FLASH_IAPSR_DUL);
  *(volatile uint8_t *)0x4001 = 0x77; // locked: ignored
  printf("eeprom %x %x\\r\\n", *(volatile uint8_t *)0x4000, *(volatile uint8_t *)0x4001);
  start = ms; edges = 0;
  while ((uint16_t)(ms - start) < 200);
  printf("edges %u\\r\\n", edges);
  while (1) {
    if (UART1_SR & (1 << UART_SR_RXNE)) { char c = UART1_DR; if (c >= 'a' && c <= 'z') c -= 32; putchar(c); }
  }
}`;

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('b', 'stm8s103f3-board');
        add('r1', 'resistor', { resistance: 10000 });
        add('r2', 'resistor', { resistance: 30000 });
        wire('b:3V3', 'r1:1');
        wire('r1:2', 'b:PD3');
        wire('b:PD3', 'r2:1');
        wire('r2:2', 'b:GND');
        add('fg', 'function-generator', { wave: 'square', frequency: 1000, amplitude: 3.3, offset: 1.65 });
        wire('fg:OUT', 'b:PC3');
        wire('fg:COM', 'b:GND');
        ['PD4', 'PC4'].forEach((pin, i) => {
          add(`pr${i}`, 'resistor', { resistance: 1000 });
          add(`pc${i}`, 'electrolytic', { capacitance: 10e-6 });
          wire(`b:${pin}`, `pr${i}:1`);
          wire(`pr${i}:2`, `pc${i}:+`);
          wire(`pc${i}:-`, 'b:GND');
        });
      },
      { b: PERIPHERALS },
    ),
    0.6,
    0.1,
    { board: 'b', text: 'stm8 ok', at: 0.45 },
  );
  const out = lines(r);
  check('STM8S103: 32-bit, float and signed arithmetic through SDCC printf', out[0] ?? '', '338350 13871 3141 -1763 37035');
  check('STM8S103: ADC reads a 2.475 V divider (10-bit, right aligned)', Number((out[1] ?? '').replace('adc ', '')), 767, 4);
  check('STM8S103: EEPROM written after unlock, ignored once locked', out[2] ?? '', 'eeprom 5a 0');
  check('STM8S103: EXTI on PC3 counts 1 kHz falling edges over 200 ms (TIM4 timed)', Number((out[3] ?? '').replace('edges ', '')), 200, 3);
  check('STM8S103: UART receive and echo in upper case', out[4] ?? r.serial().slice(-20), 'STM8 OK');
  check('STM8S103: TIM2 CH1 PWM 25 % on PD4 filtered (V)', r('pc0', 'v'), 0.825, 0.1);
  check('STM8S103: TIM1 CH4 PWM 75 % on PC4 filtered (V)', r('pc1', 'v'), 2.475, 0.1);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('b', 'stm8s105k4-board');
        add('ee', 'at24c256');
        wire('ee:VCC', 'b:3V3');
        wire('ee:GND', 'b:GND');
        wire('ee:SDA', 'b:PB5');
        wire('ee:SCL', 'b:PB4');
        add('pu1', 'resistor', { resistance: 4700 });
        add('pu2', 'resistor', { resistance: 4700 });
        wire('pu1:1', 'b:3V3');
        wire('pu1:2', 'b:PB5');
        wire('pu2:1', 'b:3V3');
        wire('pu2:2', 'b:PB4');
      },
      {
        b: `#include <stm8s.h>
#include <stdio.h>
int putchar(int c) { while (!(UART2_SR & (1 << UART_SR_TXE))); UART2_DR = c; return c; }
void start(void) { I2C_CR2 |= 1 << I2C_CR2_START; while (!(I2C_SR1 & (1 << I2C_SR1_SB))); }
uint8_t address(uint8_t a) {
  I2C_DR = a;
  while (!(I2C_SR1 & (1 << I2C_SR1_ADDR))) if (I2C_SR2 & (1 << I2C_SR2_AF)) { I2C_SR2 = 0; I2C_CR2 |= 1 << I2C_CR2_STOP; return 0; }
  (void)I2C_SR3;
  return 1;
}
void send(uint8_t b) { I2C_DR = b; while (!(I2C_SR1 & (1 << I2C_SR1_TXE))); }
uint8_t receive(uint8_t last) {
  if (last) { I2C_CR2 &= ~(1 << I2C_CR2_ACK); I2C_CR2 |= 1 << I2C_CR2_STOP; } else I2C_CR2 |= 1 << I2C_CR2_ACK;
  while (!(I2C_SR1 & (1 << I2C_SR1_RXNE)));
  return I2C_DR;
}
void main(void) {
  const char *msg = "STM8"; uint8_t i, tries = 0; char buf[5];
  CLK_CKDIVR = 0;
  UART2_BRR2 = 0x0B; UART2_BRR1 = 0x08;
  UART2_CR2 = 1 << UART_CR2_TEN;
  I2C_FREQR = 16; I2C_CCRL = 80; I2C_TRISER = 17; I2C_CR1 = 1;
  start(); printf("probe 0x51 %d\\r\\n", address(0x51 << 1));
  start(); address(0x50 << 1); send(0x00); send(0x10);
  for (i = 0; i < 4; i++) send(msg[i]);
  I2C_CR2 |= 1 << I2C_CR2_STOP;
  do { start(); tries++; } while (!address(0x50 << 1)); // acknowledge polling through the write cycle
  send(0x00); send(0x10);
  start(); address((0x50 << 1) | 1);
  for (i = 0; i < 4; i++) buf[i] = receive(i == 3);
  buf[4] = 0;
  printf("read %s %s\\r\\n", buf, tries > 1 ? "polled" : "no wait");
  while (1);
}`,
      },
    ),
    0.3,
  );
  const out = lines(r);
  check('STM8S105: I²C master gets a NACK from an empty address', out[0] ?? '', 'probe 0x51 0');
  check('STM8S105: I²C write, ack-polling and read back from an AT24C256', out[1] ?? out.join('|'), 'read STM8 polled');
}

finish('stm8');
