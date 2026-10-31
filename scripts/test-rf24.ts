// Two Arduinos talking over nRF24L01+ radios with the RF24 library.
import { compileSketch } from './compiler.mjs';
import { Simulator } from '../src/sim/simulator';
import { check, circuit, finish } from './testkit';

const radio = (add: (id: string, t: string, p?: Record<string, unknown>) => void, wire: (a: string, b: string) => void, board: string, id: string) => {
  add(id, 'nrf24l01');
  wire(`${id}:VCC`, `${board}:3.3V`); wire(`${id}:GND`, `${board}:GND.1`);
  wire(`${id}:CE`, `${board}:9`); wire(`${id}:CSN`, `${board}:10`);
  wire(`${id}:SCK`, `${board}:13`); wire(`${id}:MOSI`, `${board}:11`); wire(`${id}:MISO`, `${board}:12`);
};
const TX = `#include <SPI.h>
#include <RF24.h>
RF24 radio(9, 10); const byte addr[6] = "NODE1"; unsigned long n = 0;
void setup(){ Serial.begin(115200); Serial.println(radio.begin() ? "tx ok" : "tx fail"); radio.openWritingPipe(addr); radio.setPALevel(RF24_PA_LOW); radio.stopListening(); }
void loop(){ n++; bool ok = radio.write(&n, sizeof(n)); Serial.println(ok ? "ack" : "lost"); delay(100); }`;
const RX = `#include <SPI.h>
#include <RF24.h>
RF24 radio(9, 10); const byte addr[6] = "NODE1";
void setup(){ Serial.begin(115200); Serial.println(radio.begin() ? "rx ok" : "rx fail"); radio.openReadingPipe(1, addr); radio.setPALevel(RF24_PA_LOW); radio.startListening(); }
void loop(){ if (radio.available()) { unsigned long v; radio.read(&v, sizeof(v)); Serial.print("got "); Serial.println(v); } }`;

const project = circuit((add, wire) => {
  add('tx', 'arduino-uno');
  add('rx', 'arduino-uno');
  radio(add, wire, 'tx', 'r1');
  radio(add, wire, 'rx', 'r2');
}, { tx: TX, rx: RX });

const hex: Record<string, string> = {};
for (const id of ['tx', 'rx']) {
  const res = await compileSketch(project.code[id], 'arduino:avr:uno');
  if (!res.ok) throw new Error(res.log);
  hex[id] = res.hex;
}
const out: Record<string, string> = { tx: '', rx: '' };
const sim = new Simulator({ serial: (id, b) => (out[id] += String.fromCharCode(b)) });
sim.start(project, hex);
sim.runFor(0.75);
sim.stop();
const rxLines = out.rx.trim().split('\n').map((l) => l.trim());
const txLines = out.tx.trim().split('\n').map((l) => l.trim());
check('RF24 begin() on both boards', `${txLines[0]} / ${rxLines[0]}`, 'tx ok / rx ok');
check('Transmitter gets ACKs', txLines.slice(1).filter((l) => l === 'ack').length >= 5 ? 1 : 0, 1);
check('Receiver gets counter 1, 2, 3…', rxLines.slice(1, 4).join(','), 'got 1,got 2,got 3');
finish('rf24');
