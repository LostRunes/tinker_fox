# Tinker Fox — Project Plan

A from-scratch electronics simulator in the spirit of Tinkercad Circuits and Wokwi, without their component gaps. Users place components on a breadboard or schematic, wire them up, write and upload firmware, and simulate the whole circuit with real lab instruments.

Desktop app first. A website follows, sharing the UI and simulation engine.

---

## 1. Goals

- **Complete component library.** Microcontrollers, microprocessors, dev kits, sensors, actuators, motors, displays, ICs, passives, semiconductors, batteries, breadboards, and breadboard trainer kits. The [Indian Hobby Center](https://www.indianhobbycenter.com/) catalogue is used as a checklist; anything missing there is added independently.
- **Real firmware.** Code is compiled with the real toolchain and executed on an emulated CPU — not interpreted or approximated.
- **Real electrical behaviour.** Voltages and currents come from a circuit solver, so LEDs dim, resistors limit current, and instruments show true readings.
- **Lab instruments.** Oscilloscope (CRO), digital multimeter, DRO, function generator, adjustable power supply, logic analyzer, serial monitor, serial plotter.
- **Fast and offline.** The desktop app must work with no internet connection and stay responsive with hundreds of parts.

### Honest limits

Some parts can only be modelled from the firmware's point of view. Wi-Fi, Bluetooth, GSM and camera modules will respond correctly to code (AT commands, library calls) but will not do real radio or capture real images. Physical sensors are driven by user controls (sliders for temperature, distance, light, acceleration, etc.).

---

## 2. Tech stack

| Layer | Choice | Reason |
|---|---|---|
| Desktop shell | **Tauri 2** (Rust) | ~10 MB installers vs ~150 MB for Electron; native-speed backend; offline. |
| UI | **React + TypeScript + Vite** | Same UI ships as the website later. |
| Circuit canvas | **SVG** in Phase 1, **PixiJS (WebGL)** for large circuits later | SVG makes component artwork and interactivity simple; WebGL takes over where performance demands it. |
| Code editor | **Monaco** | VS Code's editor: C/C++ highlighting, autocomplete. |
| AVR emulation | **avr8js** | Arduino Uno / Nano / Mega, ATtiny. Open-source engine used by Wokwi. |
| RP2040 emulation | **rp2040js** | Raspberry Pi Pico. |
| ESP32 / STM32 | **QEMU** (Espressif fork; upstream for ARM) as a desktop sidecar | Runs real firmware binaries. |
| Analog engine | **Own real-time MNA solver** (TypeScript now; Rust/WebAssembly if more speed is needed) | Newton–Raphson for nonlinear parts, backward-Euler time stepping, runs in lockstep with the emulated CPUs. See decision 5. |
| Digital logic | **Rust** event-driven engine compiled to native and WebAssembly | 74xx / 4000 series, trainer kits. |
| Compiler | **arduino-cli** bundled with the desktop app; compile server for the website | Real board cores and libraries. |

### Key architecture decisions

1. **One engine, two targets.** The simulation core is written once in Rust and compiled natively for desktop and to WebAssembly for the browser.
2. **Mixed-signal bridge.** MCU pin states feed the analog solver each time step, and analog node voltages feed back into MCU inputs (ADC, digital thresholds). A PWM pin can drive a transistor, a motor, and an oscilloscope trace in one circuit.
3. **Data-driven components.** Every part is a definition: pins, artwork, properties, and either an electrical model (SPICE / MNA stamp) or a behaviour script. Adding a component means adding a definition, not changing the engine.
4. **Protocol-level device models.** I²C, SPI, UART and one-wire peripherals (OLED, LCD, IMU, RTC, DHT, etc.) are modelled at the bus level, so unmodified Arduino libraries work.
5. **Own solver instead of ngspice (changed in Phase 2).** ngspice is built for batch analysis, not real-time interactive stepping. Coupling it to an emulated CPU at microsecond resolution would be far too slow. Instead the solver works like Falstad's circuit simulator:
   - Purely resistive circuits are solved only when an MCU pin changes, and the solutions are cached.
   - Circuits with capacitors, timers or signal sources are time-stepped (10 µs by default, smaller when a scope or generator needs it), in lockstep with the CPU.
   - For linear circuits the matrix factorisation is reused, so a step costs only a substitution.
   - ngspice may still be added later for offline analyses (AC sweep, parameter sweeps).

---

## 3. Architecture

```
┌──────────────────────────── UI (React + TS) ────────────────────────────┐
│  Component library │ Canvas (breadboard/schematic) │ Code editor (Monaco)│
│  Instruments: scope, DMM, PSU, func-gen, logic analyzer, serial mon/plot│
└───────────────┬──────────────────────────────────────────┬──────────────┘
                │ circuit model (netlist + properties)      │ source code
┌───────────────▼──────────────────────┐      ┌─────────────▼──────────────┐
│          Simulation scheduler         │      │  Compiler (arduino-cli)    │
│  ┌─────────┐ ┌──────────┐ ┌─────────┐ │      │  desktop: Tauri sidecar    │
│  │ MCU emu │↔│  bridge  │↔│ analog  │ │◄─hex─│  web: compile server       │
│  │avr8js…  │ │ (pins)   │ │ solver  │ │      └────────────────────────────┘
│  └─────────┘ └──────────┘ └─────────┘ │
│        ↕ device models (I²C/SPI/UART) │
│        ↕ digital logic engine         │
└───────────────────────────────────────┘
```

---

## 4. Build phases

Each phase ends with a working, runnable app.

### Status (2026-10-10)

**Phase 1 — done.** Runs as the desktop app (Tauri) and in a browser.

**Phase 2 — done**, apart from the inductor and the LM741 dual-supply example: both are built but not covered by the automated checks. `npm test` checks these against textbook values:

| Check | Result |
|---|---|
| RC charge at t = τ | 3.159 V (expected 3.161 V) |
| 555 astable | 675 Hz (expected 687 Hz; the 10 µs step costs ~2 %) |
| LM358 amplifier | 3.491 V (exact) |
| BC547 LED switch | 14.0 mA |
| 7805 regulator | 4.998 V, plus 55 mA supply current |
| Function generator RMS | 1.414 V |
| Scope frequency | 1000 Hz |
| Zener clamp | 5.07 V |
| IRFZ44N switch | Vds = 5 mV |
| Supply current limit | CC mode at 1.00 V |
| Ohmmeter | 4700 Ω |
| Arduino PWM + RC filter + scope | 100–108 % of real time |

Known gaps:
- ~~Op-amps have no slew-rate limit.~~ Done (2026-10-14): in time steps an op-amp is a dominant-pole amplifier (open-loop gain, gain-bandwidth product) whose output moves no faster than its slew rate (LM358 0.3, LM741 0.5, TL08x 13, OP07 0.3 V/µs); operating points keep the static model (`test-analog2`).
- ~~MOSFET gate capacitance is not modelled.~~ Done (2026-10-14): each MOSFET has its datasheet Ciss, charged during time steps only (`ParasiticCapacitor`), so a slow gate drive shows its delay without forcing DC circuits into time stepping.
- Op-amp outputs are current-limited (25 mA) in time steps; the bench supply's current limit is now a smooth curve (and its − terminal weakly earthed), and the op-amp and optocoupler outputs use secant slopes in saturation, which fixed Newton cycles that left some circuits unconverged (`test-analog2`, `test-power2`).
- Scope probes are earth-referenced, as on a real bench.

**Phase 3 — done.**

Logic engine:
- Each chip reads its inputs with family-correct thresholds (74HC/HCT/CD4000 CMOS, 74LS TTL). Floating LS inputs read high.
- Outputs drive from the chip's own supply pins, including tri-state, open-collector and analogue switches.
- Event-driven circuits re-solve until the logic settles; oscillating logic switches to time steps automatically.
- Time steps end exactly at Arduino pin edges, so `shiftOut()` into a 74HC595 works even with capacitors in the circuit.

Parts: 52 logic ICs (74xx gates, flip-flops, counters, decoders, multiplexers, adder, comparator, shift registers, latches; CD4000 gates, 4013/4027, 4017/4040/4060/4518, 4511, 4066, 4051), 7-segment display, LED bar graph, 8-way DIP switch, clock generator, 8-channel logic analyzer, digital IC trainer kit, analog trainer kit.

`npm test` covers:
- NAND truth table, 74LS floating input
- 7490 count, 74HC595 via `shiftOut()` in both modes
- 555 → 4017 chaser, ring oscillator
- both trainer kits, and every example

**Phase 4 — complete: all 794 catalogue parts done.** See [COMPONENT_CATALOG.md](COMPONENT_CATALOG.md); refresh the counts with `npm run catalog`.

Status update (2026-10-11):
- Register/protocol models checked against the unmodified libraries. Each area has its own test suite (`test-sensors-i2c*`, `test-io-chips`, `test-wave6`/`7`/`8`, `test-rf433`, `test-modules4`, `test-instruments2`, …), all in `npm test`. Coverage:
  - IMUs and compasses: LIS3DH, MPU9250, LSM303, L3G4200D, ITG3205, BMI160, LSM6DS3, MLX90393, BNO055, ICM-20948, AS5600.
  - Pressure: MS5611, BMP388, MPL3115A2.
  - Environment and air quality: SHT4x, SCD41, BME680, ENS160, AGS10, MH-Z19B, PMS5003.
  - Light and gesture: TCS34725, VEML7700, TSL2561, APDS-9960.
  - Distance: VL53L0X, VL6180X.
  - Analog front ends: MAX31865, MAX31855, INA3221, MAX30100 (heart rate and SpO₂ computed by the library).
  - Converters, I/O and memory: ADS1015/1118, MCP3008, PCF8591, MCP4725/4921, MCP23017, PCF8574/75, X9C10x, CD74HC4067, AT24C256, W25Q64.
  - Clocks: DS1302, PCF8563.
  - Displays: HT16K33, Nokia 5110, ST7920, TM1638, MAX7219 8-digit, multi-digit 7-segment (SevSeg), ST7789, GC9A01A, SK6812 RGBW, APA102.
  - Radio and NFC: PN532, TEA5767, LoRa SX1278 (board-to-board), 433 MHz ASK with rc-switch and HT12E/D, HC-12/XBee links.
  - Serial and fieldbus: R307 fingerprint, VC-02, MAX485 + Modbus soil sensors, PZEM-004T (true RMS from the simulated mains).
- Electrical parts on the solver:
  - Supplies and regulators: 78xx/79xx/78Lxx/LM337/LM350/LDO regulators, buck/boost/buck-boost modules, Hi-Link and SMPS modules on simulated AC mains, transformers.
  - Analog ICs: TL08x/OP07 op-amps, LM311/393/339 comparators.
  - Switching devices: ULN2803, optocouplers, MOSFET/relay/SSR boards, level shifters, SCR/TRIAC/UJT/PUT.
  - Batteries and charging: battery types, a Li-ion cell that tracks its state of charge, TP4056-class chargers, BMS.
  - Switches and relays: panel switches; relays whose contacts follow the coil current.
  - Actuators: solenoids and valves, linear actuator, Peltier/TEG, stepper kits (DRV8825, TMC2208/2209, TB6600 …), small H-bridges.
  - Audio: audio amplifiers.
  - RC: receivers and ESCs.
- Simulator fixes:
  - Symmetric square-law MOSFET with SPICE `fetlim` limiting, which removes divergence when a device is reverse-biased.
  - Correct transformer Jacobian.
  - Optocoupler V(CE) step limiting.
  - Several MCUs in one circuit now run in 10 µs lockstep slices, so board-to-board edges keep their real timing.
- More boards on the existing cores: Mega2560 Pro, LOLIN32, TTGO T8, ESP32-S3 SuperMini, ESP32-C3 DevKitM-1, ESP-12E, Wemos D1 R2, Witty Cloud.

Device framework:
- Pin-level devices with exact-time scheduling (CPU clock events next to an MCU).
- Hardware I²C, SPI and UART routed by wiring; SoftwareSerial works at bit level.
- Display views streamed to the UI.
- 30+ popular Arduino libraries bundled for offline compiles.

Verified with unmodified libraries (`npm test`):

| Area | Parts / libraries |
|---|---|
| Servos & PWM | Servo; PCA9685 (Adafruit PWM Servo Driver) |
| Distance & environment | HC-SR04 (pulseIn); DHT22 (Adafruit DHT); DS18B20 (OneWire + DallasTemperature, incl. ROM search); BMP280; HX711 |
| Displays | SSD1306 / SH1106 (Adafruit); LCD 16×2 (LiquidCrystal and LiquidCrystal_I2C); NeoPixel; LedControl (MAX7219); TM1637Display; ST7735 / ILI9341 TFT (Adafruit, hardware SPI) |
| Input & I²C | Keypad; MPU6050; RTClib (DS3231); ADS1115 |
| Serial | TinyGPSPlus (NEO-6M over SoftwareSerial and hardware Serial); HC-05; SIM800L AT commands; USB-TTL terminal |
| Motors & power | Relays (1/2/4-channel); DC motors via L298N / TB6612FNG / L293D / BTS7960; 28BYJ-48 (Stepper); A4988; LM2596 and XL6009 converters |

Next in Phase 4:
- RFID RC522, SD card, nRF24L01, IR remote/receiver, DFPlayer, MAX30102, INA219
- Remaining catalogue items

**Phase 5 — in progress.**
- The simulator talks to boards through an architecture-neutral MCU interface (`src/sim/mcu-api.ts`): AVR and RP2040 plug in side by side. The compiler returns Intel HEX or a raw `.bin` image.
- Arduino Mega 2560 is fully working: ATmega2560 peripheral map with timers 0–5, USART0–3, 16-channel ADC and INT0–7 (tested), plus the Pro Mini.
- Raspberry Pi Pico (rp2040js, arduino-pico core at 125 MHz): GPIO, ADC, USB CDC Serial, Serial1/2, I²C, SPI and the GP25 LED (tested).
- ATtiny85 (bare DIP-8) and Digispark (ATTinyCore): GPIO, ADC, Timer0/Timer1 PWM, and Serial TX decoded from PB0 with automatic baud detection (tested). avr8js's ATtiny Timer1 was replaced: it didn't drive the pins in Arduino's PWM mode.
- Leonardo, Micro and Pro Micro (ATmega32U4): new chip map, an emulated USB device controller with a built-in host (enumeration, CDC Serial both ways, `while (!Serial)`), Timer4 PWM (pins 6/13), MUX5 analog inputs A6–A11, Serial1, I²C on 2/3 (tested).
- Closed gaps (2026-10-14): Pico I²C scanners work (arduino-pico bit-bangs zero-length probes; a pin-level decoder ACKs them for the addressed device); ATtiny85 Serial receives (the analog comparator catches start bits on PB1; half duplex as on the chip); 32U4 Keyboard/Mouse reports reach the host and show as notices (`[USB keyboard typed: …]`, `[USB mouse: moved …]`), separate from CDC Serial.
- **ESP32 DevKit (API-level emulation).** Espressif's QEMU can't expose GPIO to an outside circuit without rebuilding QEMU, so ESP32-class boards use a different approach from AVR/RP2040:
  - Sketches compile to WebAssembly (wasm32-wasi, Zig's clang) against our own Arduino-ESP32 3.x–compatible core (`platform/tinkerfox-wasm`, an arduino-cli platform linked into the sketchbook). Standard classes come from ArduinoCore-API (LGPL-2.1).
  - Every hardware call goes through `tf_hal.h` imports. The sketch runs in its own worker and takes turns with the simulator over a SharedArrayBuffer (`src/sim/hal/`): it runs ahead until the simulator's target time, an output change, or an I²C/SPI transfer. PWM, NeoPixel/RMT waveforms and device timers are generated on the simulator side, so there's no round trip per edge. Hardware-timer alarms fire inside the sketch worker.
  - Sketch time moves through delays plus a small cost per hardware call; pure computation takes no simulated time. A sketch that computes without hardware calls never blocks the simulator.
  - Compatibility layer: LEDC (2.x and 3.x APIs), ADC/DAC, `analogReadMilliVolts`, touch, interrupts, hardware timers (2.x and 3.x), RMT, GPIO registers (`GPIO.out_w1ts`…), ESP-IDF `driver/gpio.h`, sleep, FreeRTOS tasks with queues / semaphores / mutexes / notifications, Wire/SPI, Serial/Serial2, an SD library build.
  - Verified with real libraries: Adafruit SSD1306/GFX, LiquidCrystal_I2C, DHT, OneWire + DallasTemperature, Adafruit NeoPixel, RTClib, BMP280, MPU6050, ILI9341, MFRC522, Keypad, TM1637, IRremote, HX711, U8g2, SD, RF24, AccelStepper, TinyGPSPlus, DFPlayer all compile; SSD1306, DHT22, DS18B20, NeoPixel, servo (LEDC) and LCD I²C run against the simulated parts (tested).
  - FreeRTOS tasks (2026-10-14): `xTaskCreate` / `xTaskCreatePinnedToCore` tasks take turns with loop() on their own stacks (WebAssembly JSPI suspends and resumes them; `src/sim/hal/worker.ts` schedules by simulated time and priority, with a 1 ms slice for equal priorities). Queues, mutexes (with owners), semaphores, notifications, suspend/resume and delete work across tasks (`test-freertos`). JSPI is on by default in Chrome/Edge 137+ and WebView2; Node needs `--experimental-wasm-jspi`, which the simulator sets for its sketch workers.
  - Deep sleep and restarts (2026-10-14): `esp_deep_sleep_start()` sleeps until its timer or ext0/ext1 pin wake-up, with every pin floating, then boots the sketch again into setup(). `RTC_DATA_ATTR` variables survive, and `esp_sleep_get_wakeup_cause()` / `esp_reset_reason()` report why. `ESP.restart()` reboots the same way (`test-esp32-sleep`).
  - Not yet: direct register access beyond GPIO.
  - The app needs cross-origin isolation (COOP/COEP headers, set in Vite and Tauri) for SharedArrayBuffer.
- **More ESP32-family boards** from one factory (`src/parts/esp32-family.tsx`): DevKitC 38-pin, WROVER DevKit, WEMOS D1 R32, ESP32-CAM (no camera yet), ESP32-S3 DevKitC-1 (with its WS2812 RGB LED via `rgbLedWrite`/`RGB_BUILTIN`), ESP32-C3 SuperMini, Seeed XIAO ESP32C3 (tested).
- **ESP8266** on the same core: NodeMCU (ESP-12E), Wemos D1 mini, ESP-01S, with the 10-bit 1 V ADC behind the boards' A0 divider, `analogWriteRange`, and `ESP8266WiFi` / `ESP8266WebServer` / `ESP8266HTTPClient` / `ESP8266mDNS` names.
- **Wi-Fi** (ESP32 and ESP8266):
  - `WiFi.begin()` joins a virtual access point after about a second (any network name); the board gets 192.168.1.50.
  - `WiFiClient`, `WiFiClientSecure` (TLS done by the simulator), `WiFiServer`, `HTTPClient` (GET/POST/PUT/PATCH/DELETE, chunked replies, redirects), `WebServer` (routes, args, forms, headers, chunked content), `WiFiMulti`, `ESPmDNS` (no-op), `EEPROM` and `Preferences` (in memory).
  - Sockets live in shared memory between the sketch worker and a network worker (`src/sim/hal/net-*.ts`), so a sketch waiting on the network just lets simulated time pass. Once a sketch uses the network, simulated time is kept from running ahead of the wall clock, so timeouts and real latency agree.
  - The network worker uses Node sockets under Node (tests) and a WebSocket bridge in the app (`scripts/net-bridge.mjs`, served by the dev server at `/__net`). A sketch server is forwarded to this computer (board port 80 → `http://127.0.0.1:8080/` when free) and the Serial Monitor prints the address.
  - `WiFiUDP` (2026-10-14): real datagrams through the network worker (Node `dgram`, or `/__net/udp` on the bridge), so NTPClient-style time sync works.
  - The desktop app runs its own bridge (`src-tauri/src/net_bridge.rs`, 2026-10-14): the same `/__net` WebSocket protocol on a local port, with TLS through the system (native-tls), so packaged builds have board networking too. The browser build still uses the dev server's bridge (`scripts/net-bridge.mjs`).
- **Raspberry Pi computers** (Pi 4 Model B, Pi 5, Pi 3 Model B+, Zero 2 W): Python programs run in Pyodide (CPython on WebAssembly) in a worker on the same shared runtime as the ESP32 core (`src/sim/hal/runtime.ts`, `py-worker.ts`).
  - Libraries (`py-lib.ts`): `RPi.GPIO` (BCM/BOARD numbering, setup/input/output, software PWM, edge detection with callbacks, wait_for_edge), a `gpiozero` subset (LED, PWMLED, RGBLED, Button, MotionSensor, LineSensor, Buzzer, Servo, AngularServo, Motor, DistanceSensor, OutputDevice/InputDevice families, blink/pulse), `smbus2`/`smbus` on I²C1, `spidev` on SPI0 (CE0/CE1), a `pyserial` subset on the UART (/dev/serial0).
  - `print()`/`input()` use the Serial Monitor as the Pi's terminal (input is echoed); `time.sleep/time/monotonic` follow simulated time; tracebacks are shown on errors.
  - Adafruit Blinka (2026-10-14, `src/sim/hal/py-blinka.ts`): `board`, `digitalio`, `busio` (I2C, SPI, UART), `pwmio`, `microcontroller` and `adafruit_bus_device`, so CircuitPython-style code and drivers pasted into the program run.
  - Network (2026-10-14): `requests` (get/post/…, params, json, raise_for_status) and `paho.mqtt.client` (v1/v2 callbacks; `loop_start()` is serviced during `time.sleep`) over the network worker (`py-network.ts`, `py-paho.ts`). Socket numbers carry generations in the network worker, so a reused socket never sees the old connection's events.
  - Packages (2026-10-14): a program's imports beyond the standard library and the simulator's own modules (numpy, …) load from Pyodide's package repository before it starts (the first time needs the internet; Node caches them in `tools/pyodide-packages`).
  - Not yet: a Linux shell.
- **MicroPython on the Pico** (2026-10-14): `rpi-pico-micropython` runs MicroPython programs on the Python runtime with the Pico's rules in `machine` (Pin("LED") = GP25, ADC channels 0–4 with the temperature sensor, UART(0)/UART(1)) and the `time.sleep_ms` / `ticks_*` functions (`test-pyboard`). The Pico W variant has Wi-Fi: `network.WLAN`, `socket` (TCP, UDP, servers), `ssl`, `requests` and `umqtt.simple` over the same network worker as the ESP32 (`src/sim/hal/py-network.ts`, `test-picow`).
- Next: STM32 (Blue Pill, Black Pill) on the API-level core, then the remaining Phase 5 boards.
- **8-bit C boards on SDCC** (2026-10-14): the 8051 (`src/sim/mcs51.ts`) and now the STM8. `src/sim/stm8.ts` is the full STM8 instruction set (all prefixed addressing modes, software interrupt priorities, WFI). `src/sim/stm8-mcu.ts` covers the STM8S103/105 peripherals: GPIO with EXTI, CLK_CKDIVR, the UART, TIM1/2/3 PWM, TIM4, the ADC, the I²C master, SPI and EEPROM. Programs include `stm8s.h` (`platform/tinkerfox-stm8`), which the compiler copies next to `main.c` (FQBN `sdcc:stm8:<size>:<chip>`). Boards: STM8S103F3P6 and STM8S105K4T6 (`test-stm8`).
- **USB Host Shield (MAX3421E)** with the USB Host Shield 2.0 library: a virtual low-speed boot keyboard or mouse enumerates for real (descriptors, SET_ADDRESS/CONFIGURATION, SET_PROTOCOL, LED reports) (`test-usb-host`).

### Feedback backlog (2026-10-10) — items 1–7 done

**Priority 1 — usability (blocks everything else)**
1. Wire connections must be reliable:
   - Easier pin targeting.
   - Visible confirmation when a leg or wire is connected.
   - Hover a pin to highlight everything on the same net.
2. Wires follow parts:
   - Moving a part carries its wires and their bends.
   - Moving a breadboard carries the parts plugged into it.
   - Wire ends and bends can be dragged to re-route.
3. Pin labels drawn on every component (toggleable).
4. Zoom in/out/fit controls on the canvas, plus keyboard shortcuts.
5. Multiple wire colours: a palette while drawing or selecting a wire, and number keys 1–9.
6. Collapsible component panel, code editor and bottom panel.

**Priority 2 — look and feel**
7. Redesign in the style of the reference images: pastel "sticker OS" windows (light theme) and a night-blue pixel lab (dark theme), with a theme toggle, pixel fonts bundled for offline use, and window-style panels.

**Also done**
- The simulator now runs in a Web Worker, so heavy drawing can't slow the simulation.
- SPICE-style bypass lets nonlinear circuits reuse the matrix factorisation.

**Next**
8. ~~Rebuild the examples with tidy, right-angled wiring.~~ Done (2026-10-14): wires without hand-placed bends are routed when an example is built (`orthogonalRoute` in `src/ui/wiring.ts`): straight out of each pin, one corner, or around the drawing when a corner would cross a part, each wire in its own lane.
10. Packaged desktop app checked end to end (2026-10-14): `npm run e2e:desktop` launches the release build with WebView2's DevTools port and runs an Uno, an STM8, an ESP32 web server (fetched from this computer through the app's network bridge) and a Pi program, then saves and opens a project. It found that the WebView never loads a worker started by another worker, so board workers (ESP32, Pi, networking) are now started by the page for the simulation worker. With a URL (`npm run e2e:desktop -- http://localhost:1420/`) it checks the browser build instead.
9. ~~Automated UI tests for wiring interactions: move, re-attach and bend editing.~~ Done (2026-10-14): the canvas's wiring logic lives in `src/ui/wiring.ts` (pin picking, what moves with a breadboard, wire bends during a move, bend drag and insert), tested with the store's add / re-attach / delete and undo / redo in `test-wiring`.

### Phase 1 — Foundation
- Tauri app shell, React UI, project save/load.
- Breadboard canvas: place, move, rotate, delete parts; draw wires; breadboard internal connections.
- Component definition format.
- Arduino Uno and Nano running real compiled firmware (avr8js).
- Code editor, compile and upload via arduino-cli.
- Serial monitor and serial plotter.
- Parts: LED, RGB LED, resistor, push button, slide switch, potentiometer, buzzer, LDR.
- DC circuit solver for passive parts and LEDs.

### Phase 2 — Analog and lab instruments
- Transient (time-stepped) analysis in the real-time solver.
- Digital multimeter, adjustable power supply, batteries (AA, 9 V, Li-ion, coin cell).
- Oscilloscope (CRO), function generator.
- Diodes, Zeners, BJTs, MOSFETs, op-amps, 555 timer, voltage regulators, capacitors, inductors.

### Phase 3 — Digital ICs (done)
- Event-driven logic engine (TypeScript, inside the simulation worker).
- 74xx and 4000 series ICs, logic analyzer.
- Digital and analog breadboard trainer kits.

### Phase 4 — Sensors, actuators, displays
- Sensors: DHT11/22, HC-SR04, MPU6050, PIR, LDR, IR, soil moisture, gas (MQ series), BMP280, DS18B20, and more.
- Actuators: servo, stepper (28BYJ-48, NEMA17), DC motors with L298N / L293D / A4988 drivers, relays.
- Displays: SSD1306 OLED, 16×2 / 20×4 LCD (I²C and parallel), TFT (ILI9341, ST7735), 7-segment, MAX7219 matrix, NeoPixel.
- **Catalogue sweep.** Build a checklist from every category on [Indian Hobby Center](https://www.indianhobbycenter.com/) and implement each item, then add widely used parts the store doesn't stock. Kept in `docs/COMPONENT_CATALOG.md`. Areas include:
  - Sensors: environment, motion/IMU, distance, light, gas, biometric, current/voltage, weight (HX711).
  - Actuators: motors, servos, steppers and drivers, relays, solenoids, pumps.
  - Displays: OLED, LCD, TFT, e-paper, matrices, NeoPixel.
  - Communication: RFID (RC522), IR, RF 433 MHz, CAN, RS-485.
  - Power: buck/boost converters, chargers (TP4056), BMS.
  - Storage and time: SD card, EEPROM, RTC.
  - Audio: DFPlayer, amplifiers, microphones.
  - Input: keypads, joysticks, encoders, touch.
  - Robotics: motor shields and kits.

### Phase 5 — More boards
- **AVR (avr8js):** Arduino Mega 2560, Pro Mini, ATtiny85/84/13 (Digispark), ATmega8.
- **ATmega32U4 (Leonardo, Micro, Pro Micro):** avr8js runs the CPU; USB is emulated at the CDC (Serial) and HID (keyboard/mouse) level.
- **ESP32 family (Espressif QEMU):** ESP32 DevKit (WROOM-32, WROVER), ESP32-S2, ESP32-S3, ESP32-C3, ESP32-C6, NodeMCU-32S, Wemos D1 R32, M5 / TTGO-style boards.
- **ESP32-CAM:** OV2640 camera fed from a built-in test pattern, an image file, or the PC webcam; microSD and flash LED.
- **ESP8266:** NodeMCU, Wemos D1 mini, ESP-01 / ESP-01S.
- **Wi-Fi and Bluetooth:**
  - Boards connect to a virtual network inside the simulator, with HTTP/MQTT/WebSocket bridged to the real internet on request.
  - ESP-01 AT-command modules on any Arduino.
  - BLE as an emulated peer.
  - HC-05 / HC-06 Bluetooth serial modules, GSM (SIM800L) via AT commands, LoRa (SX1278), nRF24L01.
  - This is the hardest emulation work in the project and will be done in stages.
- **Raspberry Pi Pico / Pico W (rp2040js):** Arduino and MicroPython.
- **Raspberry Pi computers (Pi 3 / 4 / 5 / Zero 2 W):** Python runs in an in-app Python runtime with `RPi.GPIO`, `gpiozero`, `smbus`, `spidev` and serial libraries wired to the circuit. A full Linux emulation (QEMU) is a later option.
- **STM32:** Blue Pill (F103C8), Black Pill (F401/F411), Nucleo boards (QEMU / Renode).
- **Others:** 8051 (AT89S52), PIC16F877A, MSP430 LaunchPad, Teensy, Arduino Nano Every / Nano 33 / Uno R4, micro:bit.

### Phase 6 — Website
- Same React UI with the WebAssembly engine.
- Hosted compile server.
- Project sharing.

---

## 5. Component definition (draft)

```ts
interface ComponentDef {
  type: string;            // "led", "resistor", "arduino-uno"
  name: string;            // display name
  category: string;        // "Basic", "Microcontrollers", ...
  pins: { id: string; x: number; y: number; label?: string }[];
  props: Record<string, PropSpec>;   // resistance, colour, ...
  render: (props, state) => SVG;     // artwork, reacts to simulation state
  electrical?: (ctx) => void;        // stamps into the circuit solver
  behaviour?: BehaviourModel;        // MCU, bus device, logic, ...
}
```

---

## 6. Repository layout

```
tinker_fox/
├─ docs/                  plans and design notes
├─ src/                   React UI
│  ├─ components/         UI panels (library, canvas, editor, instruments)
│  ├─ parts/              component definitions
│  ├─ sim/                solver, MCU emulation, scheduler
│  └─ store/              app state
└─ src-tauri/             Rust backend (compiler sidecar, native engines)
```
