// Heltec ESP32-S3 + SX1262 boards: RadioLib on the SX1262 command interface, packets between two SX1262s and
// to an SX1278 (T-Beam, LoRa library) on matching settings, and the on-board OLED.
import { check, circuit, finish, measure } from './testkit';

const TX = `#include <RadioLib.h>
#include <Wire.h>
#include <Adafruit_SSD1306.h>
SX1262 radio = new Module(8, 14, 12, 13);
Adafruit_SSD1306 display(128, 64, &Wire, -1);
int n = 0;
void setup() {
  Serial.begin(115200);
  SPI.begin(9, 11, 10, 8);
  Serial.println(radio.begin(868.0, 125.0, 9) == RADIOLIB_ERR_NONE ? "tx ready" : "tx failed");
  Wire.begin(17, 18);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.fillRect(0, 0, 16, 8, SSD1306_WHITE);
  display.display();
}
void loop() {
  int st = radio.transmit("ping " + String(n++));
  Serial.println(st == RADIOLIB_ERR_NONE ? "sent" : "tx error");
  delay(300);
}`;

const RX = `#include <RadioLib.h>
SX1262 radio = new Module(8, 14, 12, 13);
void setup() {
  Serial.begin(115200);
  SPI.begin(9, 11, 10, 8);
  Serial.println(radio.begin(868.0, 125.0, 9) == RADIOLIB_ERR_NONE ? "rx ready" : "rx failed");
}
void loop() {
  String s;
  if (radio.receive(s) == RADIOLIB_ERR_NONE) {
    Serial.print("got "); Serial.print(s); Serial.print(" rssi "); Serial.println(radio.getRSSI(), 0);
  }
}`;

const TBEAM = `#include <SPI.h>
#include <LoRa.h>
void setup() {
  Serial.begin(115200);
  SPI.begin(5, 19, 27, 18);
  LoRa.setPins(18, 23, 26);
  LoRa.begin(868E6);
  LoRa.setSpreadingFactor(9);
}
void loop() {
  if (LoRa.parsePacket()) {
    String s;
    while (LoRa.available()) s += (char)LoRa.read();
    Serial.println("tbeam " + s);
  }
}`;

const r = await measure(
  circuit(
    (add) => {
      add('tx', 'heltec-wifi-lora-32-v3');
      add('rx', 'heltec-wireless-stick-lite-v3', { rssi: -72 });
      add('tb', 'ttgo-t-beam');
    },
    { tx: TX, rx: RX, tb: TBEAM },
  ),
  2,
);
const txOut = r.serial('tx');
const rxOut = r.serial('rx');
const tbOut = r.serial('tb');
check('Heltec V3: RadioLib finds the SX1262 and transmits', /tx ready[\s\S]*sent/.test(txOut) ? 'ok' : txOut.slice(0, 120), 'ok');
check('Stick Lite V3: receives the packets with their RSSI', /got ping \d+ rssi -72/.test(rxOut) ? 'ok' : rxOut.slice(0, 160), 'ok');
check('T-Beam SX1278 (LoRa library) hears the SX1262 on matching settings', /tbeam ping \d+/.test(tbOut) ? 'ok' : tbOut.slice(0, 120), 'ok');
const fb = r.view('tx')?.ram as Uint8Array | undefined;
check('Heltec V3: OLED shows the drawn block', fb ? [...fb.slice(0, 16)].every((b) => b === 0xff) ? 'ok' : [...fb.slice(0, 16)].join(',') : 'no view', 'ok');

finish('heltec');
