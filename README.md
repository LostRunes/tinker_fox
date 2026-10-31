# Tinker Fox

An electronics simulator in the spirit of Tinkercad Circuits and Wokwi. You place parts on a breadboard, wire them up, write Arduino code, and simulate with real compiled firmware.

See [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) for the roadmap.

## Requirements

- Node.js 20+
- Rust (stable) and, on Windows, Visual Studio C++ Build Tools — for the desktop app
- ~400 MB disk for the Arduino toolchain

## Setup

```sh
npm install
npm run setup:arduino   # downloads arduino-cli + AVR core into tools/
```

## Run

```sh
npm run desktop         # desktop app (Tauri)
npm run dev             # browser at http://localhost:1420
npm test                # headless simulator checks
npx tsx scripts/profile-sim.ts   # time split: circuit solver vs CPU emulator
npm run desktop:build   # installer in src-tauri/target/release/bundle
```

## Using it

| Action | How |
|---|---|
| Add a part | Drag from **PARTS.EXE**, or click it |
| Move | Drag the part; its wires follow. Dragging a breadboard carries the parts plugged into it |
| Wire | Click a pin, click empty space to add bends (`Backspace` removes one), click another pin to finish |
| Wire colour | Palette at the top of the canvas, or keys `1`–`9`, `0` while drawing or with a wire selected |
| Re-route a wire | Select it, then drag its end handles to another pin or drag its bends; double-click to add or remove a bend |
| Check connections | Connected pins show a green dot; hover a pin to highlight everything on the same net |
| Rotate / delete | `R` / `Delete`, or the inspector buttons |
| Pan / zoom | Drag empty canvas or hold `Space`; mouse wheel, `+`/`−`, or the zoom buttons (**Fit**, **Pins** toggles pin labels) |
| Hide panels | Yellow dot on a window title bar, or `Ctrl+B` (parts), `Ctrl+E` (code), `Ctrl+J` (serial) |
| Theme | **☾ Night lab** / **☀ Sticker** button |
| Simulate | `F5` or **Start simulation** |
| Press a button / turn a knob | Click or drag it while simulating |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` |
| Save / open | `Ctrl+S` / `Ctrl+O` (`.tfox` files) |

Legs pushed into breadboard holes connect automatically. Instruments (multimeter, power supply, function generator, oscilloscope) are set up in the inspector. Use **⧉ Pop out** for a large view. The **Examples** menu has ready-made circuits.

## How it works

- **Firmware**: sketches compile with `arduino-cli`. The ATmega328P runs cycle-accurately in [avr8js](https://github.com/wokwi/avr8js).
- **Circuit**: a nodal-analysis solver (`src/sim/solver.ts`, device models in `src/sim/devices.ts`) computes real voltages and currents for diodes, transistors, op-amps, the 555 and regulators.
  - Resistive circuits are solved only when a pin changes, and the results are cached.
  - Circuits with capacitors, timers or signal sources are time-stepped in lockstep with the CPU.
- **Parts**: each component is one definition in `src/parts/`, with its pins, artwork, properties and electrical model.

```
src/
  parts/      component definitions
  sim/        solver, AVR runner, simulator, compile client
  ui/         canvas, library, inspector, editor, serial tools
src-tauri/    desktop backend (compiler, file dialogs)
scripts/      toolchain setup, headless tests
```
