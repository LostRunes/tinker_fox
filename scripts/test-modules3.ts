// Batch 3: IR remote, RFID, DFPlayer, INA219, ACS712, voltage sensor, MAX30102.
import { compileSketch } from './compiler.mjs';
import { Simulator } from '../src/sim/simulator';
import type { Project } from '../src/types';
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

/** Runs a sketch, applying edits (like pressing a remote key) at given times. */
async function runWithEdits(project: Project, edits: [number, (p: Project) => void][], until: number) {
  const res = await compileSketch(project.code.uno, 'arduino:avr:uno');
  if (!res.ok) throw new Error(res.log);
  let serial = '';
  const sim = new Simulator({ serial: (_i, b) => (serial += String.fromCharCode(b)) });
  sim.start(project, { uno: res.hex });
  let t = 0;
  for (const [at, edit] of edits) {
    sim.runFor(at - t);
    t = at;
    edit(project);
    project.parts = project.parts.map((p) => ({ ...p, props: { ...p.props } }));
    sim.rebuild(project);
  }
  sim.runFor(until - t);
  sim.stop();
  return serial;
}

// IR remote key "2" (NEC 0x18) decoded by IRremote
{
  const project = circuit((add, wire) => {
    add('uno', 'arduino-uno');
    add('ir', 'ir-receiver');
    add('remote', 'ir-remote');
    wire('ir:VCC', 'uno:5V');
    wire('ir:GND', 'uno:GND.1');
    wire('ir:OUT', 'uno:11');
  }, {
    uno: `#include <IRremote.hpp>
void setup(){ Serial.begin(115200); IrReceiver.begin(11, false); }
void loop(){ if (IrReceiver.decode()) { if (IrReceiver.decodedIRData.protocol == NEC) { Serial.print(IrReceiver.decodedIRData.address, HEX); Serial.print(' '); Serial.println(IrReceiver.decodedIRData.command, HEX); } IrReceiver.resume(); } }`,
  });
  const serial = await runWithEdits(project, [[0.3, (p) => (p.parts.find((x) => x.id === 'remote')!.props.press = { code: 0x18, id: 1 })]], 0.5);
  check('IR remote key "2" → IRremote (addr cmd)', serial.trim().split('\n').pop()?.trim() ?? '', '0 18');
}

// RC522 reads the card UID after it is tapped
{
  const project = circuit((add, wire) => {
    add('uno', 'arduino-uno');
    add('rf', 'rc522', { uid: 'DE AD BE EF' });
    wire('rf:3.3V', 'uno:3.3V');
    wire('rf:GND', 'uno:GND.1');
    wire('rf:SDA', 'uno:10');
    wire('rf:SCK', 'uno:13');
    wire('rf:MOSI', 'uno:11');
    wire('rf:MISO', 'uno:12');
    wire('rf:RST', 'uno:9');
  }, {
    uno: `#include <SPI.h>
#include <MFRC522.h>
MFRC522 rfid(10, 9);
void setup(){ Serial.begin(115200); SPI.begin(); rfid.PCD_Init(); Serial.println(rfid.PCD_ReadRegister(MFRC522::VersionReg), HEX); }
void loop(){ if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  for (byte i = 0; i < rfid.uid.size; i++) { Serial.print(rfid.uid.uidByte[i], HEX); }
  Serial.print(' '); Serial.println(rfid.PICC_GetType(rfid.uid.sak)); rfid.PICC_HaltA(); }`,
  });
  const serial = await runWithEdits(project, [[0.2, (p) => (p.parts.find((x) => x.id === 'rf')!.props.present = true)]], 0.5);
  const lines = serial.trim().split('\n').map((l) => l.trim());
  check('RC522 version register', lines[0] ?? '', '92');
  check('RC522 card UID + type (PICC_TYPE_MIFARE_1K = 4)', lines[1] ?? '', 'DEADBEEF 4');
  check('RC522 reports the tap once (halted afterwards)', lines.length, 2);
}

// DFPlayer: begin() succeeds, play track 3, BUSY low, volume query
{
  const r = await run((add, wire) => {
    add('df', 'dfplayer-mini');
    wire('df:VCC', 'uno:5V');
    wire('df:GND', 'uno:GND.1');
    wire('df:TX', 'uno:10');
    wire('df:RX', 'uno:11');
    wire('df:BUSY', 'uno:4');
  }, `#include <SoftwareSerial.h>
#include <DFRobotDFPlayerMini.h>
SoftwareSerial ss(10, 11); DFRobotDFPlayerMini mp3;
void setup(){ Serial.begin(115200); ss.begin(9600); pinMode(4, INPUT);
  bool ok = mp3.begin(ss); mp3.volume(17); mp3.play(3); delay(300);
  Serial.print(ok); Serial.print(' '); Serial.println(digitalRead(4)); }
void loop(){}`, 3.5);
  check('DFPlayer begin() ok / BUSY low while playing', lastLine(r), '1 0');
  check('DFPlayer volume set to 17', (r.view('df')?.volume as number) ?? -1, 17);
  check('DFPlayer playing track 3', (r.view('df')?.track as number) ?? -1, 3);
}

// INA219: 5 V through 100 Ω load → 50 mA, bus ≈ 4.995 V
{
  const r = await run((add, wire) => {
    add('ina', 'ina219');
    add('psu', 'power-supply', { voltage: 5 });
    add('rl', 'resistor', { resistance: 100 });
    wire('ina:VCC', 'uno:5V'); wire('ina:GND', 'uno:GND.1'); wire('ina:SDA', 'uno:A4'); wire('ina:SCL', 'uno:A5');
    wire('psu:+', 'ina:VIN+'); wire('ina:VIN-', 'rl:1'); wire('rl:2', 'psu:-'); wire('psu:-', 'uno:GND.2');
  }, `#include <Adafruit_INA219.h>
Adafruit_INA219 ina;
void setup(){ Serial.begin(115200); ina.begin(); Serial.print(ina.getCurrent_mA(), 1); Serial.print(' '); Serial.println(ina.getBusVoltage_V(), 2); }
void loop(){}`, 0.3);
  const [mA, v] = lastLine(r).split(' ').map(parseFloat);
  check('INA219 current (mA)', mA, 49.95, 0.3);
  check('INA219 bus voltage (V)', v, 4.99, 0.02);
}

// ACS712-5A: 1 A load → OUT = 2.5 + 0.185 V
{
  const r = await run((add, wire) => {
    add('acs', 'acs712-5a');
    add('psu', 'power-supply', { voltage: 5, limit: 3 });
    add('rl', 'resistor', { resistance: 5 });
    wire('acs:VCC', 'uno:5V'); wire('acs:GND', 'uno:GND.1'); wire('acs:OUT', 'uno:A0');
    wire('psu:+', 'acs:IP+'); wire('acs:IP-', 'rl:1'); wire('rl:2', 'psu:-');
  }, `void setup(){ Serial.begin(115200); } void loop(){ Serial.println(analogRead(A0) * 5.0 / 1023, 3); delay(20); }`, 0.2);
  check('ACS712 output at ~1 A (V)', parseFloat(lastLine(r)), 2.5 + 0.185, 0.01);
}

// Voltage sensor: 12 V in → S = 2.4 V
{
  const r = await run((add, wire) => {
    add('vs', 'voltage-sensor-25v');
    add('psu', 'power-supply', { voltage: 12 });
    wire('psu:+', 'vs:VCC'); wire('psu:-', 'vs:GND'); wire('vs:-', 'uno:GND.1'); wire('vs:S', 'uno:A1');
  }, `void setup(){ Serial.begin(115200); } void loop(){ Serial.println(analogRead(A1) * 5.0 / 1023 * 5, 2); delay(20); }`, 0.2);
  check('Voltage sensor reconstructs 12 V', parseFloat(lastLine(r)), 12, 0.05);
}

// MAX30102 with the SparkFun library: part found, IR level with finger
{
  const r = await run((add, wire) => {
    add('hr', 'max30102', { bpm: 75 });
    wire('hr:VIN', 'uno:5V'); wire('hr:GND', 'uno:GND.1'); wire('hr:SDA', 'uno:A4'); wire('hr:SCL', 'uno:A5');
  }, `#include <Wire.h>
#include "MAX30105.h"
MAX30105 s;
void setup(){ Serial.begin(115200); bool ok = s.begin(Wire, I2C_SPEED_FAST); s.setup(); delay(200); long ir = s.getIR();
  Serial.print(ok); Serial.print(' '); Serial.println(ir > 100000 && ir < 115000 ? "finger" : "none"); }
void loop(){}`, 0.6);
  check('MAX30102 detected + finger IR level', lastLine(r), '1 finger');
}

finish('batch-3');
