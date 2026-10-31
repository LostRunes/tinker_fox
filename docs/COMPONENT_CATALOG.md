# Component catalogue

This is the checklist of parts to simulate in Tinker Fox. It was built from Indian Hobby Center's catalogue (indianhobbycenter.com, crawled 2026-10-10: about 2,830 unique product listings across 13 electronics collections), plus common parts the store lacks. Listings were cut down to distinct simulatable part types. Colour, pack-size, length, voltage-rating and brand variants of the same part are merged, but different models stay separate. Non-electronic items such as hardware, tools, cases, cables, wheels, propellers, frames and consumer gadgets are left out. `[x]` means the part already exists in the simulator. Format: `Part — interface — note`.

## Microcontrollers & dev boards

### Arduino & AVR
- [x] Arduino Uno R3 (ATmega328P) — GPIO + UART/I²C/SPI — DIP and SMD/CH340 clones included
- [x] Arduino Nano (ATmega328P, CH340) — GPIO + UART/I²C/SPI — breadboard-friendly Uno equivalent
- [x] Arduino Mega 2560 R3 — GPIO + 4×UART/I²C/SPI — 54 DIO / 16 analog; includes CH340 SMD clone
- [x] Mega2560 Pro (mini) — GPIO + UART/I²C/SPI — compact ATmega2560-16AU board
- [x] Arduino Leonardo (ATmega32U4) — GPIO + USB-HID/UART/I²C/SPI — native USB keyboard/mouse (sim: USB CDC Serial and Keyboard/Mouse HID)
- [x] Pro Micro (ATmega32U4, 5 V/16 MHz) — GPIO + USB-HID/UART/I²C/SPI — tiny Leonardo
- [x] Arduino Pro Mini (ATmega328P, 5 V/16 MHz & 3.3 V/8 MHz) — GPIO + UART/I²C/SPI — no USB, needs FTDI adapter
- [x] Arduino Due (SAM3X8E) — GPIO + UART/I²C/SPI/DAC — 3.3 V ARM Cortex-M3
- [x] Arduino UNO R4 Minima (Renesas RA4M1) — GPIO + UART/I²C/SPI/DAC/CAN — includes "UNO EK" India edition
- [x] Arduino UNO R4 WiFi (RA4M1 + ESP32-S3) — GPIO + Wi-Fi/BLE — on-board 12×8 LED matrix
- [x] Arduino UNO WiFi Rev2 (ATmega4809 + NINA-W102) — GPIO + Wi-Fi/BLE — on-board IMU
- [x] Arduino UNO Q (STM32U585 + Qualcomm QRB2210) — GPIO + Linux SBC — hybrid MCU/MPU board
- [x] Arduino Nano 33 IoT (SAMD21 + NINA-W102) — GPIO + Wi-Fi/BLE — 3.3 V, on-board IMU
- [x] Arduino Nano 33 BLE Sense Rev2 (nRF52840) — GPIO + BLE — on-board IMU, mic, env/gesture sensors
- [x] Arduino LilyPad (ATmega328P) — GPIO — round wearable board for sewn circuits
- [x] Uno/Mega + WiFi R3 combo (ATmega328P/2560 + ESP8266) — GPIO + UART-bridged Wi-Fi — DIP-switch routed serial
- [x] Digispark ATtiny85 USB board — digital/analog/PWM + V-USB — 6 I/O pins, includes "ATtiny85 mini USB" boards (sim: Serial TX on P0; no V-USB)
- [x] ATmega128 mini development board — GPIO + UART/I²C/SPI — 64-pin AVR
- [x] 8051 AT89S51/52 development board — GPIO + UART — classic 8051 trainer board

### ARM, RISC-V & other MCU boards
- [x] STM32F103C8T6 "Blue Pill" — GPIO + UART/I²C/SPI/CAN/USB — Cortex-M3, 72 MHz
- [x] STM32F401CCU6 / STM32F411CEU6 "Black Pill" — GPIO + UART/I²C/SPI/USB — Cortex-M4F
- [x] STM32F030F4P6 core board — GPIO + UART/I²C/SPI — TSSOP-20 Cortex-M0
- [x] STM32G030F6P6 mini board (7Semi Anchor) — GPIO + UART/I²C/SPI — Cortex-M0+
- [x] STM32F103 large-pin dev board (RCT6/RBT6/VET6/ZET6) — GPIO + UART/I²C/SPI/FSMC — merged 64/100/144-pin variants
- [x] STM32F407VET6 board (STM32_F4VE) — GPIO + UART/I²C/SPI/CAN — Cortex-M4F, 168 MHz
- [x] STM32 Nucleo-64 (F103RB / F401RE / F446RE and other cores: C071RB, C092RC, F030R8, F070RB, F072RB, G071RB, G491RE, L073RZ, L152RE, L412RB-P, L452RE-P, U031R8, U083RC) — GPIO + Arduino/Morpho headers — one board form, MCU selectable
- [x] STM32 Nucleo-144 (F756ZG / L4P5ZG / L552ZE-Q) — GPIO + Zio/Morpho — large Nucleo, MCU selectable
- [x] STM32 Discovery kits (F407G-DISC1, F411E-DISCO, F0-DISCOVERY) — GPIO + on-board ST-LINK — LEDs, accelerometer and audio on F4 kits
- [x] MicroPython Pyboard PYB1.1 (STM32F405) — GPIO + UART/I²C/SPI — native MicroPython
- [x] STM8S103F3P6 board (also STM8S003F3) — GPIO + UART/I²C/SPI — 8-bit STM8
- [x] STM8S105K4T6 board — GPIO + UART/I²C/SPI — larger STM8
- [x] TI MSP430 LaunchPad (MSP-EXP430G2) — GPIO + UART/I²C/SPI — ultra-low-power 16-bit
- [x] Teensy 4.0 (i.MX RT1062) — GPIO + UART/I²C/SPI/CAN/USB — 600 MHz Cortex-M7
- [x] Seeed XIAO SAMD21 — GPIO + UART/I²C/SPI/DAC — thumb-size Cortex-M0+
- [x] Raspberry Pi Pico 2 W (RP2350 + CYW43439) — GPIO + PIO/UART/I²C/SPI + Wi-Fi/BLE — dual Cortex-M33/RISC-V
- [x] RP2350A generic board (SmartElex RP2350A NEO) — GPIO + PIO/UART/I²C/SPI — no wireless
- [x] WeAct CH32V203C8T6 (RISC-V) — GPIO + UART/I²C/SPI/USB — low-cost RISC-V
- [x] BBC micro:bit V2 (nRF52833) — GPIO edge connector + BLE — 5×5 LED matrix, buttons, mic, speaker, IMU
- [x] QuickLogic Thing Plus EOS S3 (MCU + eFPGA) — GPIO + UART/I²C/SPI — SparkFun Feather-style
- [x] Vicharak Shrike-lite (MCU + FPGA) — GPIO — open-source MCU/FPGA combo
- [x] Vicharak ShrikeFi (ESP32-S3 + FPGA) — GPIO + Wi-Fi/BLE — ESP32-S3 paired with FPGA fabric

### Single-board computers
- [x] Raspberry Pi 5 (2/4/8/16 GB) — 40-pin GPIO + I²C/SPI/UART/PWM — also covers Pi 500 keyboard PC (sim: Python via Pyodide)
- [x] Raspberry Pi 4 Model B (1/2/4/8 GB) — 40-pin GPIO + I²C/SPI/UART/PWM — also covers Pi 400 keyboard PC (sim: Python via Pyodide)
- [x] Raspberry Pi 3 Model B+ — 40-pin GPIO + I²C/SPI/UART — Wi-Fi/BLE (sim: Python via Pyodide)
- [x] Raspberry Pi Zero / Zero W — 40-pin GPIO + I²C/SPI/UART — tiny Linux board (sim: as Zero 2 W, Python via Pyodide)
- [x] Raspberry Pi Compute Module 5 — board-to-board connectors — needs a carrier board
- [x] Banana Pi (M2 Berry / M4 / M5) — 40-pin GPIO — Pi-compatible header
- [x] Orange Pi (PC / 3 LTS) — 40-pin GPIO — Allwinner H3/H6
- [x] BeagleBone Black Rev C — 2×46-pin GPIO + PRU — AM335x
- [x] NVIDIA Jetson Nano / Orin Nano — 40-pin GPIO — AI edge computer
- [x] Intel Galileo Gen 2 — Arduino headers — Quark x86, legacy

### Shields, HATs & programmers
- [x] Arduino Sensor Shield V5 (and Mega Sensor Shield V2) — breakout — 3-pin G/V/S headers per I/O
- [x] Prototype shield (Uno / Mega, with mini breadboard) — breakout — solder area and breadboard
- [x] LCD Keypad Shield (16x2 + 5 buttons) — parallel LCD + analog ladder — buttons share A0
- [x] Joystick Shield (Funduino) — analog + digital — XY stick + 4 buttons
- [x] Multi-function Shield (4-digit 7-seg via 74HC595, LEDs, buzzer, pot, buttons) — digital/analog — includes 9-in-1 multifunction board
- [x] USB Host Shield (MAX3421E) — SPI — USB peripherals on Uno
- [x] W5100 Ethernet Shield (with microSD) — SPI — also Nano Ethernet shield (ENC28J60)
- [x] RAMPS 1.4 3D-printer shield (Mega) — digital/PWM — 5 stepper sockets, MOSFET heaters
- [x] Raspberry Pi GPIO T-Cobbler / multifunction expansion board — breakout — Pi header to breadboard
- [x] USBasp AVR programmer — ISP (SPI) — includes AVR USB ISP for AT89S5x
- [x] ST-LINK V2 (full & mini) — SWD — STM32/STM8 programmer
- [x] PICkit 3 — ICSP — PIC/dsPIC programmer
- [x] ULINK2 — JTAG/SWD — Keil ARM debugger
- [x] ESP-Prog — JTAG + UART — ESP32 debug/download

## Wireless & IoT

### ESP32 family
- [x] ESP32 DevKit 30-pin (WROOM-32, CP2102) — GPIO + Wi-Fi/BT — most common ESP32 board; Type-C and WROOM-32U external-antenna variants (sim: API-level core with Wi-Fi, UDP, FreeRTOS tasks and deep sleep)
- [x] ESP32 DevKitC 38-pin (WROOM-32) — GPIO + Wi-Fi/BT — full pinout variant
- [x] ESP32-WROVER DevKit (WROVER-B, PSRAM) — GPIO + Wi-Fi/BT — 38-pin with PSRAM
- [x] WEMOS D1 R32 (ESP32 in Uno form factor) — GPIO + Wi-Fi/BT — shield-compatible
- [x] WeMos LOLIN32 — GPIO + Wi-Fi/BT + LiPo charger — battery-ready ESP32
- [x] ESP32-S3 DevKitC-1 (N8R2 / N16R8) — GPIO + USB-OTG + Wi-Fi/BLE5 — dual USB-C, RGB LED (sim: incl. RGB LED)
- [x] ESP32-S3 SuperMini — GPIO + USB + Wi-Fi/BLE5 — tiny S3
- [x] ESP32-S3 camera dev board (OV2640/OV3660/OV5640) — GPIO + DVP camera + Wi-Fi/BLE — N16R8 with camera
- [x] ESP32-C3 SuperMini — GPIO + USB + Wi-Fi/BLE5 — RISC-V, includes expansion board
- [x] ESP32-C3 DevKitM-1 (and C3-M-1 dual USB-C) — GPIO + Wi-Fi/BLE5 — RISC-V devkit
- [x] Seeed XIAO ESP32C3 — GPIO + Wi-Fi/BLE5 + LiPo charger — thumb-size
- [x] ESP32-C6 DevKit (WROOM-1) — GPIO + Wi-Fi 6/BLE5/802.15.4 — Thread/Zigbee capable
- [x] ESP32-C6 SuperMini (incl. 7Semi C6 mini) — GPIO + Wi-Fi 6/BLE5/802.15.4 — tiny C6
- [x] ESP32-C6 1.47" LCD board (172×320) — GPIO + SPI LCD + Wi-Fi 6 — Waveshare display board
- [x] ESP32-CAM (AI-Thinker, OV2640; OV3660/OV5640 options) — Wi-Fi + DVP camera + microSD — includes ESP32-CAM-MB USB base and WROVER-CAM (sim: board, LEDs and the OV2640 camera)
- [x] LILYGO TTGO T-Display (1.14" ST7789) — GPIO + SPI LCD + Wi-Fi/BT — two buttons
- [x] LILYGO T-QT Pro (ESP32-S3, 0.85" LCD) — GPIO + SPI LCD + Wi-Fi/BLE — keychain-size
- [x] Waveshare ESP32-S3 1.28" round LCD (GC9A01) — SPI LCD + Wi-Fi/BLE — round watch-style display
- [x] LILYGO TTGO T-Call (ESP32 + SIM800L) — GPIO + GSM/GPRS + Wi-Fi — includes V1.3/V1.4
- [x] LILYGO T-SIM7000G (ESP32-WROVER + SIM7000G) — LTE-M/NB-IoT + GPS — 18650 holder, solar input
- [x] LILYGO TTGO T-Beam (ESP32 + SX127x LoRa + GPS) — LoRa + GPS + Wi-Fi/BT — 433/868 MHz, 18650 holder
- [x] Heltec WiFi LoRa 32 V3 (ESP32-S3 + SX1262 + 0.96" OLED) — LoRa + Wi-Fi/BLE — Meshtastic-ready
- [x] Heltec Wireless Stick / Stick Lite V3 (ESP32-S3 + SX1262) — LoRa + Wi-Fi/BLE — 0.49" OLED on Stick
- [x] LILYGO TTGO T8 / T-Energy (ESP32-WROVER + 18650) — GPIO + Wi-Fi/BT — PSRAM, battery holder, also the "ESP32 18650 shield" board
- [x] LILYGO T-HiGrow (ESP32 + soil/DHT11/BME280/light) — Wi-Fi/BT + analog — plant monitor
- [x] ESP32D + 0.96" OLED board — GPIO + I²C OLED + Wi-Fi/BT — WEMOS-style OLED board

### ESP8266 family
- [x] ESP-01 / ESP-01S (ESP8266) — UART (AT) + 2 GPIO — includes ESP-01 breadboard adapter and USB programmer (sim: runs sketches; the esp-01-at part runs ESP-AT firmware)
- [x] ESP-12E / ESP-12F module — GPIO + UART — bare SMD module
- [x] NodeMCU ESP8266 (v2 CP2102 / v3 CH340 / CH9102) — GPIO + Wi-Fi — includes NodeMCU baseboard
- [x] Wemos D1 Mini (ESP8266) — GPIO + Wi-Fi — shield ecosystem
- [x] Wemos D1 R2 (ESP8266, Uno form factor) — GPIO + Wi-Fi — Uno-shaped
- [x] Witty Cloud (ESP-12F + LDR + RGB LED) — GPIO + Wi-Fi — beginner board
- [x] NodeMCU ESP8266 + 0.96" OLED board — GPIO + I²C OLED + Wi-Fi — integrated display
- [x] ESP8266 1.28" round TFT board (GC9A01) — SPI LCD + Wi-Fi — round display board
- [x] ESP8266 weather-station dev board (IoT dev kit) — GPIO + Wi-Fi — includes the hygrometer kit board

### Bluetooth & 2.4 GHz
- [x] HC-05 Bluetooth Classic (master/slave) — UART — AT mode via KEY/EN pin
- [x] HC-06 Bluetooth Classic (slave) — UART — 4-pin and 6-pin variants
- [x] HM-10 BLE 4.0 (CC2541) — UART — iBeacon capable
- [x] Ai-Thinker TB-02 BLE 5.0 Mesh — UART — mesh controller
- [x] Ai-Thinker Ai-WB2-12F (BL602) — UART/GPIO + Wi-Fi/BLE — RISC-V module kit
- [x] Pro Micro nRF52840 (nice!nano-style) — GPIO + BLE — keyboard-builder favourite
- [x] nRF51822 + LIS3DH wearable module — BLE + I²C — beacon with accelerometer
- [x] WeAct CH582F (RISC-V BLE 5) — GPIO + BLE — WCH BLE MCU
- [x] SmartElex IN100 NanoBeacon board — BLE advertising — coin-cell beacon
- [x] nRF24L01+ 2.4 GHz transceiver — SPI — includes PA+LNA SMA version and 8-pin socket adapter

### Sub-GHz RF & LoRa
- [x] 433 MHz ASK transmitter + receiver pair (FS1000A / XY-MK-5V) — digital — includes 315 MHz and 27 MHz versions
- [x] RF encoder/decoder board (HT12E/HT12D) — digital (4-bit parallel) — pairs with ASK modules
- [x] 433 MHz 4-button RF remote + receiver (2262/2272, momentary/latching) — digital — key-fob remote
- [x] LoRa SX1278 (Ai-Thinker Ra-01 / Ra-02) — SPI — 433 MHz LoRa
- [x] Ebyte E32-433T30S LoRa — UART — transparent serial LoRa, 5 km class
- [x] Ai-Thinker RA-08 (ASR6601) LoRaWAN — UART (AT) — 915 MHz LoRaWAN SoC
- [x] Seeed LoRa-E5 dev kit (STM32WLE5) — UART (AT) — LoRaWAN module
- [x] Waveshare SX1262 LoRa HAT (Raspberry Pi) — UART — 915 MHz HAT

### Zigbee, cellular & GPS
- [x] XBee S1 (802.15.4) — UART — includes XBee USB explorer (FT232RL) and XBee shield
- [x] CC2530 Zigbee UART module — UART — Zigbee core module
- [x] SIM800L GSM/GPRS — UART (AT) — includes 5 V V2 board
- [x] SIM800A / SIM800C GSM board — UART (AT) — includes SIM800C USB stick and BT/TTS variants
- [x] SIM900 / SIM900A GSM (module & Arduino shield) — UART (AT) — classic GSM shield
- [x] SIM300 GSM modem — UART/RS232 (AT) — legacy modem
- [x] SIM808 / SIM868 GSM + GPS — UART (AT) — GSM with GNSS
- [x] SIM A7670C 4G LTE Cat-1 — UART (AT) — 4G replacement for SIM800
- [x] SIM7600EI 4G LTE + GPS — UART (AT) — LTE Cat-4 modem
- [x] Ai-Thinker A9 / A9G GSM + GPRS + GPS board — UART (AT) — low-cost GSM/GPS
- [x] u-blox NEO-6M GPS — UART (NMEA) — includes built-in-compass variant
- [x] u-blox NEO-7M GPS — UART (NMEA) — GPS/GLONASS
- [x] SIM28 GPS receiver (TTL + RS232) — UART (NMEA) — standalone GPS

### RFID, NFC, IR & wired networking
- [x] MFRC522 13.56 MHz RFID reader/writer (RC522, mini RC522) — SPI — MIFARE S50
- [x] 125 kHz USB RFID reader (EM4100) — USB-HID — keyboard-emulating reader
- [x] RFID tags/cards (125 kHz EM4100, 13.56 MHz MIFARE S50/NFC) — passive tag — simulated token objects
- [x] IR remote control (NEC, 17/21-key) — IR — pairs with TSOP1838 receiver; includes Arduino IR kit
- [x] ENC28J60 Ethernet module — SPI — 10 Mbit, software TCP/IP
- [x] W5100 Ethernet module — SPI — hardware TCP/IP
- [x] W5500 Ethernet module — SPI — hardware TCP/IP, 8 sockets

## Sensors

### Distance, proximity & presence
- [x] HC-SR04 ultrasonic (incl. RCWL-9610 HC-SR04 design) — digital (trig/echo) — 2–400 cm
- [x] HY-SRF05 ultrasonic — digital (trig/echo, 1-pin mode) — 5-pin SR04 upgrade
- [x] US-100 ultrasonic (temperature compensated) — UART / digital — jumper-selectable mode
- [x] US-015 ultrasonic — digital (trig/echo) — high-precision SR04 alternative
- [x] RCWL-1670 ultrasonic (3–5 V, waterproof) — digital (trig/echo) — 3.3 V-friendly
- [x] RCW-0001 mini ultrasonic — digital (trig/echo) — ultra-small 1 cm min
- [x] JSN-SR04T / SR04T waterproof ultrasonic — digital (trig/echo) — separate probe on cable
- [x] GY-US42 ultrasonic — I²C / UART / PWM — long-range
- [x] MaxBotix HRLV-EZ (MB1013 / MB1043) — analog / PWM / UART — 1 mm resolution
- [x] MaxBotix HRXL-MaxSonar-WR (MB7360 / MB7366) — analog / PWM / UART — weather-resistant
- [x] DFRobot URM09 analog ultrasonic — analog — 2–500 cm
- [x] DFRobot underwater ultrasonic (6 m, IP68) — UART — submerged obstacle sensing
- [x] 40 kHz ultrasonic transducer pair (10/16 mm, open & sealed) — analog — bare TX/RX transducers
- [x] Sharp GP2Y0A21YK0F (10–80 cm) — analog — IR triangulation
- [x] Sharp GP2Y0A41SK0F (4–30 cm) — analog — short-range IR
- [x] Sharp GP2Y0E03 (4–50 cm) — I²C / analog — digital IR rangefinder
- [x] VL53L0X ToF laser ranging (GY-53, Tiny LiDAR, TOF200C; VL53L1X variant) — I²C — up to 2 m
- [x] VL6180X ToF ranging + ambient light — I²C — 0–20 cm
- [x] TOF10120 laser ranging — UART / I²C — 10–180 cm
- [x] Benewake TF-Luna — UART / I²C — 8 m single-point LiDAR
- [x] Benewake TFMini-S / TFMini Plus — UART / I²C — 12 m LiDAR, Plus is IP65
- [x] Waveshare laser distance sensor — UART — long-range laser module
- [x] YDLIDAR X2 360° scanner — UART — 2D LiDAR for ROS
- [x] IR obstacle sensor FC-51 (incl. MK00169 mini) — digital — LM393 comparator
- [x] IR obstacle sensor KY-032 (modulated, TSOP) — digital — enable pin, sunlight-robust
- [x] E18-D80NK adjustable IR proximity switch — digital (NPN) — 3–80 cm
- [x] TCRT5000 reflective sensor (bare & module) — analog / digital — line following
- [x] IR line-sensor array 3/4/5/8-channel (TCRT5000-based, incl. 5-ch with bump switch) — digital / analog — line follower arrays
- [x] Cytron Maker Line — analog / digital — 5-sensor line array with calibration
- [x] SmartElex RLS-08 line array (RLS-05/RLS-06 variants) — analog / digital — 8-ch
- [x] Inductive proximity sensor (LJ12A3-4-Z/BX, SN04-N, LJ18A3-8; NPN/PNP) — digital (open-collector) — metal detection, 6–36 V
- [x] Capacitive proximity sensor LJC18A3-B-Z/BY — digital (PNP) — non-metal detection
- [x] Photoelectric sensor E3F-DS30C4 (diffuse, NPN/PNP) — digital — 30 cm industrial
- [x] IR beam-break barrier (SL-19500, ABT-100 dual beam, 4-beam fence) — digital (relay/NPN) — perimeter alarm
- [x] PIR motion sensor HC-SR501 — digital — adjustable delay/sensitivity
- [x] HC-SR505 mini PIR — digital — fixed 8 s hold
- [x] AM312 micro PIR — digital — 3.3 V tiny PIR
- [x] MH-SR602 mini PIR — digital — low-power mini PIR
- [x] RCWL-0516 microwave radar — digital — Doppler motion through plastic
- [x] HB100 10.525 GHz Doppler radar (incl. MH-100X) — analog (IF output) — speed/motion
- [x] CDM324 24 GHz radar — analog (IF) — Doppler motion
- [x] HLK-LD2410 / LD2410C 24 GHz presence radar — UART + digital — static human presence
- [x] HLK-LD2420 24 GHz micro-motion radar — UART + digital — micro-motion presence
- [x] APDS-9960 RGB + gesture + proximity (GY-9960) — I²C — swipe gestures
- [x] APDS-9930 / APDS-9900 proximity + ambient light — I²C — phone-style prox sensor
- [x] Optical flow sensor V1.0 (PMW3901-class) — SPI — drone position hold

### Temperature & humidity
- [x] DHT11 — one-wire (proprietary) — bare and module
- [x] DHT22 / AM2302 — one-wire (proprietary) — bare and module
- [x] AM2301 / AM2120 encased probe — one-wire (proprietary) — wired DHT21-class
- [x] AM2301B (AHT20-based) — I²C — encased I²C probe
- [x] AHT25 (also AHT21) — I²C — low-cost digital RH/T
- [x] SHT3x (SHT31-D / SHT35-D) — I²C — high-accuracy RH/T
- [x] SHT4x (SHT40 / SHT45) — I²C — newest Sensirion RH/T, includes 7Semi probe
- [x] HR202 humidity resistor module — analog / digital — resistive humidity
- [x] LM35 — analog — 10 mV/°C, bare and module
- [x] LM335 / LM235 — analog — 10 mV/K Zener-type temperature sensor
- [x] LM75 (CJMCU-75) — I²C — digital thermometer with alarm
- [x] MCP9808 — I²C — ±0.25 °C precision
- [x] DS18B20 (TO-92, module, waterproof probe) — one-wire — addressable bus
- [x] NTC thermistor module (KY-013 analog, KY-028 digital) — analog / digital — 10 kΩ NTC
- [x] MLX90614 contactless IR thermometer — I²C (SMBus) — object + ambient
- [x] MAX6675 + K-type thermocouple — SPI — 0–1024 °C
- [x] K-type thermocouple probe (bare) — analog (µV) — needs amplifier
- [x] MAX31865 RTD converter + PT100/PT1000 probe — SPI — 2/3/4-wire RTD

### Pressure, weight & force
- [x] BMP180 (also BMP085) — I²C — barometer/altimeter
- [x] BMP280 — I²C / SPI — barometer
- [x] BME280 (3.3 V 6-pin & 5 V 4-pin) — I²C / SPI — pressure + RH + temperature
- [x] BMP388 (CJMCU-388) — I²C / SPI — 24-bit low-noise barometer
- [x] MS5611 (GY-63) — I²C / SPI — 10 cm altimeter resolution
- [x] MPL3115A2 — I²C — altimeter with altitude output
- [x] MPX10DP differential pressure — analog (mV bridge) — 0–10 kPa
- [x] 0–40 kPa air-pressure module (water-level controller, HX710B) — digital (2-wire) — tank level via air pressure
- [x] Stainless pressure transducer 0.5–4.5 V (1.2 / 3 MPa) — analog — liquid/gas pressure
- [x] 4–20 mA pressure transmitter BP-801 (0–6 MPa) — analog (current loop) — industrial
- [x] Load cell bar type (1/3/5/10/20/40 kg) and 50 kg half-bridge — analog (mV bridge) — pair with HX711
- [x] HX711 24-bit load-cell amplifier — digital (2-wire) — includes digital-display scale module
- [x] CS1238 24-bit dual-channel ADC — digital (2-wire) — HX711 alternative
- [x] BF350 strain gauge (350 Ω) — analog (bridge) — bare foil gauge
- [x] FSR force-sensitive resistor (FSR402 round, FSR406 square, small, 40 mm) — analog — 0.1–10 kg force
- [x] Flex sensor (2.2" / 4.5") — analog — bend-to-resistance

### Gas, air quality & particulates
- [x] MQ-2 smoke/LPG/H₂ — analog + digital — bare and module
- [x] MQ-3 alcohol — analog + digital — breathalyser
- [x] MQ-4 methane/CNG — analog + digital — natural gas
- [x] MQ-5 LPG/natural gas — analog + digital — LPG
- [x] MQ-6 LPG/isobutane/propane — analog + digital — LPG
- [x] MQ-7 carbon monoxide — analog + digital — needs heater cycling
- [x] MQ-8 hydrogen — analog + digital — H₂
- [x] MQ-9 CO + combustible gas — analog + digital — CO/CH₄/LPG
- [x] MQ-135 air quality (NH₃/NOx/CO₂/benzene) — analog + digital — bare and module
- [x] MQ-136 hydrogen sulphide — analog + digital — H₂S
- [x] MQ-137 ammonia — analog + digital — NH₃
- [x] MP-503 / MP-135 air-quality sensor (incl. Winsen ZP07-MP503 module) — analog / UART — VOC
- [x] MP-4 combustible gas — analog — methane
- [x] MiCS-5524 CO/H₂/CH₄ — analog — MEMS gas
- [x] SGP30 TVOC/eCO₂ — I²C — MOX with baseline
- [x] ENS160 + AHT21 combo — I²C — AQI/TVOC/eCO₂ + RH/T
- [x] AGS10 TVOC — I²C — low-cost TVOC
- [x] GP2Y1010AU0F dust sensor — analog (pulsed LED) — PM2.5 optical
- [x] DSM501A dust sensor — digital (PWM low-pulse ratio) — PM1/PM2.5

### Light, colour & UV
- [x] LDR / photoresistor (5–20 mm) — analog — bare
- [x] LDR module (3-pin & 4-pin) — analog + digital — comparator output
- [x] BH1750 (GY-30) — I²C — lux meter
- [x] TSL2561 (GY-2561) — I²C — broadband + IR lux
- [x] TSL2584 — I²C — ambient light
- [x] VEML7700 — I²C — high-dynamic-range lux
- [x] TEMT6000 — analog — phototransistor light sensor
- [x] GUVA-S12SD UV sensor — analog — UV index
- [x] TCS3200 colour sensor (GY-31, incl. 4-bit colour module) — digital (frequency out) — RGB via filters
- [x] TCS34725 / TCS3472 colour sensor — I²C — RGBC with IR filter
- [x] AS726X spectral sensor (SparkFun) — I²C / UART — 6-channel spectral

### Motion, orientation & magnetic
- [x] MPU6050 6-DoF IMU (GY-521) — I²C — accel + gyro
- [x] GY-25 tilt module (MPU6050 + MCU) — UART — outputs Euler angles
- [x] MPU9250 / MPU9255 9-DoF — I²C / SPI — accel + gyro + mag
- [x] BMI160 6-DoF — I²C / SPI — low-power IMU
- [x] LSM6DS3 6-DoF — I²C / SPI — accel + gyro + FIFO
- [x] ADXL345 accelerometer (GY-291; ADXL346 variant) — I²C / SPI — 3-axis digital
- [x] ADXL335 accelerometer — analog — 3-axis ±3 g
- [x] MMA8452 accelerometer (GY-45) — I²C — 3-axis digital
- [x] LIS3DH accelerometer — I²C / SPI — low-power 3-axis
- [x] MMA9555L pedometer accelerometer — I²C — step counting
- [x] L3G4200D gyroscope (GY-50) — I²C / SPI — 3-axis gyro
- [x] ENC-03 analog gyroscope (GY-35) — analog — single-axis rate gyro
- [x] HMC5883L magnetometer — I²C — 3-axis compass
- [x] QMC5883L magnetometer (GY-271) — I²C — common HMC5883L substitute
- [x] HMC5983 magnetometer (GY-282) — I²C / SPI — temperature-compensated compass
- [x] LSM303DLHC accel + compass (GY-511) — I²C — e-compass
- [x] MLX90393 3D Hall sensor — I²C / SPI — 3D magnetic position
- [x] GY-87 / GY-88 10-DoF (MPU6050 + HMC5883L + BMP180/BMP085) — I²C — IMU + baro
- [x] GY-85 9-DoF (ITG3205 + ADXL345 + HMC5883L) — I²C — 9-axis
- [x] HDPM01 barometer + compass module — I²C — combined
- [x] RPI-1031 4-direction tilt sensor — digital (2-bit) — detects tilt direction
- [x] Hall sensor A3144 (incl. KY-035 module) — digital — unipolar switch
- [x] 49E linear Hall sensor (incl. KY-024 / LM393 linear Hall modules) — analog + digital — field strength
- [x] Reed switch (14–52 mm NO/NC/SPDT, KY-021 module, MC-38 door contact) — digital — magnet-operated
- [x] Tilt switch SW-520D (incl. ball-tilt and KY-027 magic-cup modules) — digital — orientation
- [x] SW-420 vibration sensor module (incl. vehicle shock module) — digital — spring vibration switch
- [x] 801S vibration sensor — analog / digital — high-sensitivity vibration
- [x] Piezo vibration sensor (MEAS LDT0, piezo knock module) — analog — film/disc vibration
- [x] KY-031 knock/tap sensor — digital — spring knock switch
- [x] Rotary encoder module (KY-040 / M274, with push switch) — digital (quadrature) — 20 detents
- [x] Slot-type optical speed sensor (FC-03/FC-33 groove coupler) + encoder disc — digital — wheel RPM

### Current, voltage & power
- [x] ACS712 Hall current sensor (5 A / 20 A / 30 A) — analog — bidirectional AC/DC
- [x] INA219 (CJMCU-219) — I²C — high-side V/I/P, 26 V
- [x] INA226 — I²C — 36 V V/I/P with alert
- [x] INA3221 3-channel — I²C — triple V/I monitor
- [x] INA169 (GY-169) — analog — high-side current
- [x] MAX471 (GY-471) — analog — 3 A high-side current
- [x] ZMCT103C AC current transformer module (HW-670) — analog — 5 A mains current
- [x] ZMPT101B AC voltage sensor — analog — mains voltage
- [x] SCT-013 split-core CT (15/30/50/60/100 A) — analog (current or 1 V out) — non-invasive mains current
- [x] 25 V voltage sensor (divider module) — analog — 5:1 divider
- [x] 4–20 mA to 5 V converter board — analog — current-loop input

### Sound & audio input
- [x] Sound sensor KY-038 (incl. LM393 microphone modules) — analog + digital — electret + comparator
- [x] MAX4466 electret mic amplifier — analog — adjustable gain
- [x] MAX9814 mic amplifier with AGC — analog — auto gain control
- [x] MAX9813H mic amplifier (CJMCU-9813) — analog — fixed gain
- [x] MCP6022 silicon mic module — analog — rail-to-rail amplified MEMS mic
- [x] INMP441 MEMS microphone — I²S — digital audio
- [x] Elechouse Voice Recognition Module V3 — UART — 80 trainable commands
- [x] Ai-Thinker VC-02 offline speech recognition — UART — fixed-command ASR
- [x] ASR-PRO offline speech recognition board — UART / GPIO — programmable ASR

### Liquid, soil & water
- [x] Soil moisture sensor (resistive, YL-69/FC-28) — analog + digital — fork probe
- [x] Capacitive soil moisture sensor v1.2 — analog — corrosion resistant
- [x] Rain sensor (FC-37) — analog + digital — drop detection board
- [x] Water level sensor (depth strip) — analog — trace-style
- [x] Float switch (vertical, side-mount, ball float) — digital — tank level
- [x] XKC-Y26 non-contact liquid level (incl. 24 V capacitive contactless) — digital (NPN) — through-wall sensing
- [x] T30 optical liquid level sensor — digital — prism-type
- [x] YF-S201 Hall water-flow sensor (incl. YF-S401/S402, YF-B1/B3, FS400A, YFDN40, brass ¼–1") — digital (pulse) — L/min via pulse rate
- [x] pH sensor kit (PH-4502C module + BNC electrode) — analog — 0–14 pH
- [x] 4-in-1 pH module (TTL) — UART — pH + temp
- [x] TDS meter V1.0 — analog — water conductivity
- [x] Turbidity sensor — analog + digital — water clarity
- [x] Soil NPK sensor (RS485) — UART (RS485/Modbus) — N/P/K
- [x] 7-in-1 soil sensor (NPK/pH/EC/moisture/temp, RS485; incl. soil temp/RH probe) — UART (RS485/Modbus) — agriculture probe

### Biometric & medical
- [x] MAX30100 pulse oximeter — I²C — SpO₂ + HR
- [x] MAX30102 pulse oximeter (incl. HW-605) — I²C — SpO₂ + HR, better LEDs
- [x] Pulse sensor (PulseSensor / KY-039 finger) — analog — PPG heartbeat
- [x] AD8232 ECG front end (incl. ECG shield with electrodes) — analog — single-lead ECG
- [x] EMG muscle sensor V3 — analog — muscle activity envelope
- [x] GSR skin conductance sensor (Grove V2 / CJMCU-6701) — analog / SPI — galvanic skin response
- [x] Eye-blink IR sensor (incl. eyeball-motion sensor) — digital / analog — IR reflective on glasses frame
- [x] Optical fingerprint sensor (R307 / AS608 / DY50) — UART — enrol/search templates

### Touch, flame & miscellaneous
- [x] TTP223 capacitive touch (1-ch) — digital — toggle/momentary jumpers
- [x] TTP224 4-channel touch — digital — 4 outputs
- [x] TTP226 8-channel touch — digital — 8 outputs
- [x] TTP229 16-channel touch — digital (2-wire serial) / I²C — keypad-style
- [x] MPR121 12-channel capacitive touch — I²C — electrode inputs
- [x] KY-036 metal touch sensor — analog + digital — body-touch detection
- [x] Capacitive touch pad (disk) — digital — panel touch electrode
- [x] Flame sensor (IR, 1-channel) — analog + digital — 760–1100 nm
- [x] 5-channel flame sensor — analog/digital ×5 — wide-angle fire direction
- [x] Metal detector module (non-contact induction, incl. DIY kit) — digital — proximity metal detection
- [x] Coin acceptor (multi-coin, programmable) — digital (pulse) — vending machines
- [x] DTMF decoder MT8870 (IC & module) — digital (4-bit + StD) — phone-tone decoding

### Cameras
- [x] Raspberry Pi Camera Module 3 (standard / wide / NoIR) — MIPI-CSI — 12 MP autofocus
- [x] Raspberry Pi Camera V2 8 MP (IMX219, incl. NoIR and Waveshare IMX219) — MIPI-CSI — fixed focus
- [x] Raspberry Pi High Quality Camera (IMX477) — MIPI-CSI — C/CS lens mount
- [x] Raspberry Pi 5 MP camera (OV5647) — MIPI-CSI — budget Pi camera
- [x] OV2640 / OV3660 / OV5640 DVP camera module — DVP (parallel) + SCCB/I²C — used on ESP32-CAM boards

## Displays & LEDs

### Discrete LEDs & lighting
- [x] LED 5 mm (all colours, clear and diffused) — digital — includes 500-pc kit
- [x] LED 3 mm (all colours) — digital — smaller footprint
- [x] LED 8 mm (all colours) — digital — larger footprint
- [x] RGB LED 5 mm (common anode / common cathode) — PWM ×3 — 4-pin
- [x] Auto-flashing RGB LED (2-pin) and 3/7-colour flashing modules — power — built-in colour-cycle IC
- [x] SMD LED (1206) — digital — surface-mount indicator
- [x] High-power LED 1 W / 3 W (star or long-pin), incl. 20 W COB — power (constant current) — needs driver/heatsink
- [x] IR illuminator LED board (36-LED, 3 W night-vision for Pi camera) — power — 850 nm illumination
- [x] Laser diode module 650 nm 5 mW (KY-008; dot/cross/line, incl. bare diode) — digital — red laser
- [x] LED traffic-light module (R/Y/G) — digital ×3 — common-cathode module
- [x] 8-LED display board (3 mm) — digital ×8 — LED row breakout
- [x] Miniature incandescent lamp (2.5–3.8 V torch bulb) — power — filament lamp with warm-up
- [x] 12 V LED strip, single colour (2835/5050/neon flex) — power (PWM-dimmable) — needs MOSFET driver

### Addressable LEDs
- [x] NeoPixel WS2812B (strips, 8/12/16/24-LED rings, 5×5 matrix, 8-LED stick, CJMCU-123 single) — one-wire (800 kHz) — 5 V addressable
- [x] WS2811 12 V addressable strip — one-wire (800 kHz) — 3 LEDs per IC

### Segment & matrix displays
- [x] 7-segment display, single digit (CA/CC: LT542/LT543, 1026, R0601/R0603) — digital ×8 — 0.56"
- [x] Multi-digit 7-segment (2-digit 056CA, 4-digit SR410568, 6-digit 3661BS) — digital (multiplexed) — needs scanning
- [x] TM1637 4-digit display — digital (2-wire) — clock colon
- [x] TM1638 8-digit + 8 LED + 8 key board — digital (3-wire) — LED&KEY module
- [x] MAX7219 8-digit 7-segment module — SPI — daisy-chainable
- [x] MAX7219 8×8 dot-matrix module (incl. 4-in-1 and 8-in-1 cascades) — SPI — scrolling text
- [x] 8×8 LED dot matrix, bare (1088AS) — digital (row/col) — needs drivers
- [x] P10 single-colour LED panel 32×16 (DIP/SMD, HUB12) — digital (HUB12 shift) — scrolling signboards
- [x] P10 RGB LED panel (HUB75) — digital (HUB75) — full-colour matrix
- [x] LED bar graph (10-segment) — digital ×10 — not stocked by IHC

### Character LCDs
- [x] LCD 16x2 (HD44780, parallel and I²C PCF8574 backpack) — digital (4/8-bit) / I²C — blue/yellow backlight
- [x] LCD 20x4 (HD44780, parallel and I²C) — digital (4/8-bit) / I²C — includes JHD 20x4
- [x] RGB-backlight 1602 LCD + keypad plate (I²C) — I²C — Pi plate with 5 buttons
- [x] RepRap Discount Smart Controller (2004 LCD + encoder + SD) — digital + SPI — RAMPS display

### OLED, TFT & e-paper
- [x] SSD1306 0.96" OLED 128×64 (I²C 4-pin; 7-pin SPI/I²C variant) — I²C / SPI — white/blue
- [x] SSD1306 0.91" OLED 128×32 — I²C — bar-shaped OLED
- [x] 0.66" OLED 64×48 (SSD1306) — I²C — Wemos-size OLED
- [x] SH1106 1.3" OLED 128×64 — I²C — larger OLED
- [x] SSD1309 1.54" OLED 128×64 — SPI — 7-pin
- [x] ST7735 1.8" TFT 128×160 — SPI — colour TFT
- [x] ILI9225 2.0" TFT 176×220 — SPI — colour TFT
- [x] ST7789V 2.0" TFT 240×320 (with SD) — SPI — IPS colour
- [x] ILI9341 SPI TFT 2.4" / 2.8" / 3.2" 240×320 (with XPT2046 touch on touch versions) — SPI — most common colour TFT
- [x] ILI9488 3.5" SPI TFT 480×320 with touch — SPI — large SPI display
- [x] 2.4" / 2.8" TFT Uno shield (ILI9341-class parallel, resistive touch; incl. Waveshare 2.8" shield) — 8-bit parallel + analog touch — mcufriend-style
- [x] 3.5" ILI9486 Uno TFT shield 480×320 with touch — 8-bit parallel — large Uno shield
- [x] 3.5" Raspberry Pi SPI touch LCD (ILI9486 + XPT2046) — SPI — Pi GPIO display
- [x] GC9A01 1.28" round TFT 240×240 — SPI — round IPS
- [x] Waveshare 2.9" e-paper (SSD1680-class) — SPI — 296×128 e-ink
- [x] DWIN 2.4" smart HMI touch LCD (DMG32240C024) — UART — serial HMI
- [x] HDMI touch display 5" / 7" / 10.1" (800×480 – 1024×600) — HDMI + USB touch — Pi monitor
- [x] Official Raspberry Pi 7" touch display — DSI + I²C touch — capacitive

## Motors, drivers & actuators

### Servos
- [x] SG90 micro servo (180°) — PWM — 9 g plastic gear
- [x] MG996R standard servo (180°) — PWM — metal gear
- [x] MG90S metal-gear micro servo — PWM — 9 g metal gear
- [x] MG995 standard servo — PWM — predecessor of MG996R
- [x] MG958 high-torque digital servo — PWM — 15–20 kg·cm
- [x] Futaba S3003 — PWM — classic standard servo
- [x] EMAX ES3003 / ES3004 — PWM — 17 g, 3.5 kg
- [x] High-torque digital servo 16–80 kg (JX PDI-6221MG, DS3218-class 20/25/35/40/60/80 kg, CYS-S8218) — PWM — large robot arms
- [x] Continuous-rotation servo (SG90/MG90S/MG995/MG996R 360°) — PWM (speed/direction) — wheel drive
- [x] PCA9685 16-ch PWM/servo driver — I²C — 12-bit PWM
- [x] Servo tester (CCPM, 1–3 ch, incl. 8-ch Cellmeter) — PWM generator — manual/neutral/sweep modes

### DC motors
- [x] DC gear motor (BO/TT yellow, Johnson side-shaft, centre-shaft, rectangular gearbox; 3.5–1000 RPM) — power — needs H-bridge
- [x] N20 micro metal gear motor (6/12 V, 15–600 RPM) — power — tiny gear motor
- [x] DC hobby motor (130-size toy motor, RF-300) — power — 3–6 V
- [x] Brushed DC motor RS-280 / RS-385 / RS-555 / RS-755 / RS-775 — power — 6–24 V high-speed
- [x] E-bike brushed motor (MY1016 / MY1016Z / MY6812, 150–350 W) — power — 12/24 V
- [x] BLDC hub motor kit (24/36/48 V, 350–1000 W) — 3-phase + Hall — e-bike conversion with controller
- [x] Vibration motor (coin 1027, cylinder ERM, R140, incl. vibration motor module) — power / digital — haptics
- [x] Hand-crank DC generator / dynamo — power source — 100–300 mA

### Steppers & stepper drivers
- [x] 28BYJ-48 stepper (5 V/12 V) + ULN2003 driver board — digital ×4 — unipolar geared stepper
- [x] NEMA 17 stepper (all torques/lengths) + A4988 driver (incl. HR4988) — digital (STEP/DIR) — bipolar
- [x] NEMA 23 stepper (10–22 kg·cm) — power — bipolar, high torque
- [x] DRV8825 stepper driver — digital (STEP/DIR) — 1/32 microstep
- [x] TMC2208 stepper driver — digital (STEP/DIR) / UART — silent StealthChop
- [x] A3967 EasyDriver — digital (STEP/DIR) — 750 mA
- [x] TB6560 stepper driver — digital (STEP/DIR) — 3 A
- [x] TB6600 stepper driver — digital (STEP/DIR) — 4 A enclosed
- [x] DM556 / B1206 digital stepper driver — digital (STEP/DIR) — 5.6–6 A industrial

### DC motor drivers
- [x] L298N dual H-bridge module — digital + PWM — 2 A per channel
- [x] L293D (IC & module) — digital + PWM — 600 mA dual H-bridge
- [x] L293D motor shield (Adafruit Motor Shield v1, 74HC595) — digital (shift register) + PWM — 4 DC / 2 stepper / 2 servo
- [x] ESP8266 NodeMCU L293D motor shield — digital + PWM — NodeMCU baseboard
- [x] MX1508 mini dual H-bridge — PWM — 1.5 A, no enable pin
- [x] L9110S dual driver (incl. HG7881 4-ch) — PWM — 800 mA
- [x] TB6612FNG dual driver (incl. Wemos D1 TB6612 shield) — digital + PWM — 1.2 A MOSFET bridge
- [x] DRV8833 dual driver — PWM — 1.5 A, low voltage
- [x] MC33886 driver — digital + PWM — 5 A
- [x] BTS7960 43 A half-bridge pair (IBT-2) — PWM — high-current
- [x] Cytron MDD3A dual driver — PWM — 3 A, 4–16 V
- [x] SmartElex 15D smart motor driver — PWM / digital — 15 A dual
- [x] Adafruit DC & Stepper Motor HAT (PCA9685 + TB6612) — I²C — Pi HAT
- [x] TB6612FNG + PCA9685 servo/motor shield — I²C — 2 DC + 16 servo
- [x] PWM DC motor speed controller (5–40 A, 4.5–60 V) — power + potentiometer — standalone knob controller
- [x] BLDC motor controller 12–36 V 500 W (Hall-sensored) — PWM + digital — 3-phase driver board

### Solenoids, pumps & other actuators
- [x] Push-pull solenoid (JF-0530B/0630B, TDS-KN07A; 6–24 V) — power — linear plunger, needs flyback diode
- [x] Solenoid lock (cabinet/door, 12 V) — power — fail-secure latch
- [x] Lifting electromagnet (KK-P20/15 – P40/25, 3–35 kg) — power — holding magnet
- [x] Solenoid water valve 12 V (¼", ½" NC) — power — flow control
- [x] Linear actuator 12/24 V (50–600 mm stroke) — power (reversing) — built-in limit switches
- [x] Mini submersible water pump (3–12 V, brushed & brushless) — power — aquarium/plant watering
- [x] Diaphragm pump R385 (12 V) — power — self-priming
- [x] Mini air / vacuum pump (3–12 V) — power — aquarium/suction
- [x] Peristaltic dosing pump (Kamoer NKP, 6 V) — power — metered dosing
- [x] DC brushless cooling fan (5/12/24 V, 30–92 mm; incl. blower) — power (PWM speed) — 2-wire fan
- [x] Peltier TEC1-12706 (also 12705/12709/12710/12715) — power — thermoelectric cooler
- [x] Thermoelectric generator SP1848-27145 — power source — ΔT to voltage

## Electronic modules

### Power conversion
- [x] LM2596 adjustable buck (incl. LM2596HVS, LED voltmeter version) — power — 3 A, 4–40 V in
- [x] XL4015 / XL4005 5 A CC/CV buck (incl. dual-display version) — power — adjustable V and I
- [x] XL7015 wide-input buck (5–80 V) — power — high input voltage
- [x] MP1584 mini buck — power — 3 A tiny
- [x] Mini-360 (MP2307) buck — power — 1.8 A ultra-small
- [x] Fixed 5 V / 3.3 V buck module (KIS3R33S, HW-318 USB, XY-3606 5 A, 8–55 V→12 V) — power — fixed output
- [x] High-current CC/CV buck 200–300 W (SZBK07 20 A) — power — LED/charging
- [x] MT3608 boost — power — 2 A, up to 28 V
- [x] XL6009 / XL6019 boost (incl. voltmeter version) — power — 4–5 A, up to 35 V
- [x] LM2577 / LM2587 boost — power — 3–5 A adjustable
- [x] SX1308 boost — power — 2 A tiny
- [x] XH-M411 digital boost — power — 5 A with display
- [x] TPS61088 boost — power — single Li-ion to 5–12 V
- [x] Mini 0.9–5 V → 5 V USB boost (incl. XY-016 2 A, USB 8 W step-up) — power — AA/Li-ion to USB
- [x] High-power boost 150–1800 W (CC/CV) — power — 10–60 V to 12–83 V
- [x] Auto buck-boost (ZK-DP2 / 25 W XL6009-based; 1500 W & 600 W CC/CV) — power — output above or below input
- [x] ±12 V dual-rail converter (2.8–5.5 V in) — power — op-amp supply
- [x] Isolated DC-DC B0505S-1W — power — 5 V→5 V isolated
- [x] MB102 breadboard power supply (3.3 V/5 V; incl. micro-USB 5 V version) — power — plugs onto breadboard rails
- [x] USB-C PD / QC trigger (decoy) board (9/12/15/20 V) — power — fixed-voltage negotiation
- [x] QC3.0 USB fast-charge buck module (6–32 V in) — power — car charger board
- [x] Power-bank boost/charge module (1–3 USB, with display) — power — 18650 to 5 V USB
- [x] High-voltage generator module (400 kV–1000 kV booster) — power — arc generator, hazardous
- [x] AC SCR voltage regulator / dimmer (2000–5000 W) — AC power + pot — phase-angle control

### Relays & switching
- [x] Relay module 1-channel (5 V/12 V, 10 A, optocoupler and SMD variants) — digital — active-low
- [x] Multi-channel relay module (2/4/8/16 ch, 5 V/12 V) — digital — opto-isolated
- [x] 30 A relay module (T90, 1/2/4 ch, 5–24 V) — digital — high-current
- [x] Solid-state relay module (G3MB-202P, 1/2/4/8 ch) — digital — AC load, zero-cross
- [x] Delay / cycle timer relay module (NE555 monostable, XY-J02, 6–30 V cycle timer) — digital + buttons — delay-on/off
- [x] ESP-01S Wi-Fi relay module — UART/Wi-Fi — includes ESP8266 IoT relay
- [x] 433 MHz RF remote relay module (1–12 ch, 5/12 V) — RF + relay — key-fob controlled
- [x] IRF520 MOSFET driver module — PWM — low-side switch
- [x] IRF540 MOSFET switch module (single & 4-ch isolated) — PWM — low-side high-current
- [x] Optocoupler isolation module (PC817 2/4/8 ch; TLP281 4 ch) — digital — level/ground isolation
- [x] Bi-directional logic level converter 4/8-ch (BSS138) — digital / I²C — 3.3 V↔5 V
- [x] TXS0108E 8-ch level converter — digital — auto-direction, push-pull

### Audio output & media
- [x] PAM8403 2×3 W class-D amplifier (incl. USB mini amp) — analog audio — 5 V stereo
- [x] PAM8610 2×10–15 W class-D amplifier — analog audio — 12 V stereo
- [x] TDA2030A 18 W amplifier module — analog audio — mono
- [x] TDA7297 2×15 W amplifier module — analog audio — stereo
- [x] LM386 amplifier module — analog audio — 0.5 W mono
- [x] XD-58B (HXJ8002) mini amplifier — analog audio — 3 W mono
- [x] ZK-502L Bluetooth amplifier (TPA3116) — Bluetooth + analog — 2×50 W
- [x] DFPlayer Mini (MP3-TF-16P) — UART — MP3 from microSD
- [x] VS1053 MP3 decoder/recorder — SPI — codec with mic input
- [x] ISD1820 record/playback — digital — 10 s voice
- [x] Bluetooth MP3 decoder board (SD/USB/FM/remote) — digital buttons — standalone player
- [x] MH-M18 Bluetooth audio receiver — Bluetooth → analog — BT 4.2
- [x] PCM2704 USB DAC — USB → analog — USB sound card
- [x] CS4344 stereo DAC (CJMCU-4344) — I²S — 24-bit
- [x] TEA5767 FM radio — I²C — 76–108 MHz

### Interface, data conversion & storage
- [x] USB-to-TTL serial adapter (CH340G / CP2102 / FT232RL / PL2303) — UART — incl. CP2102 6-in-1 and ESP-01 programmer
- [x] MAX485 TTL↔RS485 (auto-direction variants) — UART (RS485) — Modbus
- [x] USB↔RS485 adapter (incl. FT232 RS485) — USB/RS485 — PC-side bus master
- [x] RS232↔TTL (MAX3232 DB9) — UART (RS232) — includes isolated Waveshare converter
- [x] RS232↔RS485 converter — RS232/RS485 — 485A
- [x] MAX490 RS422 full-duplex — UART (RS422) — differential
- [x] MCP2515 + TJA1050 CAN module (incl. TJA1050-only) — SPI / CAN — CAN bus
- [x] ADS1115 16-bit 4-ch ADC — I²C — PGA
- [x] ADS1015 12-bit 4-ch ADC — I²C — faster sibling of ADS1115
- [x] ADS1118 16-bit ADC + temp — SPI — thermocouple-friendly
- [x] AD7705 16-bit 2-ch ADC — SPI — sigma-delta
- [x] PCF8591 ADC/DAC — I²C — 4 ADC + 1 DAC, on-board LDR/NTC/pot
- [x] MCP3008 10-bit 8-ch ADC (IC & module) — SPI — Pi analog input
- [x] ADC0809 module — parallel — 8-bit 8-ch
- [x] MCP4725 12-bit DAC — I²C — single-channel
- [x] MCP23017 16-bit I/O expander — I²C — interrupts
- [x] PCF8575 16-bit I/O expander — I²C — quasi-bidirectional
- [x] 74HC595 I/O expansion module — SPI-like (shift) — cascadable outputs
- [x] X9C103S / X9C104S digital potentiometer — digital (up/down) — 10k/100k, 100 taps
- [x] MicroSD / SD card module — SPI — FAT storage
- [x] W25Q64 SPI flash — SPI — 8 MB NOR flash
- [x] CH376S USB host / U-disk module — UART / SPI — read/write USB sticks
- [x] DS1307 RTC (incl. Tiny RTC + AT24C32) — I²C — battery-backed
- [x] DS3231 RTC (AT24C32) — I²C — TCXO precision
- [x] DS1302 RTC — 3-wire serial — trickle-charge RTC
- [x] PCF8563 RTC — I²C — low-power RTC
- [x] USB breakout boards (Type-C / Micro / Mini / Type-A / Type-B to 2.54 mm) — power/USB — connector breakouts

### Input modules
- [x] 4×4 matrix keypad (membrane & tactile) — digital (matrix) — 16 keys
- [x] 4×3 membrane keypad — digital (matrix) — phone layout
- [x] 1×4 and 1-key membrane keypad — digital — single-row buttons
- [x] Joystick module (KY-023, incl. thumb joystick) — analog ×2 + digital — XY + push
- [x] Slide potentiometer module (10 kΩ) — analog — linear fader

### Controllers & timers
- [x] NE555 adjustable pulse generator module — digital (square wave) — frequency/duty pots
- [x] SG3525 PWM controller module (100 Hz–100 kHz) — PWM — push-pull PWM
- [x] PWM frequency/duty generator module (XY-LPWM, with display) — PWM — 1 Hz–150 kHz
- [x] XH-W1209 thermostat module (NTC + relay) — standalone / relay out — 12 V heating/cooling control
- [x] XH-M452 temperature & humidity controller — standalone / relay out — RH/T control
- [x] Panel thermostat controllers (W3230, XH-W3001, STC-1000, STC-3028, XK-W2001) — standalone / relay out — probe-based

## Passive & discrete components

### Prototyping
- [x] Breadboard 830 / 400 point (incl. MB102 and GL12 840) — power rails — solderless
- [x] Mini breadboard 170 / 25 point — power rails — tiny solderless boards
- [x] Perfboard / stripboard (veroboard, single/double-sided) — soldered tracks — soldered prototyping

### Resistive
- [x] Resistor (carbon & metal film, ¼–1 W, all values) — passive — colour bands
- [x] Resistor network SIP (9/10-pin, A09/A10) — passive — bussed resistor array
- [x] Potentiometer (rotary 16/24 mm, wire-wound RW-1/RW-3) — analog — 1k–1M
- [x] Trimmer potentiometer (3296 multi-turn, 3386P, preset) — analog — board-level adjust
- [x] Precision 10-turn potentiometer (Bourns 3590S) — analog — fine control
- [x] NTC thermistor, bare (1k / 10k / 100k, 3950 probe) — analog — β-model resistance

### Capacitive, inductive & frequency
- [x] Ceramic capacitor (disc, 10 pF–220 nF, incl. HV) — passive — non-polarised
- [x] Electrolytic capacitor (0.1 µF–4700 µF, 16–450 V) — passive — polarised
- [x] Polyester / film capacitor (incl. X2/Y safety caps) — passive — non-polarised, mains-rated
- [x] Trimmer variable capacitor (5–120 pF) — passive — tuning
- [x] Inductor (axial colour-ring 1 µH–47 mH, radial DIP) — passive — energy storage
- [x] Quartz crystal (32.768 kHz, 11.0592 / 12 / 16 MHz) — passive — MCU clock source
- [x] Mains step-down transformer (0-6 … 18-0-18 V, 0.5–6 A, centre-tapped) — AC power — rectifier labs

### Diodes & rectifiers
- [x] 1N4007 rectifier diode — passive — 1 A
- [x] 1N4148 signal diode — passive — fast switching
- [x] 1N5819 Schottky (incl. 1N5817) — passive — 1 A
- [x] 1N5822 Schottky — passive — 3 A
- [x] BAT85 small-signal Schottky — passive — 200 mA
- [x] 10A10 rectifier — passive — 10 A, 1000 V
- [x] Germanium diode (1N34A / 1N60 / OA79) — passive — 0.3 V drop, crystal radio
- [x] Zener diode (3.3–24 V, ½/1/5 W) — passive — voltage reference
- [x] Bridge rectifier (W04/W10, BR38, KBL06/KBL10, BR68, BR1010, KBPC3510) — passive — full-wave, 1.5–35 A
- [x] DIAC (DB3) — passive — TRIAC trigger

### Transistors & thyristors
- [x] BC547 NPN (incl. BC548/BC549) — passive — small signal
- [x] BC557 PNP (incl. BC558) — passive — small signal
- [x] 2N2222 NPN — passive — switching
- [x] 2N2907 PNP — passive — switching
- [x] TIP120 NPN Darlington — passive — 5 A
- [x] TIP122 NPN Darlington — passive — 100 V, 5 A
- [x] 2N3904 NPN — passive — general purpose
- [x] 2N3906 PNP — passive — general purpose
- [x] BC337 NPN — passive — 800 mA
- [x] BC107 / BC108 NPN (metal can) — passive — classic lab transistor
- [x] BC182 NPN — passive — 200 mA
- [x] BF495 NPN RF — passive — medium frequency
- [x] SL100 NPN / SK100 PNP — passive — medium power (India lab staple)
- [x] BD139 NPN / BD140 PNP — passive — 1.5 A complementary pair
- [x] TIP41C NPN / TIP42C PNP — passive — 6 A complementary pair
- [x] TIP32C PNP — passive — 3 A
- [x] MJE3055T NPN / MJE2955T PNP — passive — 10 A complementary pair
- [x] MJE340 NPN / MJE350 PNP — passive — high-voltage pair
- [x] 2N3055 NPN (TO-3) — passive — 15 A power
- [x] 2N3773 NPN (TO-3) — passive — 16 A, 140 V
- [x] BD115 NPN HV — passive — TO-39, 180 V
- [x] 15N120 IGBT — passive — 1200 V induction heating
- [x] 2N7000 N-MOSFET — passive — logic level, small signal
- [x] BS170 N-MOSFET — passive — 500 mA small signal
- [x] IRFZ44N N-MOSFET — passive — 49 A
- [x] IRF540N N-MOSFET — passive — 33 A
- [x] IRF9540N P-MOSFET (incl. IRF9530) — passive — high-side switch
- [x] IRF520 N-MOSFET (incl. IRF510 / IRF530) — passive — 9–14 A
- [x] IRF740 / IRF840 N-MOSFET — passive — 400–500 V high voltage
- [x] STP55NF06 N-MOSFET — passive — 50 A, 60 V
- [x] N-channel JFET (BFW10 / BFW11 / BF245) — passive — depletion-mode
- [x] BT136 TRIAC — passive — 4 A AC switching
- [x] BT169 SCR — passive — sensitive gate
- [x] TYN612 SCR — passive — 12 A
- [x] 2N2646 UJT — passive — relaxation oscillator
- [x] 2N6027 PUT — passive — programmable UJT
- [x] L14F1 phototransistor (Darlington) — passive — light detector

### Switches & electromechanical
- [x] Push button / tactile switch (6×6, 12×12, 2/4-pin) — digital — momentary
- [x] Slide switch (SPDT mini) — digital — 2-position
- [x] DIP switch (4/6/8-way) — digital — configuration
- [x] Panel push button (PB-305/PBS-110, 12/16/19 mm metal LED buttons, self-lock 8×8) — digital — momentary or latching
- [x] Toggle switch (SPDT / DPDT, incl. 3-position) — digital — panel mount
- [x] Rocker switch (KCD1/KCD4/KCD11, SPST/DPST/DPDT, lit) — power — mains-rated
- [x] Large slide switch (DPDT panel, DP4T) — digital — multi-position
- [x] Limit / micro switch (with/without roller, 3D-printer endstop) — digital — SPDT
- [x] Emergency-stop mushroom button (LAY37) — digital (NC) — latching
- [x] Arcade joystick (4-way microswitch) — digital ×4 — game controls
- [x] SPDT sugar-cube relay (JQC-3FC/T73 5/6/9/12/24 V; OMIT SPST) — coil — bare PCB relay
- [x] DPDT 8-pin relay (OEN 58, EF29 / HL-TL2 telecom) — coil — signal switching
- [x] 30 A power relay (T90 / T91 / L90 / JQX-15F) — coil — high-current
- [x] Fuse (5×20 glass 0.5–15 A, automotive blade) — passive — overcurrent protection

### Sound transducers
- [x] Piezo buzzer (active & passive, bare and module, incl. 30 mm alarm) — digital / PWM — beeps and tones
- [x] Piezo element / disc (12–35 mm) — analog — knock sensing or tone
- [x] Speaker (8 Ω 0.5 W, 3.2 Ω 0.25 W, 18–64 mm) — analog audio — needs amplifier
- [x] Electret condenser microphone (6–10 mm) — analog — needs bias
- [x] 12 V siren / hooter (110–120 dB; 220 V AC version) — power — loud alarm
- [x] Lost-model alarm buzzer (RC) — PWM channel — beeps on signal loss

## ICs
- [x] NE555 timer — digital / analog — astable/monostable
- [x] LM358 dual op-amp (incl. LM358 module) — analog — single supply
- [x] LM324 quad op-amp — analog — single supply
- [x] LM741 op-amp — analog — classic
- [x] 7805 / 7812 regulators (TO-220 & TO-3) — power — fixed positive
- [x] LM317 adjustable regulator (incl. LM317 module) — power — 1.25–37 V
- [x] AMS1117-3.3 LDO (incl. LM1117 and AMS1117 1.2–5 V modules) — power — 800 mA
- [x] 74xx / CD4000 logic ICs (7400–74595 gates, flip-flops, counters, decoders, 74HC595, CD4011/4017/4026/4027/4047/4049/4051/4069/4072/4511/4541) — digital — whole stocked logic range
- [x] 78xx other voltages (7806 / 7809 / 7815 / 7824) — power — fixed positive
- [x] 79xx negative regulators (7905 / 7906 / 7909 / 7912 / 7915) — power — fixed negative
- [x] 78Lxx TO-92 regulators (78L05–78L15) — power — 100 mA
- [x] LM337 negative adjustable regulator — power — pairs with LM317
- [x] LM350 3 A adjustable regulator — power — 1.2–33 V
- [x] LM723 adjustable regulator — power — classic lab PSU IC
- [x] TL081 / TL082 / TL084 JFET op-amps — analog — high-impedance audio
- [x] OP07 precision op-amp — analog — low offset
- [x] LM311 comparator — analog → digital — single
- [x] LM393 dual comparator — analog → digital — open-collector
- [x] LM339 quad comparator — analog → digital — open-collector
- [x] LF398 sample-and-hold — analog — S/H amplifier
- [x] LM386 audio amplifier IC — analog audio — 0.5 W
- [x] TBA810 / CTC810 audio amplifier — analog audio — 7 W
- [x] UM66 melody generator — digital — tune IC (TO-92)
- [x] UM3561 siren generator — digital — 3-tone siren
- [x] ICL8038 waveform generator — analog — sine/triangle/square VCO
- [x] LM565 / NE565 PLL — analog — FM demod / tone decode
- [x] SG3525 / SG3524 PWM controller — PWM — SMPS/inverter
- [x] TCA785 phase-control IC — analog / power — thyristor firing
- [x] MC1496 balanced modulator — analog — AM/DSB modulation
- [x] ULN2803 Darlington array (ULN2003 IC covered by 28BYJ-48 driver) — digital → sink — 7/8-channel
- [x] IR2110 high/low-side gate driver — digital — half-bridge MOSFET drive
- [x] LM3914 dot/bar LED driver — analog → 10 LEDs — VU meter
- [x] VN920 high-side driver — digital — smart power switch
- [x] PC817 optocoupler — digital — transistor output
- [x] MCT2E optocoupler (4N35 equivalent) — digital — 6-pin phototransistor
- [x] MOC3021 / MOC3011 TRIAC-driver opto — digital — random-phase
- [x] TLP250 gate-driver optocoupler — digital — isolated MOSFET/IGBT drive
- [x] ADC0804 8-bit ADC — parallel — single channel
- [x] ADC0808 8-bit 8-ch ADC — parallel — mux input
- [x] DAC0808 8-bit DAC — parallel → current — R-2R
- [x] MAX232 RS-232 transceiver — UART (RS232) — charge-pump
- [x] SN75176 RS-485 transceiver — UART (RS485) — half-duplex
- [x] HT12E / HT12D encoder/decoder — digital — RF/IR remote pairing
- [x] ATmega328P (DIP) — GPIO + UART/I²C/SPI — bare Arduino MCU
- [x] ATmega8A (DIP) — GPIO + UART/I²C/SPI — older AVR
- [x] ATmega16 / ATmega32A (DIP-40) — GPIO + UART/I²C/SPI — 32 I/O AVR
- [x] ATtiny2313A — GPIO + UART — 20-pin AVR
- [x] AT89C51 / AT89S51 / AT89S52 (8051) — GPIO + UART — 40-pin 8051

## Power & batteries
- [x] AA cell (alkaline / NiMH / Li-ion) — power — 1.5 V
- [x] 2×AA battery holder — power — 3 V
- [x] 9 V battery (alkaline / NiMH, incl. snap & holder) — power — 9 V
- [x] 18650 Li-ion cell (incl. single holder) — power — 3.7 V
- [x] CR2032 coin cell (incl. holder) — power — 3 V
- [x] AAA cell — power — 1.5 V
- [x] AA battery packs (3/4/6/8 × AA, with switch/DC jack) — power — 4.5–12 V
- [x] Multi-cell 18650 holder/pack (2S/3S/4S, 7.4/11.1 V with BMS) — power — series packs
- [x] Other Li-ion sizes (14500, 21700) — power — 3.6–3.7 V
- [x] LiFePO4 cell (18650 / 26650 / 32700) — power — 3.2–3.3 V
- [x] LiPo pouch cell 1S (350–1000 mAh) — power — 3.7 V
- [x] Other coin/button cells (CR1220, CR2016, CR2025, LR41/LR44) — power — 1.5–3 V
- [x] A23 12 V alkaline — power — remote-control battery
- [x] TP4056 Li-ion charger (micro/mini/USB-C, with/without DW01 protection) — power — 1 A CC/CV
- [x] TP5100 1S/2S charger — power — 2 A
- [x] TP5000 Li-ion / LiFePO4 charger — power — 1 A
- [x] CN3761 solar Li-ion charger — power — MPPT-style
- [x] Multi-cell USB-C charger/boost (2S/3S/4S, 8.4–16.8 V) — power — charges series packs from 5 V
- [x] Li-ion BMS / protection board (1S–6S, 3–40 A; incl. LiFePO4 4S) — power — over/under-voltage cut-off
- [x] Active cell balancer (3S–6S) — power — capacitive balancing
- [x] Battery level indicator (KA2284, 1S–8S LED/LCD, 4-LED) — power + display — state-of-charge
- [x] Solar panel (4–6 V, 60–180 mA) — power source — light-dependent
- [x] Solar charge controller (10–60 A PWM with USB) — power — 12/24 V lead-acid/Li
- [x] Waveshare solar power manager — power — 6–24 V panel to Li-ion + 5 V
- [x] Qi wireless power transmitter/receiver (5 V 1 A) — power — inductive coupling
- [x] Hi-Link AC-DC module (HLK-PM01/PM03/PM24, HLK-2M/5M/10M/20M/30M/40M; 3.3–24 V) — AC→DC — includes bare 5 V/12 V AC-DC boards
- [x] Enclosed SMPS (Mean Well LRS / Mornsun LM, 5/12/24 V, incl. dual/triple output) — AC→DC — screw terminals
- [x] DC wall adapter (5/9/12/24 V, 1–5 A, barrel jack) — power — plug-in supply
- [x] Adjustable DC wall adapter (1.5–24 V with display) — power — variable plug-in
- [x] DIY adjustable regulated PSU kit (0–30 V, 2 mA–3 A) — power — kit-built bench supply

## Instruments
- [x] Digital multimeter (handheld, autorange, bench XDM1041/1241, analog MTQ-890) — probe — V/A/Ω/continuity
- [x] DC bench power supply (HTC 0–30 V 5 A, OWON SPE, Wanptek) — power — CV/CC
- [x] Function / arbitrary waveform generator (OWON DGE2035) — signal — sine/square/triangle
- [x] Oscilloscope (OWON SDS, DSO138 kit, Instrustar USB scope) — probe — 2-channel DSO
- [x] Logic analyzer (24 MHz 8-ch USB) — digital probe — protocol decode
- [x] Clamp meter (AC/DC) — probe — non-contact current
- [x] LCR meter (MS6013, MY6243, MTQ-4070; incl. SMD tweezer tester MS8910) — probe — L/C/R and ESR
- [x] Panel voltmeter / ammeter (0.28"/0.56" 2-wire, DSN-VC288 volt-amp, AC voltmeter, external 50 A shunt) — analog in + display — inline metering
- [x] AC energy meter module (PZEM-004T 10/100 A; PZEM-022) — UART (Modbus) — V/A/W/kWh/PF
- [x] Battery capacity / discharge tester (HW-586, LiPo cell checker 1–8S) — power — mAh measurement
- [x] Laser/contact tachometer — optical — RPM measurement
- [x] Sound level meter — acoustic — dB SPL
- [x] Insulation tester (megger) — high-voltage probe — MΩ test
- [x] Non-contact AC voltage tester pen — inductive — live-wire detection
- [x] Water-quality pen meter (pH / TDS / ORP) — probe — handheld liquid test

## Drone/RC electronics
- [x] Brushless outrunner motor, FPV class (2207 / 2306 / 2807 / 2812) — 3-phase — 1155–1900 KV
- [x] Brushless outrunner motor, multirotor class (3115 / 4006 / 5010) — 3-phase — 320–900 KV
- [x] Underwater thruster BLDC (480–860 KV, CW/CCW pair) — 3-phase — ROV propulsion
- [x] Brushless ESC 30–80 A (SimonK / BLHeli / BLHeli-S, with/without BEC) — PWM / OneShot in — 2–6S
- [x] Brushed ESC (Hobbywing QuicRun / Eagle, 2–4S bidirectional) — PWM in — RC car/boat
- [x] FC + 4-in-1 ESC stack / AIO (SpeedyBee F405 V4/V5, Mini, Blue Jay AIO) — UART/DShot — Betaflight stack
- [x] F405 flight controller (Aocoda-RC F405 V2) — UART/I²C/DShot — Betaflight/INAV, OSD
- [x] F722 flight controller (incl. Radiolink F722) — UART/I²C/DShot — Betaflight
- [x] Pixhawk 2.4.8 (PX4/ArduPilot) — UART/I²C/CAN/PWM — 32-bit autopilot, incl. combo kit and PPM encoder
- [x] Holybro Pixhawk 6C / 6C Mini — UART/I²C/CAN/PWM — modern autopilot
- [x] CubePilot Cube Orange+ (with ADS-B carrier) — UART/I²C/CAN/PWM — triple-redundant IMU
- [x] APM 2.8 flight controller — UART/I²C/PWM — ArduPilot legacy (ATmega2560)
- [x] KK 2.1.5 LCD flight controller (incl. QQ Super) — PWM — on-board LCD tuning
- [x] OpenPilot CC3D EVO — PWM/PPM — STM32F1 FC
- [x] Radiolink CrossFlight FC (with OSD) — PWM/UART — ArduPilot-based
- [x] Jiyi K++ V2 agricultural FC — CAN/PWM — spray drones
- [x] NX4 Pro airplane gyro stabiliser — PWM in/out — fixed-wing stabilisation
- [x] u-blox M8N GPS + compass (incl. Radiolink TS100 / SE100) — UART + I²C — drone GNSS
- [x] u-blox M9N GPS + compass (Holybro M9N) — UART + I²C — drone GNSS
- [x] u-blox M10 GPS (+compass) (GEPRC GEP-M10, HGLRC M100 / M100-5883, NEO M10) — UART + I²C — FPV GNSS
- [x] CubePilot Here3+ CAN GNSS — CAN (DroneCAN) — RTK-capable
- [x] SiK telemetry radio (433/915 MHz, 100 mW–1 W) — UART (MAVLink) — ground-station link
- [x] Power module (APM/Pixhawk PM 90 A, 5.3 V BEC, XT60) — analog V/I + power — battery monitoring
- [x] Power distribution board (100 A PDB, XT60) — power — ESC power split
- [x] UBEC 5 V / 6 V / 12 V (3–7 A) — power — servo/FC supply
- [x] RC PWM electronic switch (30 A, 3.7–27 V) — PWM in → power — remote on/off
- [x] Servo signal reverser (high voltage) — PWM — inverts servo direction
- [x] FlySky FS-i6 / i6X / i6S transmitter — 2.4 GHz AFHDS 2A — 6–10 ch radio
- [x] FlySky receiver (FS-iA6B / iA10B / iA6 / A6; R6B for CT6B) — PWM / PPM / iBUS / SBUS — 6–10 ch
- [x] Radiolink R12DS receiver — PWM / SBUS — 12 ch
- [x] ExpressLRS receiver (RadioMaster RP1/RP3/RP4TD/R86, GEPRC, SpeedyBee; 2.4 GHz / 915 MHz) — UART (CRSF) — low-latency
- [x] ExpressLRS radio transmitter (RadioMaster Pocket / Boxer / T8L / TX15) — 2.4 GHz ELRS — EdgeTX handset
- [x] Skydroid T10 / T12 / H12 long-range RC + video link (incl. G12) — 2.4 GHz + SBUS/PWM — agri/industrial
- [x] 5.8 GHz analog VTX (TS5823/TS5828, EWRF, GEPRC MATEN, HGLRC Zeus, SpeedyBee TX800) — analog video in + SmartAudio — 25 mW–2.5 W
- [x] 5.8 GHz FPV receiver (RC832, Eachine ROTG01/02 UVC, Skydroid UVC) — analog video out / USB — ground receiver

## Kits
- [x] Digital logic trainer kit — digital — not stocked by IHC
- [x] Analog electronics trainer kit — analog — not stocked by IHC
- [x] 37-in-1 sensor kit (KY-0xx series) — mixed — bundles the KY sensor modules
- [x] Arduino Uno starter / learning kit (standard & upgraded) — mixed — Uno + breadboard + basic parts
- [x] IoT starter kit ESP8266 (ZYA0031) — mixed — Wi-Fi learning set
- [x] micro:bit kits (GO kit, Smart Science IoT climate kit, building-block sensor kit) — mixed — micro:bit add-ons
- [x] Snap Circuits (model 156) — snap-together — educational circuit blocks
- [x] NE555 + CD4017 LED chaser DIY kit — digital — running-light kit
- [x] Thermoelectric (Peltier) cooling DIY kit — power — Peltier + heatsink + fan
- [x] Mini Tesla coil kit (9–12 V) — power — demo arc/plasma kit

## Also needed (not stocked by IHC)
- [x] Arduino Nano Every (ATmega4809) — GPIO + UART/I²C/SPI — current official Nano
- [x] Arduino Nano ESP32 (ESP32-S3) — GPIO + Wi-Fi/BLE — Nano form factor
- [x] Arduino Nano RP2040 Connect — GPIO + Wi-Fi/BLE — RP2040 + NINA, IMU, mic
- [x] Arduino Micro (ATmega32U4) — GPIO + USB-HID — official breadboard Leonardo
- [x] Raspberry Pi Pico / Pico W (RP2040) — GPIO + PIO + Wi-Fi (W) — the most-used RP2040 board (sim: Pico in Arduino or MicroPython; Pico W Wi-Fi in MicroPython — the Arduino core's CYW43 driver isn't emulated)
- [x] ESP32-S2 Mini (LOLIN S2 Mini) — GPIO + USB-OTG + Wi-Fi — single-core S2
- [x] ESP32-H2 DevKit — GPIO + BLE/802.15.4 — Thread/Zigbee, no Wi-Fi
- [x] ATtiny85 (DIP-8, bare IC) — GPIO + USI — popular tiny AVR
- [x] 74HC165 parallel-in serial-out shift register — SPI-like — button/input expansion (pairs with 74HC595)
- [x] CD74HC4067 16-ch analog multiplexer — digital select + analog — expand analog inputs
- [x] PCF8574 8-bit I/O expander (standalone) — I²C — basis of LCD backpacks
- [x] TCA9548A I²C multiplexer — I²C — address-conflict solver
- [x] AT24C256 I²C EEPROM — I²C — 32 KB non-volatile storage
- [x] MCP4921 12-bit SPI DAC — SPI — audio/waveform output
- [x] Supercapacitor (5.5 V 0.1–1 F) — power — RTC backup / energy storage
- [x] IR LED 940 nm (5 mm) — digital / PWM (38 kHz) — IR remote transmitter
- [x] Photodiode BPW34 — analog — fast light sensing
- [x] NE556 dual timer — digital / analog — two 555s in one package
- [x] MCP1700 / HT7333 low-quiescent LDO — power — battery-powered 3.3 V
- [x] BME680 (gas + pressure + RH + T) — I²C / SPI — environmental combo with VOC
- [x] Sensirion SCD40/SCD41 true CO₂ — I²C — photoacoustic NDIR CO₂
- [x] MH-Z19B NDIR CO₂ — UART / PWM — low-cost CO₂
- [x] Plantower PMS5003 particulate sensor — UART — PM1/PM2.5/PM10
- [x] MAX31855 thermocouple amplifier — SPI — modern MAX6675 replacement
- [x] BNO055 / BNO085 absolute orientation IMU — I²C / UART — on-chip sensor fusion
- [x] ICM-20948 9-DoF IMU — I²C / SPI — MPU9250 successor
- [x] AS5600 magnetic rotary encoder — I²C / analog / PWM — 12-bit absolute angle
- [x] OV7670 camera module — DVP (parallel) + SCCB — classic Arduino camera
- [x] PN532 NFC reader — I²C / SPI / UART — NFC tags and phone emulation
- [x] HC-12 433 MHz transceiver (SI4463) — UART — 1 km serial radio
- [x] CC1101 sub-GHz transceiver — SPI — 315/433/868/915 MHz FSK/OOK
- [x] Nokia 5110 LCD (PCD8544) — SPI — 84×48 monochrome
- [x] ST7920 128×64 graphic LCD (12864) — SPI / parallel — monochrome graphics
- [x] HT16K33 LED matrix / 7-seg backpack — I²C — 16×8 LED driver
- [x] SK6812 RGBW addressable LED — one-wire — WS2812 with white channel
- [x] APA102 (DotStar) addressable LED — SPI — clocked, high refresh
- [x] TMC2209 stepper driver — digital (STEP/DIR) / UART — StallGuard sensorless homing
- [x] DRV8871 single brushed DC driver — PWM — 3.6 A
- [x] DRV2605L haptic driver — I²C — ERM/LRA effects library
- [x] MAX98357A I²S class-D amplifier — I²S — 3 W mono
- [x] PCM5102A I²S stereo DAC — I²S — line-level audio
- [x] Rotary selector switch (1P12T) — digital — mode selection
- [x] LCR-T4 component/transistor tester — probe — auto-identify parts

## Counts

| Category | Total | Done | Remaining |
|---|---:|---:|---:|
| Microcontrollers & dev boards | 65 | 65 | 0 |
| Wireless & IoT | 73 | 73 | 0 |
| Sensors | 200 | 200 | 0 |
| Displays & LEDs | 47 | 47 | 0 |
| Motors, drivers & actuators | 56 | 56 | 0 |
| Electronic modules | 89 | 89 | 0 |
| Passive & discrete components | 83 | 83 | 0 |
| ICs | 48 | 48 | 0 |
| Power & batteries | 30 | 30 | 0 |
| Instruments | 15 | 15 | 0 |
| Drone/RC electronics | 35 | 35 | 0 |
| Kits | 10 | 10 | 0 |
| Also needed (not stocked by IHC) | 43 | 43 | 0 |
| **Total** | **794** | **794** | **0** |

_Regenerate with `node scripts/catalog-counts.mjs`._
