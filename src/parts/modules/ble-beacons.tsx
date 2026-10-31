// Bluetooth LE beacons: the SmartElex IN100 NanoBeacon board. It advertises iBeacon, Eddystone (UID / URL) or a
// custom sensor frame; scanning boards (ESP32 BLEDevice) hear it with an RSSI that follows the distance.
import type { ComponentDef } from '../types';
import { type BleAdvertiser, PinDevice } from '../../sim/device';
import { Resistor, VoltageSource, at } from '../../sim/solver';
import { FONT } from './sensors';

const option = (value: string, label = value) => ({ value, label });
const hexBytes = (s: string) => (s.replace(/[^0-9a-fA-F]/g, '').match(/../g) ?? []).map((h) => parseInt(h, 16));
const le16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];

const URL_SCHEMES = ['http://www.', 'https://www.', 'http://', 'https://'];
const URL_SUFFIXES = ['.com/', '.org/', '.edu/', '.net/', '.info/', '.biz/', '.gov/', '.com', '.org', '.edu', '.net', '.info', '.biz', '.gov'];
function eddystoneUrl(url: string) {
  const scheme = URL_SCHEMES.findIndex((s) => url.startsWith(s));
  let rest = scheme >= 0 ? url.slice(URL_SCHEMES[scheme].length) : url;
  const out: number[] = [];
  while (rest.length) {
    const k = URL_SUFFIXES.findIndex((s) => rest.startsWith(s));
    if (k >= 0) {
      out.push(k);
      rest = rest.slice(URL_SUFFIXES[k].length);
    } else {
      out.push(rest.charCodeAt(0));
      rest = rest.slice(1);
    }
  }
  return [Math.max(0, scheme), ...out];
}

/** The advertising payload (AD structures) for each beacon mode. */
function beaconPayload(p: Record<string, any>, adcMv: number) {
  const ad = (type: number, data: number[]) => [data.length + 1, type, ...data];
  const flags = ad(0x01, [0x06]);
  const tx = Number(p.measuredPower);
  switch (p.mode) {
    case 'ibeacon': {
      const uuid = hexBytes(String(p.uuid)).slice(0, 16);
      while (uuid.length < 16) uuid.push(0);
      const major = Number(p.major) & 0xffff;
      const minor = Number(p.minor) & 0xffff;
      return [...flags, ...ad(0xff, [0x4c, 0x00, 0x02, 0x15, ...uuid, major >> 8, major & 0xff, minor >> 8, minor & 0xff, tx & 0xff])];
    }
    case 'eddystone-uid': {
      const ns = hexBytes(String(p.uuid)).slice(0, 10);
      while (ns.length < 10) ns.push(0);
      const inst = [0, 0, 0, 0, Number(p.major) & 0xff, Number(p.minor) & 0xff];
      return [...flags, ...ad(0x03, [0xaa, 0xfe]), ...ad(0x16, [0xaa, 0xfe, 0x00, (tx + 41) & 0xff, ...ns, ...inst, 0, 0])];
    }
    case 'eddystone-url':
      return [...flags, ...ad(0x03, [0xaa, 0xfe]), ...ad(0x16, [0xaa, 0xfe, 0x10, (tx + 41) & 0xff, ...eddystoneUrl(String(p.url))])];
    default: {
      // Custom sensor frame: name, then manufacturer data [type 0x01, temperature 0.01 °C, battery mV, ADC mV].
      const name = [...String(p.name).slice(0, 10)].map((c) => c.charCodeAt(0));
      const t = Math.round(Number(p.temperature) * 100) & 0xffff;
      return [...flags, ...ad(0x09, name), ...ad(0xff, [0xff, 0xff, 0x01, ...le16(t), ...le16(Math.round(Number(p.battery) * 1000)), ...le16(Math.round(adcMv))])];
    }
  }
}

class Beacon extends PinDevice implements BleAdvertiser {
  private adcMv = 0;
  constructor(
    n: Record<string, number>,
    readonly addr: number[],
    readonly props: Record<string, any>,
    readonly rssi: number,
  ) {
    super(n, n.VCC, n.GND, { vmin: 1.8 });
    this.ble = this;
  }
  update(v: Float64Array) {
    this.adcMv = Math.max(0, (at(v, this.nodes.ADC) - at(v, this.nodes.GND)) * 1000);
    return super.update(v);
  }
  bleAdvert() {
    return this.powered && this.props.on ? { addr: this.addr, rssi: this.rssi, payload: beaconPayload(this.props, this.adcMv) } : null;
  }
}

/** A stable random-static address from the part id. */
function addressOf(id: string) {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const b = [0xc0 | (h & 0x3f), (h >> 8) & 0xff, (h >> 16) & 0xff, (h >> 24) & 0xff, 0x10, 0x0a];
  return b;
}

const in100: ComponentDef = {
  type: 'in100-nanobeacon',
  name: 'SmartElex IN100 NanoBeacon board',
  category: 'Communication',
  description:
    'Coin-cell Bluetooth LE beacon (InPlay IN100): no code to write, just choose what it advertises — iBeacon (UUID, major, minor), Eddystone-UID or Eddystone-URL, or a custom sensor frame (name, then manufacturer data FF FF 01, temperature in 0.01 °C, battery mV and the ADC pin’s mV, little-endian). An ESP32 scanning with BLEDevice / BLEScan hears it; the RSSI follows the distance (measured power at 1 m − 20·log10 d).',
  width: 60,
  height: 60,
  pins: [
    { id: 'ADC', label: 'ADC (GPIO)', x: 20, y: 60 },
    { id: 'GND', label: 'GND', x: 40, y: 60, ground: true },
  ],
  props: {
    on: { type: 'boolean', label: 'Advertising', default: true },
    mode: { type: 'select', label: 'Advertises', default: 'ibeacon', options: [option('ibeacon', 'iBeacon'), option('eddystone-uid', 'Eddystone-UID'), option('eddystone-url', 'Eddystone-URL'), option('sensor', 'Custom sensor frame')] },
    uuid: { type: 'text', label: 'UUID / namespace', default: 'E2C56DB5-DFFB-48D2-B060-D0F5A71096E0' },
    major: { type: 'number', label: 'Major (instance hi)', default: 1 },
    minor: { type: 'number', label: 'Minor (instance lo)', default: 7 },
    url: { type: 'text', label: 'Eddystone URL', default: 'https://example.com' },
    name: { type: 'text', label: 'Name (sensor frame)', default: 'IN100' },
    temperature: { type: 'range', label: 'Temperature (sensor frame)', default: 24.5, min: -20, max: 60, step: 0.1, unit: '°C' },
    battery: { type: 'range', label: 'Coin cell', default: 3.0, min: 2.0, max: 3.3, step: 0.01, unit: 'V' },
    measuredPower: { type: 'range', label: 'Measured power at 1 m', default: -59, min: -100, max: -30, step: 1, unit: 'dBm' },
    distance: { type: 'range', label: 'Distance to the scanner', default: 2, min: 0.1, max: 100, step: 0.1, unit: 'm' },
  },
  electrical(ctx, part) {
    const p = part.props;
    const n = { ADC: ctx.node('ADC'), GND: ctx.node('GND'), VCC: ctx.internal() };
    // Its own CR2032.
    ctx.add(new VoltageSource(n.VCC, n.GND, Number(p.battery), 20));
    ctx.add(new Resistor(n.ADC, n.GND, 1e6));
    const rssi = Math.round(Number(p.measuredPower) - 20 * Math.log10(Math.max(0.1, Number(p.distance))));
    ctx.add(new Beacon(n, addressOf(part.id), p, rssi));
  },
  Render: ({ part }) => (
    <g>
      <circle cx={30} cy={26} r={25} fill="#1565c0" stroke="#0d3c78" />
      <circle cx={30} cy={26} r={15} fill="#cfd8dc" stroke="#90a4ae" />
      <text x={30} y={29} fontSize={6} fill="#263238" textAnchor="middle" fontFamily={FONT}>
        IN100
      </text>
      {part.props.on && <path d="M48 8 q6 6 0 12 M52 4 q10 10 0 20" stroke="#90caf9" strokeWidth={1.4} fill="none" />}
    </g>
  ),
};

export const BLE_BEACONS: ComponentDef[] = [in100];
