// Batch 18: RFID tag parts read by the RC522, PN532 and the 125 kHz USB reader; RAMPS 1.4.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const uno = (build: Build, code: string, seconds: number) => measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lines = (r: Result) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

{
  const r = await uno((add, wire) => {
    add('rf', 'rc522');
    add('card', 'rfid-tag', { kind: 'mifare', uid: '04 7F 2C 91', over: 'rf' });
    for (const [p, q] of [['3.3V', '3.3V'], ['GND', 'GND.1'], ['SDA', '10'], ['SCK', '13'], ['MOSI', '11'], ['MISO', '12'], ['RST', '9']]) wire(`rf:${p}`, `uno:${q}`);
  }, `#include <SPI.h>
#include <MFRC522.h>
MFRC522 rfid(10, 9);
void setup(){ Serial.begin(115200); SPI.begin(); rfid.PCD_Init(); }
void loop(){ if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  for (byte i = 0; i < rfid.uid.size; i++) Serial.print(rfid.uid.uidByte[i], HEX); Serial.println(); rfid.PICC_HaltA(); }`, 0.4);
  check('RC522 reads a MIFARE card part held over it', lines(r)[0], '47F2C91');
}

{
  const r = await uno((add, wire) => {
    add('s', 'pn532', { present: false });
    add('tag', 'rfid-tag', { kind: 'ntag', uid: 'A1 B2 C3 D4', over: 's' });
    wire('s:VCC', 'uno:5V');
    wire('s:GND', 'uno:GND.1');
    wire('s:SDA', 'uno:A4');
    wire('s:SCL', 'uno:A5');
    wire('s:IRQ', 'uno:2');
  }, `#include <Adafruit_PN532.h>
Adafruit_PN532 nfc(2, 3);
void setup(){ Serial.begin(115200); nfc.begin(); nfc.SAMConfig(); }
void loop(){ uint8_t uid[7], len; if (nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &len, 100)) { for (int i = 0; i < len; i++) Serial.print(uid[i], HEX); Serial.println(); } delay(50); }`, 0.8);
  check('PN532 reads an NFC sticker part held over it', lines(r).pop(), 'A1B2C3D4');
}

{
  const r = await measure(
    circuit((add) => {
      add('usb', 'usb-rfid-125k');
      add('fob', 'rfid-tag', { kind: 'em4100', uid: '1A 00 01 E2 40', over: 'usb' });
    }),
    0.6,
  );
  check('125 kHz USB reader types the EM4100 card number', String(r.view('usb')?.typed ?? '').trim(), '0000123456');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('mega', 'arduino-mega');
        add('ramps', 'ramps-14');
        add('psu', 'power-supply', { voltage: 12, limit: 5 });
        add('heater', 'resistor', { resistance: 12 });
        add('ntc', 'ntc-thermistor');
        for (const p of ['A0', 'A1', '38', '10', 'A13']) wire(`ramps:${p}`, `mega:${p}`);
        wire('ramps:5V', 'mega:5V');
        wire('ramps:GND', 'mega:GND.1');
        wire('ramps:12V+', 'psu:+');
        wire('ramps:12V-', 'psu:-');
        wire('ramps:HE0+', 'heater:1');
        wire('heater:2', 'ramps:HE0-');
        wire('ramps:T0', 'ntc:1');
        wire('ntc:2', 'ramps:GND');
      },
      {
        mega: `void setup(){ Serial.begin(115200); pinMode(A0, OUTPUT); pinMode(A1, OUTPUT); pinMode(38, OUTPUT); pinMode(10, OUTPUT);
  digitalWrite(38, LOW); digitalWrite(A1, HIGH);
  for (int i = 0; i < 200; i++) { digitalWrite(A0, HIGH); delayMicroseconds(50); digitalWrite(A0, LOW); delayMicroseconds(50); }
  digitalWrite(10, HIGH); Serial.println(analogRead(A13)); }
void loop(){}`,
      },
    ),
    0.2,
  );
  check('RAMPS 1.4: 200 X step pulses with EN low', r('ramps', 'x'), 200);
  check('RAMPS 1.4: D10 switches the hotend MOSFET (A)', r('heater', 'current'), 1, 0.02);
  check('RAMPS 1.4: thermistor T0 at 25 °C through the 4.7 kΩ pull-up (A13)', Number(lines(r)[0]), Math.round((1023 * 10_000) / 14_700), 6);
}

finish('batch 18');
