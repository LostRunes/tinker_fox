// Here3+ DroneCAN GNSS on an MCP2515, a 5.8 GHz VTX driven over SmartAudio, and an FPV receiver's lock/RSSI.
import { check, circuit, finish, measure } from './testkit';

// Here3+ → MCP2515 (1 Mbit/s) → Uno: count DroneCAN messages and reassemble one Fix2 transfer, checking its CRC.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('can', 'mcp2515-can');
        add('gps', 'here3plus', { node: 42 });
        wire('can:VCC', 'uno:5V');
        wire('can:GND', 'uno:GND.1');
        for (const [p, q] of [['CS', '10'], ['SO', '12'], ['SI', '11'], ['SCK', '13'], ['INT', '2']]) wire(`can:${p}`, `uno:${q}`);
        wire('gps:5V', 'uno:5V');
        wire('gps:GND', 'uno:GND.2');
        wire('gps:CANH', 'can:CANH');
        wire('gps:CANL', 'can:CANL');
      },
      {
        uno: `#include <CAN.h>
const uint8_t FIX2_SIG[8] = {0x5f, 0x43, 0x37, 0x0f, 0x00, 0xe7, 0x41, 0xca};
uint16_t crc16(const uint8_t *b, int n, uint16_t c) { for (int i = 0; i < n; i++) { c ^= (uint16_t)b[i] << 8; for (int k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1; } return c; }
uint8_t fix[64]; int fixLen = -1; int nodeStatus = 0, mag = 0, fixes = 0, node = -1; bool crcOk = false;
void setup() {
  Serial.begin(115200);
  CAN.setClockFrequency(8E6);
  if (!CAN.begin(1000E3)) Serial.println("begin failed");
  unsigned long t = millis();
  while (millis() - t < 1200) {
    if (!CAN.parsePacket()) continue;
    long id = CAN.packetId(); uint8_t d[8]; int n = 0; while (CAN.available()) d[n++] = CAN.read();
    int dtid = (id >> 8) & 0xFFFF; node = id & 0x7F; uint8_t tail = d[n - 1];
    if (dtid == 341) nodeStatus++;
    if (dtid == 1002) mag++;
    if (dtid == 1063) {
      if (tail & 0x80) fixLen = 0;
      if (fixLen >= 0) { for (int i = 0; i < n - 1; i++) fix[fixLen++] = d[i]; }
      if ((tail & 0x40) && fixLen > 2) {
        fixes++;
        uint16_t c = crc16(FIX2_SIG, 8, 0xFFFF); c = crc16(fix + 2, fixLen - 2, c);
        crcOk = c == (fix[0] | (fix[1] << 8));
        fixLen = -1;
      }
    }
  }
  Serial.print("node "); Serial.print(node); Serial.print(" status "); Serial.print(nodeStatus > 0);
  Serial.print(" mag "); Serial.print(mag >= 8); Serial.print(" fix "); Serial.print(fixes >= 4); Serial.print(" crc "); Serial.println(crcOk);
}
void loop() {}`,
      },
    ),
    1.5,
  );
  check('Here3+: DroneCAN node id, NodeStatus, compass at 10 Hz, Fix2 at 5 Hz with a valid transfer CRC', r.serial().trim().split('\n').pop()?.trim() ?? '', 'node 42 status 1 mag 1 fix 1 crc 1');
}

// SmartAudio from an Uno (one wire: TX through 1 kΩ, RX direct), then a receiver on the new channel.
const SA = `#include <SoftwareSerial.h>
SoftwareSerial sa(2, 3);
uint8_t crc8(const uint8_t *b, int n) { uint8_t c = 0; for (int i = 0; i < n; i++) { c ^= b[i]; for (int k = 0; k < 8; k++) c = c & 0x80 ? (c << 1) ^ 0xD5 : c << 1; } return c; }
void cmd(uint8_t c, const uint8_t *p, int n) {
  uint8_t f[12] = {0xAA, 0x55, (uint8_t)((c << 1) | 1), (uint8_t)n}; for (int i = 0; i < n; i++) f[4 + i] = p[i];
  f[4 + n] = crc8(f, 4 + n); sa.write((uint8_t)0); sa.write(f, 5 + n);
}
int reply(uint8_t *r) { unsigned long t = millis(); int n = 0; while (millis() - t < 300) if (sa.available()) r[n++] = sa.read(); return n; }
void setup() {
  Serial.begin(115200); sa.begin(4800); delay(50);
  uint8_t r[24];
  cmd(1, 0, 0); int n = reply(r);
  Serial.print("get "); Serial.print(r[2], HEX); Serial.print(' '); Serial.print(r[4]); Serial.print(' '); Serial.println((r[7] << 8) | r[8]);
  uint8_t ch = 33; cmd(3, &ch, 1); reply(r);
  uint8_t pw = PWR; cmd(2, &pw, 1); reply(r);
  cmd(1, 0, 0); n = reply(r);
  Serial.print("now "); Serial.print(r[4]); Serial.print(' '); Serial.print(r[5]); Serial.print(' '); Serial.println((r[7] << 8) | r[8]);
}
void loop() {}`;

for (const [label, power, distance, wantLocked] of [
  ['200 mW at 50 m', 1, 50, 1],
  ['25 mW at 3 km', 0, 3000, 0],
] as const) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('bat', 'power-supply', { voltage: 12 });
        add('vtx', 'vtx-58', { band: 'R', channel: 1, power: '25' });
        add('rx', 'fpv-receiver-58', { band: 'R', channel: 2, distance });
        add('r', 'resistor', { resistance: 1000 });
        add('m', 'multimeter');
        wire('bat:+', 'vtx:VIN');
        wire('bat:-', 'vtx:GND');
        wire('bat:-', 'uno:GND.1');
        wire('uno:3', 'r:1');
        wire('r:2', 'vtx:SA');
        wire('uno:2', 'vtx:SA');
        wire('rx:5V', 'uno:5V');
        wire('rx:GND', 'uno:GND.2');
        wire('m:V', 'rx:RSSI');
        wire('m:COM', 'rx:GND');
      },
      { uno: SA.replace('PWR', String(power)) },
    ),
    2,
    0.2,
  );
  const lines = r.serial().trim().split('\n').map((l) => l.trim());
  if (power === 1) {
    check('VTX SmartAudio: GET_SETTINGS v2.1 reply, Raceband 1 (5658 MHz)', lines[0] ?? '', 'get 11 32 5658');
    check('VTX SmartAudio: SET_CHANNEL R2 and SET_POWER 200 mW', lines[1] ?? '', 'now 33 1 5695');
  }
  check(`FPV receiver on R2, VTX ${label}: picture`, r('rx', 'locked'), wantLocked);
  if (wantLocked) check('FPV receiver RSSI pin (V) for ≈ −58 dBm', r('m', 'v'), 0.5 + ((-58 + 90) / 60) * 2.5, 0.15);
}

// A receiver on the wrong channel, and pit mode, see nothing.
{
  const r = await measure(
    circuit((add, wire) => {
      add('bat', 'power-supply', { voltage: 12 });
      add('vtx', 'vtx-58', { band: 'F', channel: 4 });
      add('rx', 'fpv-receiver-58', { band: 'F', channel: 5 });
      add('ps5', 'power-supply', { voltage: 5 });
      wire('bat:+', 'vtx:VIN');
      wire('bat:-', 'vtx:GND');
      wire('ps5:+', 'rx:5V');
      wire('ps5:-', 'rx:GND');
    }),
    0.3,
    0.1,
  );
  check('FPV receiver on the wrong channel: no picture', r('rx', 'locked'), 0);
}

finish('drone 2');
