// Serial modules over hardware UART and SoftwareSerial.
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const text = (r: Awaited<ReturnType<typeof measure>>, id: string) => (r.view(id)?.text as string) ?? '';

// Board Serial (hardware TX on D1) → USB-TTL adapter terminal
{
  const r = await run((add, wire) => {
    add('t', 'usb-ttl');
    wire('t:RXD', 'uno:1');
    wire('t:GND', 'uno:GND.1');
  }, `void setup(){ Serial.begin(9600); Serial.println("hello pc"); } void loop(){}`, 0.1);
  check('Hardware UART → USB-TTL terminal', text(r, 't').trim(), 'hello pc');
}

// SoftwareSerial on pins 10/11 → HC-05 phone panel
{
  const r = await run((add, wire) => {
    add('bt', 'hc-05');
    wire('bt:VCC', 'uno:5V');
    wire('bt:GND', 'uno:GND.1');
    wire('bt:RXD', 'uno:11');
    wire('bt:TXD', 'uno:10');
  }, `#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);
void setup(){ bt.begin(9600); bt.println("to phone"); } void loop(){}`, 0.1);
  check('SoftwareSerial → HC-05', text(r, 'bt').trim(), 'to phone');
}

// GPS NMEA via SoftwareSerial + TinyGPSPlus
{
  const r = await run((add, wire) => {
    add('g', 'neo-6m', { lat: 20.2961, lon: 85.8245, sats: 9 });
    wire('g:VCC', 'uno:5V');
    wire('g:GND', 'uno:GND.1');
    wire('g:TX', 'uno:4');
    wire('g:RX', 'uno:3');
  }, `#include <SoftwareSerial.h>
#include <TinyGPSPlus.h>
SoftwareSerial ss(4, 3); TinyGPSPlus gps;
void setup(){ Serial.begin(115200); ss.begin(9600); }
void loop(){ while (ss.available()) gps.encode(ss.read());
  if (gps.location.isUpdated()) { Serial.print(gps.location.lat(), 4); Serial.print(','); Serial.print(gps.location.lng(), 4); Serial.print(','); Serial.println(gps.satellites.value()); } }`, 1.6);
  check('NEO-6M → TinyGPSPlus (lat,lng,sats)', r.serial().trim().split('\n').pop()?.trim() ?? '', '20.2961,85.8245,9');
}

// GPS into the hardware RX pin (D0)
{
  const r = await run((add, wire) => {
    add('g', 'neo-6m', { lat: -33.8568, lon: 151.2153 });
    wire('g:VCC', 'uno:5V');
    wire('g:GND', 'uno:GND.1');
    wire('g:TX', 'uno:0');
  }, `#include <TinyGPSPlus.h>
TinyGPSPlus gps;
void setup(){ Serial.begin(9600); }
void loop(){ while (Serial.available()) gps.encode(Serial.read());
  if (gps.location.isUpdated()) { Serial.print(gps.location.lat(), 4); Serial.print(','); Serial.println(gps.location.lng(), 4); } }`, 1.6);
  const lines = r.serial().split('\n').map((l) => l.trim()).filter((l) => /^-?\d/.test(l));
  check('NEO-6M → hardware Serial (lat,lng)', lines.pop() ?? '', '-33.8568,151.2153');
}

// SIM800L AT exchange over SoftwareSerial
{
  const r = await run((add, wire) => {
    add('m', 'sim800l', { signal: 23 });
    wire('m:VCC', 'uno:5V');
    wire('m:GND', 'uno:GND.1');
    wire('m:TXD', 'uno:7');
    wire('m:RXD', 'uno:8');
  }, `#include <SoftwareSerial.h>
SoftwareSerial gsm(7, 8);
void setup(){ Serial.begin(115200); gsm.begin(9600); gsm.print("AT+CSQ"); gsm.write(13); delay(200); while (gsm.available()) Serial.write(gsm.read()); } void loop(){}`, 0.4);
  check('SIM800L AT+CSQ reply', r.serial().includes('+CSQ: 23,0') && r.serial().includes('OK') ? 1 : 0, 1);
}

finish('uart');
