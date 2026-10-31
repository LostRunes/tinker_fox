// Bluetooth LE: an ESP32 (BLEDevice / BLEScan) hears IN100 beacons — iBeacon fields, a custom sensor frame,
// RSSI from distance — with the 2.x-style scan call and a results callback.
import { check, circuit, finish, measure } from './testkit';

const SKETCH = `#include <BLEDevice.h>
#include <BLEScan.h>
#include <BLEAdvertisedDevice.h>
#include <BLEBeacon.h>
int callbacks = 0;
class CB : public BLEAdvertisedDeviceCallbacks { void onResult(BLEAdvertisedDevice d) { callbacks++; } };
void setup() {
  Serial.begin(115200);
  BLEDevice::init("");
  BLEScan *scan = BLEDevice::getScan();
  scan->setAdvertisedDeviceCallbacks(new CB());
  scan->setActiveScan(true);
  BLEScanResults found = scan->start(2, false);
  Serial.printf("found %d callbacks %d\\n", found.getCount(), callbacks);
  for (int i = 0; i < found.getCount(); i++) {
    BLEAdvertisedDevice d = found.getDevice(i);
    String m = d.getManufacturerData();
    if (m.length() >= 25 && (uint8_t)m[0] == 0x4C && (uint8_t)m[2] == 0x02) {
      BLEBeacon b; b.setData(m);
      Serial.printf("ibeacon %s %d %d %d rssi %d\\n", b.getProximityUUID().toString().c_str(), ENDIAN_CHANGE_U16(b.getMajor()), ENDIAN_CHANGE_U16(b.getMinor()), b.getSignalPower(), d.getRSSI());
    } else if (m.length() >= 9 && (uint8_t)m[0] == 0xFF && (uint8_t)m[2] == 0x01) {
      int t = (int16_t)((uint8_t)m[3] | ((uint8_t)m[4] << 8)); int bat = (uint8_t)m[5] | ((uint8_t)m[6] << 8); int adc = (uint8_t)m[7] | ((uint8_t)m[8] << 8);
      Serial.printf("sensor %s %d.%02d %d %d rssi %d\\n", d.getName().c_str(), t / 100, t % 100, bat, adc, d.getRSSI());
    }
  }
}
void loop() {}`;

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('esp', 'esp32-devkitc');
        add('ib', 'in100-nanobeacon', { mode: 'ibeacon', major: 300, minor: 12, distance: 2 });
        add('sb', 'in100-nanobeacon', { mode: 'sensor', name: 'Plant', temperature: 21.75, battery: 2.95, distance: 5 });
        add('r1', 'resistor', { resistance: 10000 });
        add('r2', 'resistor', { resistance: 10000 });
        add('ps', 'power-supply', { voltage: 3 });
        wire('ps:+', 'r1:1');
        wire('r1:2', 'sb:ADC');
        wire('sb:ADC', 'r2:1');
        wire('r2:2', 'ps:-');
        wire('ps:-', 'sb:GND');
      },
      { esp: SKETCH },
    ),
    3,
  );
  const out = r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
  check('BLE scan finds both beacons (and calls back for each)', out[0] ?? '', 'found 2 callbacks 2');
  check('iBeacon: UUID, major, minor, measured power, RSSI at 2 m', out.find((l) => l.startsWith('ibeacon')) ?? out.join('|'), 'ibeacon e2c56db5-dffb-48d2-b060-d0f5a71096e0 300 12 -59 rssi -65');
  // 1.5 V from the 10k/10k divider, a little lower under the ADC pin's 1 MΩ input.
  check('Sensor frame: name, temperature, battery mV, ADC mV, RSSI at 5 m', out.find((l) => l.startsWith('sensor')) ?? out.join('|'), 'sensor Plant 21.75 2950 1493 rssi -73');
}

{
  const r = await measure(
    circuit(
      (add) => {
        add('esp', 'esp32-devkitc');
        add('ib', 'in100-nanobeacon', { mode: 'eddystone-url', url: 'https://tinkerfox.org/' });
      },
      {
        esp: `#include <BLEDevice.h>
void setup() { Serial.begin(115200); BLEDevice::init("");
  BLEScanResults *r = BLEDevice::getScan()->start(1);
  BLEAdvertisedDevice d = r->getDevice(0);
  String s = d.getServiceData();
  Serial.printf("%s %d", d.getServiceDataUUID().toString().c_str(), d.haveServiceUUID());
  for (int i = 0; i < (int)s.length(); i++) Serial.printf(" %02x", (uint8_t)s[i]);
  Serial.println(); }
void loop() {}`,
      },
    ),
    1.5,
  );
  // Frame 0x10, TX power at 0 m (−59 + 41 = −18), scheme 0x03 (https://), "tinkerfox", 0x01 (.org/).
  check('Eddystone-URL service data (0xFEAA) encodes the URL', r.serial().trim(), '0000feaa-0000-1000-8000-00805f9b34fb 1 10 ee 03 74 69 6e 6b 65 72 66 6f 78 01');
}

finish('ble');
