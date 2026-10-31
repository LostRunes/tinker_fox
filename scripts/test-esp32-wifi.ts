// ESP32 Wi-Fi: WiFi.begin, HTTPClient GET/POST against a local server, a sketch WebServer
// reached from outside, and WiFiUDP (an echo and an NTP-style time server). The helper server runs in a worker thread, because the simulation keeps
// this thread busy.
import { Worker } from 'node:worker_threads';
import { check, circuit, finish, measure } from './testkit';

const shared = new Int32Array(new SharedArrayBuffer(16));
const helper = new Worker(
  `
const { workerData } = require('node:worker_threads');
const http = require('node:http');
const flags = new Int32Array(workerData.sab);
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/hello') res.end('hello esp32');
    else if (req.url === '/echo') res.end('got ' + body);
    else if (req.url === '/chunked') { res.write('part1-'); res.end('part2'); }
    else { res.statusCode = 404; res.end('nope'); }
  });
});
// UDP: echoes datagrams, and answers 48-byte NTP requests with 2024-01-01 00:00:00 UTC.
const udp = require('node:dgram').createSocket('udp4');
udp.on('message', (msg, from) => {
  if (msg.length === 48 && (msg[0] & 7) === 3) {
    const reply = Buffer.alloc(48);
    reply[0] = 0x24; // server mode, version 4
    reply.writeUInt32BE(3913056000, 40); // transmit timestamp, seconds since 1900
    udp.send(reply, from.port, from.address);
  } else udp.send(Buffer.concat([Buffer.from('echo:'), msg]), from.port, from.address);
});
udp.bind(0, '127.0.0.1', () => { Atomics.store(flags, 2, udp.address().port); });
server.listen(0, '127.0.0.1', () => { Atomics.store(flags, 0, server.address().port); Atomics.notify(flags, 0); });
// Act as a browser: fetch the sketch's web page once its server (board port 80 → 8080) is up.
const poll = setInterval(() => {
  http.get('http://127.0.0.1:8080/led?state=on', (res) => {
    let body = '';
    res.on('data', (c) => (body += c));
    res.on('end', () => { if (body.includes('LED is on')) { Atomics.store(flags, 1, 1); clearInterval(poll); } });
  }).on('error', () => {});
}, 50);
`,
  { eval: true, workerData: { sab: shared.buffer } },
);
Atomics.wait(shared, 0, 0, 5000);
const port = shared[0];
while (!Atomics.load(shared, 2)) Atomics.wait(shared, 2, 0, 50);
const udpPort = Atomics.load(shared, 2);

const run = (code: string, seconds: number) => measure(circuit((add) => add('esp', 'esp32-devkit'), { esp: code }), seconds);
const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').map((l) => l.trim());

// WiFi.begin connects after about a second; HTTPClient GET, POST and a chunked response.
{
  const r = await run(
    `#include <WiFi.h>
#include <HTTPClient.h>
void setup() {
  Serial.begin(115200);
  WiFi.begin("TinkerFox-WiFi", "secret");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  Serial.println(WiFi.localIP());
  HTTPClient http;
  http.begin("http://127.0.0.1:${port}/hello");
  Serial.printf("%d %s\\n", http.GET(), http.getString().c_str());
  http.end();
  http.begin("http://127.0.0.1:${port}/echo");
  http.addHeader("Content-Type", "text/plain");
  Serial.printf("%d %s\\n", http.POST("temp=24.5"), http.getString().c_str());
  http.end();
  http.begin("http://127.0.0.1:${port}/chunked");
  Serial.printf("%d %s\\n", http.GET(), http.getString().c_str());
  http.end();
}
void loop() { delay(100); }`,
    3,
  );
  const out = lines(r);
  check('WiFi.localIP() after connecting', out[0] ?? '', '192.168.1.50');
  check('HTTPClient GET', out[1] ?? '', '200 hello esp32');
  check('HTTPClient POST', out[2] ?? '', '200 got temp=24.5');
  check('HTTPClient chunked response', out[3] ?? '', '200 part1-part2');
}

// A sketch WebServer, reached from outside through the forwarded port.
{
  const r = await run(
    `#include <WiFi.h>
#include <WebServer.h>
WebServer server(80);
void setup() {
  Serial.begin(115200);
  pinMode(2, OUTPUT);
  WiFi.begin("TinkerFox-WiFi");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  server.on("/led", []() {
    bool on = server.arg("state") == "on";
    digitalWrite(2, on);
    server.send(200, "text/html", on ? "<h1>LED is on</h1>" : "<h1>LED is off</h1>");
    Serial.println("served " + server.uri());
  });
  server.begin();
}
void loop() { server.handleClient(); delay(2); }`,
    4,
  );
  check('WebServer request from a browser', Atomics.load(shared, 1), 1);
  check('WebServer handler ran', lines(r).includes('served /led') ? 1 : 0, 1);
  check('WebServer handler switched the LED on', r('esp', 'ledL') > 0.0001 ? 1 : 0, 1);
}

// WiFiUDP: a datagram out and its echo back (with the sender's address), then an NTP time request.
{
  const r = await run(
    `#include <WiFi.h>
#include <WiFiUdp.h>
WiFiUDP udp;
void setup() {
  Serial.begin(115200);
  WiFi.begin("TinkerFox-WiFi");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  udp.begin(0);
  udp.beginPacket("127.0.0.1", ${udpPort});
  udp.print("ping 42");
  udp.endPacket();
  unsigned long start = millis();
  while (!udp.parsePacket() && millis() - start < 2000) delay(1);
  char buf[32] = {0};
  udp.read(buf, sizeof buf - 1);
  Serial.printf("%s from %s:%u\\n", buf, udp.remoteIP().toString().c_str(), udp.remotePort() == ${udpPort} ? 1 : 0);
  uint8_t ntp[48] = {0x1B};
  udp.beginPacket(IPAddress(127, 0, 0, 1), ${udpPort});
  udp.write(ntp, 48);
  udp.endPacket();
  start = millis();
  while (udp.parsePacket() != 48 && millis() - start < 2000) delay(1);
  udp.read(ntp, 48);
  unsigned long secs = ((unsigned long)ntp[40] << 24) | ((unsigned long)ntp[41] << 16) | ((unsigned long)ntp[42] << 8) | ntp[43];
  Serial.printf("unix %lu\\n", secs - 2208988800UL);
}
void loop() { delay(100); }`,
    2.5,
  );
  const out = lines(r);
  check('WiFiUDP echo with the sender address', out[0] ?? '', 'echo:ping 42 from 127.0.0.1:1');
  check('WiFiUDP NTP request gets the server time', out[1] ?? '', 'unix 1704067200');
}

await helper.terminate();
finish('esp32 wifi');
