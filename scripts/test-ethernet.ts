// W5100 / W5500 Ethernet: DHCP from the virtual LAN, TCP to a real local server (by IP and by host name
// through the virtual DNS), and the shield's SD card on the same SPI bus.
import { Worker } from 'node:worker_threads';
import { check, circuit, finish, measure } from './testkit';

// The simulation runs synchronously on this thread, so the server lives on its own thread to answer meanwhile.
const server = new Worker(
  `const { createServer } = require('node:net');
  const { parentPort } = require('node:worker_threads');
  const srv = createServer((sock) => {
    // The simulated board may drop the connection abruptly when its run ends.
    sock.on('error', () => {});
    sock.write('hello from server\\n');
    sock.on('data', (d) => sock.write('echo:' + d.toString().trim() + '\\n'));
  });
  srv.listen(0, '127.0.0.1', () => parentPort.postMessage(srv.address().port));`,
  { eval: true },
);
const PORT = await new Promise<number>((resolve) => server.once('message', resolve));

const sketch = (host: string) => `#include <SPI.h>
#include <Ethernet.h>
byte mac[] = {0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0xED};
EthernetClient client;
void setup(){ Serial.begin(115200);
  if (Ethernet.begin(mac, 4000, 1000) == 0) { Serial.println("dhcp failed"); return; }
  Serial.print("ip "); Serial.println(Ethernet.localIP());
  if (!client.connect(${host}, ${PORT})) { Serial.println("connect failed"); return; }
  unsigned long t = millis(); while (!client.available() && millis() - t < 3000) delay(5);
  Serial.println(client.readStringUntil('\\n'));
  client.println("ping");
  t = millis(); while (!client.available() && millis() - t < 3000) delay(5);
  Serial.println(client.readStringUntil('\\n'));
  client.stop(); }
void loop(){}`;
const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

for (const [type, vcc, host, label] of [
  ['w5100-module', '5V', 'IPAddress(127, 0, 0, 1)', 'W5100 (by IP)'],
  ['w5500-module', '3V3', '"localhost"', 'W5500 (by name through the virtual DNS)'],
] as const) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('eth', type);
        wire(`eth:${vcc}`, vcc === '5V' ? 'uno:5V' : 'uno:3.3V');
        wire('eth:GND', 'uno:GND.1');
        for (const [p, q] of [['MOSI', '11'], ['MISO', '12'], ['SCK', '13'], ['CS', '10']]) wire(`eth:${p}`, `uno:${q}`);
      },
      { uno: sketch(host) },
    ),
    4,
  );
  const out = lines(r);
  check(`${label}: DHCP lease from the virtual LAN`, /^ip 192\.168\.1\.\d+$/.test(out[0] ?? '') ? 'leased' : out.join('|'), 'leased');
  check(`${label}: greeting from a real TCP server`, out[1] ?? out.join('|'), 'hello from server');
  check(`${label}: request and reply`, out[2] ?? out.join('|'), 'echo:ping');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('sh', 'w5100-shield');
        for (const p of ['D10', 'D11', 'D12', 'D13', 'D4']) wire(`sh:${p}`, `uno:${p.slice(1)}`);
        wire('sh:5V', 'uno:5V');
        wire('sh:GND', 'uno:GND.1');
      },
      {
        uno: `#include <SPI.h>
#include <SD.h>
#include <Ethernet.h>
byte mac[] = {0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0x01};
void setup(){ Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH);
  Serial.println(SD.begin(4) && SD.exists("README.TXT") ? "sd ok" : "sd fail");
  Serial.println(Ethernet.begin(mac, 4000, 1000) ? "eth ok" : "eth fail"); }
void loop(){}`,
      },
    ),
    2,
  );
  check('Ethernet shield: microSD (CS D4) and W5100 (CS D10) share the bus', lines(r).join(' '), 'sd ok eth ok');
}

await server.terminate();
finish('ethernet');
