// ENC28J60 with EtherCard on an Uno: DHCP from the virtual router, DNS, and an HTTP GET to a real local server
// through the router's TCP termination.
import { Worker } from 'node:worker_threads';
import { check, circuit, finish, measure } from './testkit';

// The simulation runs synchronously on this thread, so the server lives on its own thread to answer meanwhile.
const server = new Worker(
  `const { createServer } = require('node:http');
  const { parentPort } = require('node:worker_threads');
  const srv = createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain', Connection: 'close' }); res.end('hi from server ' + req.url); });
  srv.listen(0, '127.0.0.1', () => parentPort.postMessage(srv.address().port));`,
  { eval: true },
);
const PORT = await new Promise<number>((resolve) => server.once('message', resolve));

const r = await measure(
  circuit(
    (add, wire) => {
      add('uno', 'arduino-uno');
      add('eth', 'enc28j60');
      wire('eth:VCC', 'uno:3.3V');
      wire('eth:GND', 'uno:GND.1');
      for (const [p, q] of [['SI', '11'], ['SO', '12'], ['SCK', '13'], ['CS', '10']]) wire(`eth:${p}`, `uno:${q}`);
    },
    {
      uno: `#include <EtherCard.h>
static byte mymac[] = {0x74, 0x69, 0x69, 0x2D, 0x30, 0x31};
byte Ethernet::buffer[700];
const char website[] PROGMEM = "localhost";
static bool done = false;
static void reply(byte status, word off, word len) {
  Ethernet::buffer[off + len] = 0;
  char *body = strstr((char *)Ethernet::buffer + off, "\\r\\n\\r\\n");
  Serial.print("body ");
  Serial.println(body ? body + 4 : "?");
  done = true;
}
void setup() {
  Serial.begin(115200);
  if (ether.begin(sizeof Ethernet::buffer, mymac, 10) == 0) Serial.println("no chip");
  if (!ether.dhcpSetup()) Serial.println("dhcp failed");
  ether.printIp("ip ", ether.myip);
  if (!ether.dnsLookup(website)) Serial.println("dns failed");
  ether.printIp("srv ", ether.hisip);
  ether.hisport = ${PORT};
  ether.browseUrl(PSTR("/"), "hello", website, reply);
}
void loop() {
  ether.packetLoop(ether.packetReceive());
}`,
    },
  ),
  8,
);
const out = r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
check('ENC28J60 + EtherCard: DHCP address from the virtual router', /^ip 192\.168\.1\.\d+$/.test(out[0] ?? '') ? 'leased' : out.join('|'), 'leased');
check('ENC28J60 + EtherCard: DNS gives the router-side address for the name', /^srv 10\.200\.\d+\.\d+$/.test(out[1] ?? '') ? 'resolved' : out.join('|'), 'resolved');
check('ENC28J60 + EtherCard: HTTP GET reaches the real server', out.find((l) => l.startsWith('body')) ?? out.join('|'), 'body hi from server /hello');

{
  const r2 = await measure(
    circuit(
      (add, wire) => {
        add('nano', 'arduino-nano');
        add('sh', 'nano-ethernet-shield');
        wire('sh:5V', 'nano:5V');
        wire('sh:GND', 'nano:GND.1');
        for (const p of ['10', '11', '12', '13', '2']) wire(`sh:D${p}`, `nano:${p}`);
      },
      {
        nano: `#include <EtherCard.h>
static byte mymac[] = {0x74, 0x69, 0x69, 0x2D, 0x30, 0x32};
byte Ethernet::buffer[500];
void setup() { Serial.begin(115200); ether.begin(sizeof Ethernet::buffer, mymac, 10); Serial.println(ether.dhcpSetup() ? "dhcp ok" : "dhcp failed"); }
void loop() {}`,
      },
    ),
    3,
  );
  check('Nano Ethernet shield: DHCP through the ENC28J60', r2.serial().trim(), 'dhcp ok');
}

await server.terminate();
finish('enc28j60');
