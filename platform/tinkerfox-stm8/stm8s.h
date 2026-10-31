/*
 * Tinker Fox STM8S register header for SDCC (-mstm8). The board picks the chip: STM8S103 (STM8S103F3 / STM8S003F3)
 * or STM8S105 (STM8S105K4). Registers are plain names (PB_ODR, CLK_CKDIVR, UART1_SR, TIM4_CR1...), GPIO ports are
 * also structs (GPIOB->ODR), and interrupt vectors are numbers for __interrupt(n):
 *
 *   void tim4_isr(void) __interrupt(TIM4_ISR) { TIM4_SR &= ~TIM_SR1_UIF; ... }
 */
#ifndef TINKERFOX_STM8S_H
#define TINKERFOX_STM8S_H

#include <stdint.h>

#if !defined(STM8S103) && !defined(STM8S105)
#define STM8S103
#endif

#define _SFR_(addr) (*(volatile uint8_t *)(addr))

#define enableInterrupts() __asm__("rim")
#define disableInterrupts() __asm__("sim")
#define wfi() __asm__("wfi")
#define nop() __asm__("nop")

/* ── GPIO ─────────────────────────────────────────────────────────────── */
typedef struct {
  volatile uint8_t ODR, IDR, DDR, CR1, CR2;
} GPIO_TypeDef;
#define GPIOA ((GPIO_TypeDef *)0x5000)
#define GPIOB ((GPIO_TypeDef *)0x5005)
#define GPIOC ((GPIO_TypeDef *)0x500A)
#define GPIOD ((GPIO_TypeDef *)0x500F)
#define GPIOE ((GPIO_TypeDef *)0x5014)
#define GPIOF ((GPIO_TypeDef *)0x5019)

#define PA_ODR _SFR_(0x5000)
#define PA_IDR _SFR_(0x5001)
#define PA_DDR _SFR_(0x5002)
#define PA_CR1 _SFR_(0x5003)
#define PA_CR2 _SFR_(0x5004)
#define PB_ODR _SFR_(0x5005)
#define PB_IDR _SFR_(0x5006)
#define PB_DDR _SFR_(0x5007)
#define PB_CR1 _SFR_(0x5008)
#define PB_CR2 _SFR_(0x5009)
#define PC_ODR _SFR_(0x500A)
#define PC_IDR _SFR_(0x500B)
#define PC_DDR _SFR_(0x500C)
#define PC_CR1 _SFR_(0x500D)
#define PC_CR2 _SFR_(0x500E)
#define PD_ODR _SFR_(0x500F)
#define PD_IDR _SFR_(0x5010)
#define PD_DDR _SFR_(0x5011)
#define PD_CR1 _SFR_(0x5012)
#define PD_CR2 _SFR_(0x5013)
#define PE_ODR _SFR_(0x5014)
#define PE_IDR _SFR_(0x5015)
#define PE_DDR _SFR_(0x5016)
#define PE_CR1 _SFR_(0x5017)
#define PE_CR2 _SFR_(0x5018)
#define PF_ODR _SFR_(0x5019)
#define PF_IDR _SFR_(0x501A)
#define PF_DDR _SFR_(0x501B)
#define PF_CR1 _SFR_(0x501C)
#define PF_CR2 _SFR_(0x501D)

/* ── Flash / EEPROM ───────────────────────────────────────────────────── */
#define FLASH_CR1 _SFR_(0x505A)
#define FLASH_CR2 _SFR_(0x505B)
#define FLASH_NCR2 _SFR_(0x505C)
#define FLASH_IAPSR _SFR_(0x505F)
#define FLASH_PUKR _SFR_(0x5062)
#define FLASH_DUKR _SFR_(0x5064)
#define FLASH_IAPSR_DUL 3
#define FLASH_IAPSR_EOP 2
#define FLASH_IAPSR_PUL 1
#define EEPROM_START 0x4000
#ifdef STM8S105
#define EEPROM_END 0x43FF
#else
#define EEPROM_END 0x427F
#endif

/* ── External interrupts ──────────────────────────────────────────────── */
#define EXTI_CR1 _SFR_(0x50A0)
#define EXTI_CR2 _SFR_(0x50A1)

/* ── Reset and clock ──────────────────────────────────────────────────── */
#define RST_SR _SFR_(0x50B3)
#define CLK_ICKR _SFR_(0x50C0)
#define CLK_ECKR _SFR_(0x50C1)
#define CLK_CMSR _SFR_(0x50C3)
#define CLK_SWR _SFR_(0x50C4)
#define CLK_SWCR _SFR_(0x50C5)
#define CLK_CKDIVR _SFR_(0x50C6)
#define CLK_PCKENR1 _SFR_(0x50C7)
#define CLK_CSSR _SFR_(0x50C8)
#define CLK_CCOR _SFR_(0x50C9)
#define CLK_PCKENR2 _SFR_(0x50CA)

/* ── Watchdogs and beeper ─────────────────────────────────────────────── */
#define WWDG_CR _SFR_(0x50D1)
#define WWDG_WR _SFR_(0x50D2)
#define IWDG_KR _SFR_(0x50E0)
#define IWDG_PR _SFR_(0x50E1)
#define IWDG_RLR _SFR_(0x50E2)
#define AWU_CSR1 _SFR_(0x50F0)
#define AWU_APR _SFR_(0x50F1)
#define AWU_TBR _SFR_(0x50F2)
#define BEEP_CSR _SFR_(0x50F3)

/* ── SPI ──────────────────────────────────────────────────────────────── */
#define SPI_CR1 _SFR_(0x5200)
#define SPI_CR2 _SFR_(0x5201)
#define SPI_ICR _SFR_(0x5202)
#define SPI_SR _SFR_(0x5203)
#define SPI_DR _SFR_(0x5204)
#define SPI_CR1_SPE 6
#define SPI_CR1_MSTR 2
#define SPI_CR2_SSM 1
#define SPI_CR2_SSI 0
#define SPI_SR_BSY 7
#define SPI_SR_TXE 1
#define SPI_SR_RXNE 0

/* ── I2C ──────────────────────────────────────────────────────────────── */
#define I2C_CR1 _SFR_(0x5210)
#define I2C_CR2 _SFR_(0x5211)
#define I2C_FREQR _SFR_(0x5212)
#define I2C_OARL _SFR_(0x5213)
#define I2C_OARH _SFR_(0x5214)
#define I2C_DR _SFR_(0x5216)
#define I2C_SR1 _SFR_(0x5217)
#define I2C_SR2 _SFR_(0x5218)
#define I2C_SR3 _SFR_(0x5219)
#define I2C_ITR _SFR_(0x521A)
#define I2C_CCRL _SFR_(0x521B)
#define I2C_CCRH _SFR_(0x521C)
#define I2C_TRISER _SFR_(0x521D)
#define I2C_CR1_PE 0
#define I2C_CR2_SWRST 7
#define I2C_CR2_POS 3
#define I2C_CR2_ACK 2
#define I2C_CR2_STOP 1
#define I2C_CR2_START 0
#define I2C_SR1_TXE 7
#define I2C_SR1_RXNE 6
#define I2C_SR1_STOPF 4
#define I2C_SR1_BTF 2
#define I2C_SR1_ADDR 1
#define I2C_SR1_SB 0
#define I2C_SR2_AF 2
#define I2C_SR3_TRA 2
#define I2C_SR3_BUSY 1
#define I2C_SR3_MSL 0

/* ── UART ─────────────────────────────────────────────────────────────── */
#define UART_SR_TXE 7
#define UART_SR_TC 6
#define UART_SR_RXNE 5
#define UART_SR_IDLE 4
#define UART_SR_OR 3
#define UART_CR2_TIEN 7
#define UART_CR2_TCIEN 6
#define UART_CR2_RIEN 5
#define UART_CR2_ILIEN 4
#define UART_CR2_TEN 3
#define UART_CR2_REN 2
#ifdef STM8S105
#define UART2_SR _SFR_(0x5240)
#define UART2_DR _SFR_(0x5241)
#define UART2_BRR1 _SFR_(0x5242)
#define UART2_BRR2 _SFR_(0x5243)
#define UART2_CR1 _SFR_(0x5244)
#define UART2_CR2 _SFR_(0x5245)
#define UART2_CR3 _SFR_(0x5246)
#define UART2_CR4 _SFR_(0x5247)
#define UART2_CR5 _SFR_(0x5248)
#define UART2_CR6 _SFR_(0x5249)
#else
#define UART1_SR _SFR_(0x5230)
#define UART1_DR _SFR_(0x5231)
#define UART1_BRR1 _SFR_(0x5232)
#define UART1_BRR2 _SFR_(0x5233)
#define UART1_CR1 _SFR_(0x5234)
#define UART1_CR2 _SFR_(0x5235)
#define UART1_CR3 _SFR_(0x5236)
#define UART1_CR4 _SFR_(0x5237)
#define UART1_CR5 _SFR_(0x5238)
#endif

/* ── Timers ───────────────────────────────────────────────────────────── */
#define TIM_CR1_ARPE 7
#define TIM_CR1_OPM 3
#define TIM_CR1_CEN 0
#define TIM_IER_CC3IE 3
#define TIM_IER_CC2IE 2
#define TIM_IER_CC1IE 1
#define TIM_IER_UIE 0
#define TIM_SR1_CC3IF 3
#define TIM_SR1_CC2IF 2
#define TIM_SR1_CC1IF 1
#define TIM_SR1_UIF 0
#define TIM_EGR_UG 0

#define TIM1_CR1 _SFR_(0x5250)
#define TIM1_CR2 _SFR_(0x5251)
#define TIM1_SMCR _SFR_(0x5252)
#define TIM1_ETR _SFR_(0x5253)
#define TIM1_IER _SFR_(0x5254)
#define TIM1_SR1 _SFR_(0x5255)
#define TIM1_SR2 _SFR_(0x5256)
#define TIM1_EGR _SFR_(0x5257)
#define TIM1_CCMR1 _SFR_(0x5258)
#define TIM1_CCMR2 _SFR_(0x5259)
#define TIM1_CCMR3 _SFR_(0x525A)
#define TIM1_CCMR4 _SFR_(0x525B)
#define TIM1_CCER1 _SFR_(0x525C)
#define TIM1_CCER2 _SFR_(0x525D)
#define TIM1_CNTRH _SFR_(0x525E)
#define TIM1_CNTRL _SFR_(0x525F)
#define TIM1_PSCRH _SFR_(0x5260)
#define TIM1_PSCRL _SFR_(0x5261)
#define TIM1_ARRH _SFR_(0x5262)
#define TIM1_ARRL _SFR_(0x5263)
#define TIM1_RCR _SFR_(0x5264)
#define TIM1_CCR1H _SFR_(0x5265)
#define TIM1_CCR1L _SFR_(0x5266)
#define TIM1_CCR2H _SFR_(0x5267)
#define TIM1_CCR2L _SFR_(0x5268)
#define TIM1_CCR3H _SFR_(0x5269)
#define TIM1_CCR3L _SFR_(0x526A)
#define TIM1_CCR4H _SFR_(0x526B)
#define TIM1_CCR4L _SFR_(0x526C)
#define TIM1_BKR _SFR_(0x526D)

#ifdef STM8S105
#define TIM2_CR1 _SFR_(0x5300)
#define TIM2_IER _SFR_(0x5301)
#define TIM2_SR1 _SFR_(0x5302)
#define TIM2_SR2 _SFR_(0x5303)
#define TIM2_EGR _SFR_(0x5304)
#define TIM2_CCMR1 _SFR_(0x5305)
#define TIM2_CCMR2 _SFR_(0x5306)
#define TIM2_CCMR3 _SFR_(0x5307)
#define TIM2_CCER1 _SFR_(0x5308)
#define TIM2_CCER2 _SFR_(0x5309)
#define TIM2_CNTRH _SFR_(0x530A)
#define TIM2_CNTRL _SFR_(0x530B)
#define TIM2_PSCR _SFR_(0x530C)
#define TIM2_ARRH _SFR_(0x530D)
#define TIM2_ARRL _SFR_(0x530E)
#define TIM2_CCR1H _SFR_(0x530F)
#define TIM2_CCR1L _SFR_(0x5310)
#define TIM2_CCR2H _SFR_(0x5311)
#define TIM2_CCR2L _SFR_(0x5312)
#define TIM2_CCR3H _SFR_(0x5313)
#define TIM2_CCR3L _SFR_(0x5314)

#define TIM3_CR1 _SFR_(0x5320)
#define TIM3_IER _SFR_(0x5321)
#define TIM3_SR1 _SFR_(0x5322)
#define TIM3_SR2 _SFR_(0x5323)
#define TIM3_EGR _SFR_(0x5324)
#define TIM3_CCMR1 _SFR_(0x5325)
#define TIM3_CCMR2 _SFR_(0x5326)
#define TIM3_CCER1 _SFR_(0x5327)
#define TIM3_CNTRH _SFR_(0x5328)
#define TIM3_CNTRL _SFR_(0x5329)
#define TIM3_PSCR _SFR_(0x532A)
#define TIM3_ARRH _SFR_(0x532B)
#define TIM3_ARRL _SFR_(0x532C)
#define TIM3_CCR1H _SFR_(0x532D)
#define TIM3_CCR1L _SFR_(0x532E)
#define TIM3_CCR2H _SFR_(0x532F)
#define TIM3_CCR2L _SFR_(0x5330)

#define TIM4_CR1 _SFR_(0x5340)
#define TIM4_IER _SFR_(0x5341)
#define TIM4_SR _SFR_(0x5342)
#define TIM4_EGR _SFR_(0x5343)
#define TIM4_CNTR _SFR_(0x5344)
#define TIM4_PSCR _SFR_(0x5345)
#define TIM4_ARR _SFR_(0x5346)
#else
#define TIM2_CR1 _SFR_(0x5300)
#define TIM2_IER _SFR_(0x5303)
#define TIM2_SR1 _SFR_(0x5304)
#define TIM2_SR2 _SFR_(0x5305)
#define TIM2_EGR _SFR_(0x5306)
#define TIM2_CCMR1 _SFR_(0x5307)
#define TIM2_CCMR2 _SFR_(0x5308)
#define TIM2_CCMR3 _SFR_(0x5309)
#define TIM2_CCER1 _SFR_(0x530A)
#define TIM2_CCER2 _SFR_(0x530B)
#define TIM2_CNTRH _SFR_(0x530C)
#define TIM2_CNTRL _SFR_(0x530D)
#define TIM2_PSCR _SFR_(0x530E)
#define TIM2_ARRH _SFR_(0x530F)
#define TIM2_ARRL _SFR_(0x5310)
#define TIM2_CCR1H _SFR_(0x5311)
#define TIM2_CCR1L _SFR_(0x5312)
#define TIM2_CCR2H _SFR_(0x5313)
#define TIM2_CCR2L _SFR_(0x5314)
#define TIM2_CCR3H _SFR_(0x5315)
#define TIM2_CCR3L _SFR_(0x5316)

#define TIM4_CR1 _SFR_(0x5340)
#define TIM4_IER _SFR_(0x5343)
#define TIM4_SR _SFR_(0x5344)
#define TIM4_EGR _SFR_(0x5345)
#define TIM4_CNTR _SFR_(0x5346)
#define TIM4_PSCR _SFR_(0x5347)
#define TIM4_ARR _SFR_(0x5348)
#endif

/* ── ADC ──────────────────────────────────────────────────────────────── */
#define ADC_CSR _SFR_(0x5400)
#define ADC_CR1 _SFR_(0x5401)
#define ADC_CR2 _SFR_(0x5402)
#define ADC_CR3 _SFR_(0x5403)
#define ADC_DRH _SFR_(0x5404)
#define ADC_DRL _SFR_(0x5405)
#define ADC_TDRH _SFR_(0x5406)
#define ADC_TDRL _SFR_(0x5407)
#define ADC1_CSR ADC_CSR
#define ADC1_CR1 ADC_CR1
#define ADC1_CR2 ADC_CR2
#define ADC1_DRH ADC_DRH
#define ADC1_DRL ADC_DRL
#define ADC_CSR_EOC 7
#define ADC_CSR_EOCIE 5
#define ADC_CR1_CONT 1
#define ADC_CR1_ADON 0
#define ADC_CR2_ALIGN 3

/* ── Interrupt priorities ─────────────────────────────────────────────── */
#define ITC_SPR1 _SFR_(0x7F70)
#define ITC_SPR2 _SFR_(0x7F71)
#define ITC_SPR3 _SFR_(0x7F72)
#define ITC_SPR4 _SFR_(0x7F73)
#define ITC_SPR5 _SFR_(0x7F74)
#define ITC_SPR6 _SFR_(0x7F75)
#define ITC_SPR7 _SFR_(0x7F76)
#define ITC_SPR8 _SFR_(0x7F77)

/* ── Interrupt vectors (for __interrupt(n)) ───────────────────────────── */
#define TLI_ISR 0
#define AWU_ISR 1
#define CLK_ISR 2
#define EXTI_PORTA_ISR 3
#define EXTI_PORTB_ISR 4
#define EXTI_PORTC_ISR 5
#define EXTI_PORTD_ISR 6
#define EXTI_PORTE_ISR 7
#define SPI_ISR 10
#define TIM1_OVF_ISR 11
#define TIM1_CC_ISR 12
#define TIM2_OVF_ISR 13
#define TIM2_CC_ISR 14
#define TIM3_OVF_ISR 15
#define TIM3_CC_ISR 16
#define UART1_TX_ISR 17
#define UART1_RX_ISR 18
#define I2C_ISR 19
#define UART2_TX_ISR 20
#define UART2_RX_ISR 21
#define ADC1_ISR 22
#define TIM4_ISR 23
#define FLASH_ISR 24

#endif
