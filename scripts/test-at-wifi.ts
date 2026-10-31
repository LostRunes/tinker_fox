// AT-command Wi-Fi modules: raw AT commands to an Ai-WB2-12F, WiFiEsp on the Mega + WiFi combo board,
// both talking to a real local TCP server.
import { Worker } from 'node:worker_threads';
import { check, circuit, finish, measure } from './testkit';

// The simulation runs synchronously on this thread, so the server lives on its own thread to answer meanwhile.
const server = new Worker(
  `const { createServer } = require('node:net');
  const { parentPort } = require('node:worker_threads');
  const srv = createServer((sock) => {
    sock.on('error', () => {});
    sock.write('hello from server\\n');
    sock.on('data', (d) => sock.write('echo:' + d.toString().trim() + '\\n'));
  });
  srv.listen(0, '127.0.0.1', () => parentPort.postMessage(srv.address().port));`,
  { eval: true },
);
const PORT = await new Promise<number>((resolve) => server.once('message', resolve));

// Raw AT commands from a Mega's Serial1; replies are copied to the Serial Monitor.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('m', 'arduino-mega');
        add('w', 'ai-wb2-12f');
        wire('w:VCC', 'm:3.3V');
        wire('w:GND', 'm:GND.1');
        wire('w:RXD', 'm:18');
        wire('w:TXD', 'm:19');
      },
      {
        m: `String reply(unsigned long ms) { String s; unsigned long t = millis(); while (millis() - t < ms) while (Serial1.available()) s += (char)Serial1.read(); return s; }
void cmd(const char *c, unsigned long ms) { Serial1.println(c); String s = reply(ms); s.replace("\\r", ""); s.replace("\\n", "|"); Serial.println(s); }
void setup() {
  Serial.begin(115200); Serial1.begin(115200);
  delay(100); reply(50);
  cmd("ATE0", 100);
  cmd("AT+CWJAP=\\"TinkerFox\\",\\"secret\\"", 2500);
  cmd("AT+CIFSR", 200);
  cmd("AT+CIPSTART=\\"TCP\\",\\"127.0.0.1\\",${PORT}", 1500);
  cmd("AT+CIPSEND=4", 200);
  Serial1.print("ping");
  String s = reply(1500); s.replace("\\r", ""); s.replace("\\n", "|"); Serial.println(s);
}
void loop() {}`,
      },
    ),
    7,
  );
  const out = r.serial();
  check('Ai-WB2: AT+CWJAP joins and gets an IP', /WIFI CONNECTED\|WIFI GOT IP\|\|OK/.test(out) ? 'ok' : out.slice(0, 200), 'ok');
  check('Ai-WB2: AT+CIFSR reports the address', /\+CIFSR:STAIP,"192\.168\.1\.\d+"/.test(out) ? 'ok' : out.slice(0, 200), 'ok');
  check('Ai-WB2: CIPSTART connects and the greeting arrives as +IPD', /CONNECT[\s\S]*\+IPD,18:hello from server/.test(out) ? 'ok' : out.slice(0, 300), 'ok');
  check('Ai-WB2: CIPSEND sends, the echo comes back', /SEND OK[\s\S]*\+IPD,10:echo:ping/.test(out) ? 'ok' : out.slice(-300), 'ok');
}

// WiFiEsp on the Mega + WiFi combo (Serial3 to the on-board ESP8266).
{
  const r = await measure(
    circuit((add) => add('m', 'mega-wifi-r3-combo'), {
      m: `#include <WiFiEsp.h>
WiFiEspClient client;
void setup() {
  Serial.begin(115200); Serial3.begin(115200);
  WiFi.init(&Serial3);
  if (WiFi.status() == WL_NO_SHIELD) { Serial.println("no shield"); return; }
  WiFi.begin("TinkerFox", "secret");
  Serial.print("ip "); Serial.println(WiFi.localIP());
  if (!client.connect(IPAddress(127, 0, 0, 1), ${PORT})) { Serial.println("connect failed"); return; }
  unsigned long t = millis(); while (!client.available() && millis() - t < 3000) delay(5);
  String line; while (client.available()) { char c = client.read(); if (c == '\\n') break; line += c; }
  Serial.println("got " + line);
}
void loop() {}`,
    }),
    14,
  );
  const out = r.serial();
  check('Mega + WiFi: WiFiEsp joins and reads its IP', /ip 192\.168\.1\.\d+/.test(out) ? 'ok' : out.slice(-200), 'ok');
  check('Mega + WiFi: WiFiEspClient reads the server greeting', /got hello from server/.test(out) ? 'ok' : out.slice(-200), 'ok');
}

// DIP switches set to USB ↔ ATmega: the ESP8266 is not on the port.
{
  const r = await measure(
    circuit((add) => add('m', 'mega-wifi-r3-combo', { dip: 'usb-mcu' }), {
      m: `void setup() { Serial.begin(115200); Serial3.begin(115200); Serial3.println("AT"); delay(300); Serial.println(Serial3.available() ? "answer" : "silent"); }
void loop() {}`,
    }),
    0.6,
  );
  check('Mega + WiFi: DIP switches off isolate the ESP8266', r.serial().trim().split('\n').pop()?.trim() ?? '', 'silent');
}

await server.terminate();
finish('AT Wi-Fi');
