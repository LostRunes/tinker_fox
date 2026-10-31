// Pico W with MicroPython: network.WLAN, requests (GET and POST JSON) against a local server, a UDP round
// trip through socket, and umqtt.simple publishing to and receiving from a small MQTT broker. The helpers run
// in a worker thread, because the simulation keeps this thread busy.
import { Worker } from 'node:worker_threads';
import { check, circuit, finish, measure } from './testkit';

const shared = new Int32Array(new SharedArrayBuffer(16));
const helper = new Worker(
  `
const { workerData } = require('node:worker_threads');
const http = require('node:http');
const net = require('node:net');
const dgram = require('node:dgram');
const flags = new Int32Array(workerData.sab);
const ready = (i, port) => { Atomics.store(flags, i, port); Atomics.notify(flags, i); };

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.split('?')[0] === '/hello') res.end(JSON.stringify({ greeting: 'hi pico', n: 42 }));
    else res.end(JSON.stringify({ got: JSON.parse(body || 'null') }));
  });
}).listen(0, '127.0.0.1', function () { ready(0, this.address().port); });

const udp = dgram.createSocket('udp4');
udp.on('message', (msg, from) => udp.send(Buffer.concat([Buffer.from('pong:'), msg]), from.port, from.address));
udp.bind(0, '127.0.0.1', () => ready(1, udp.address().port));

// A minimal MQTT 3.1.1 broker: CONNACK, SUBACK, and every PUBLISH delivered to the subscribers.
const subs = [];
net.createServer((sock) => {
  let buf = Buffer.alloc(0);
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = 0, mul = 1, i = 1;
      for (;;) { const b = buf[i++]; len += (b & 127) * mul; mul *= 128; if (!(b & 128)) break; }
      if (buf.length < i + len) return;
      const type = buf[0] >> 4, body = buf.subarray(i, i + len), pkt = buf.subarray(0, i + len);
      buf = buf.subarray(i + len);
      if (type === 1) sock.write(Buffer.from([0x20, 2, 0, 0]));
      else if (type === 8) { subs.push({ sock, topic: body.subarray(4, 4 + body.readUInt16BE(2)).toString() }); sock.write(Buffer.from([0x90, 3, body[0], body[1], 0])); }
      else if (type === 3) { const topic = body.subarray(2, 2 + body.readUInt16BE(0)).toString(); for (const s of subs) if (s.topic === topic) s.sock.write(pkt); }
      else if (type === 12) sock.write(Buffer.from([0xd0, 0]));
    }
  });
  sock.on('error', () => {});
}).listen(0, '127.0.0.1', function () { ready(2, this.address().port); });
`,
  { eval: true, workerData: { sab: shared.buffer } },
);
for (const i of [0, 1, 2]) while (!Atomics.load(shared, i)) Atomics.wait(shared, i, 0, 50);
const [httpPort, udpPort, mqttPort] = [0, 1, 2].map((i) => Atomics.load(shared, i));

const r = await measure(
  circuit((add) => add('pico', 'rpi-pico-w-micropython'), {
    pico: `import network, requests, socket, time
from umqtt.simple import MQTTClient

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect("TinkerFox-WiFi", "secret")
while not wlan.isconnected():
    time.sleep_ms(50)
print("ip", wlan.ifconfig()[0])

r = requests.get("http://127.0.0.1:${httpPort}/hello")
print("get", r.status_code, r.json()["greeting"], r.json()["n"])
r = requests.post("http://127.0.0.1:${httpPort}/echo", json={"temp": 21.5})
print("post", r.json()["got"]["temp"])

s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.sendto(b"ping", ("127.0.0.1", ${udpPort}))
data, addr = s.recvfrom(64)
print("udp", data.decode(), addr[0])
s.close()

got = []
c = MQTTClient("picow", "127.0.0.1", port=${mqttPort})
c.set_callback(lambda topic, msg: got.append((topic.decode(), msg.decode())))
c.connect()
c.subscribe(b"pico/temp")
c.publish(b"pico/temp", b"21.5")
while not got:
    c.check_msg()
print("mqtt", got[0][0], got[0][1])
c.disconnect()
`,
  }),
  4,
);
const out = r
  .serial()
  .replace(/\r/g, '')
  .split('\n')
  .map((l) => l.trim())
  .filter(Boolean);
const line = (p: string) => out.find((l) => l.startsWith(p)) ?? out.join(' | ');
check('Pico W: WLAN connects with an address', line('ip'), 'ip 192.168.1.60');
check('Pico W: requests.get with JSON', line('get'), 'get 200 hi pico 42');
check('Pico W: requests.post json=', line('post'), 'post 21.5');
check('Pico W: UDP sendto / recvfrom', line('udp'), 'udp pong:ping 127.0.0.1');
check('Pico W: umqtt.simple publish and subscribe', line('mqtt'), 'mqtt pico/temp 21.5');

// The Raspberry Pi's Python: requests (params, raise_for_status) and paho-mqtt with loop_start().
{
  const r = await measure(
    circuit((add) => add('pi', 'rpi-4b'), {
      pi: `import time
import requests
import paho.mqtt.client as mqtt

r = requests.get("http://127.0.0.1:${httpPort}/hello", params={"unit": "C"}, timeout=5)
r.raise_for_status()
print("get", r.ok, r.json()["n"], r.url.endswith("?unit=C"))

got = []
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, "pi-client")
client.on_connect = lambda c, u, flags, rc, props: print("connected", rc)
client.on_message = lambda c, u, msg: got.append((msg.topic, msg.payload.decode()))
client.connect("127.0.0.1", ${mqttPort}, 60)
client.subscribe("pi/readings")
client.loop_start()
client.publish("pi/readings", 23.5)
for _ in range(50):
    if got:
        break
    time.sleep(0.05)
client.loop_stop()
print("paho", got[0][0], got[0][1])
client.disconnect()
`,
    }),
    4,
  );
  const out = r
    .serial()
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const line = (p: string) => out.find((l) => l.startsWith(p)) ?? out.join(' | ');
  check('Pi: requests.get with params', line('get'), 'get True 42 True');
  check('Pi: paho-mqtt connects (v2 callbacks)', line('connected'), 'connected 0');
  check('Pi: paho-mqtt loop_start delivers a message during time.sleep', line('paho'), 'paho pi/readings 23.5');
}

await helper.terminate();
finish('picow');
