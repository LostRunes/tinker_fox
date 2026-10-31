// SD card with the Arduino SD library.
import { check, circuit, finish, measure } from './testkit';

const r = await measure(circuit((add, wire) => {
  add('uno', 'arduino-uno');
  add('sd', 'sd-module');
  wire('sd:VCC', 'uno:5V'); wire('sd:GND', 'uno:GND.1');
  wire('sd:CS', 'uno:4'); wire('sd:MOSI', 'uno:11'); wire('sd:MISO', 'uno:12'); wire('sd:SCK', 'uno:13');
}, { uno: `#include <SPI.h>
#include <SD.h>
void setup(){ Serial.begin(115200);
  if (!SD.begin(4)) { Serial.println("init failed"); return; }
  File f = SD.open("README.TXT"); while (f.available()) Serial.write(f.read()); f.close();
  File log = SD.open("log.txt", FILE_WRITE); for (int i = 1; i <= 3; i++) { log.print("line "); log.println(i); } log.close();
  log = SD.open("log.txt"); Serial.print("size="); Serial.println(log.size()); while (log.available()) Serial.write(log.read()); log.close();
  Serial.println(SD.exists("LOG.TXT") ? "exists" : "missing"); }
void loop(){}` }), 1.5);
const out = r.serial().replace(/\r/g, '');
check('SD init + read README.TXT', out.includes('Hello from the Tinker Fox SD card!') ? 1 : 0, 1);
check('SD write + read back log.txt', out.includes('size=24\nline 1\nline 2\nline 3') ? 1 : 0, 1);
check('SD.exists', out.trim().endsWith('exists') ? 1 : 0, 1);
const files = (r.view('sd')?.files as { name: string; size: number }[]) ?? [];
check('Module panel lists LOG.TXT (24 bytes)', files.some((f) => f.name === 'LOG.TXT' && f.size === 24) ? 1 : 0, 1);

finish('sd');
