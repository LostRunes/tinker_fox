// Communication variants on the existing models: GSM/LTE modems (SIM800L AT subset), GPS
// receivers (NEO-6M NMEA), drone GPS + compass modules (NMEA plus an HMC5883L-class compass)
// and transparent serial radios (XBee, Zigbee) on the HC-12 link model.
import type { ComponentDef } from '../types';
import { hc05, neo6m, sim800l } from './uart';
import { HMC5883L } from './sensors-i2c';
import { HC12 } from './sensors-wave6';
import { Board, FONT, headerPins, nodesOf } from './sensors';
import { Resistor } from '../../sim/solver';
import { LEG } from '../common';

/** Where the base drawing prints its own model name: painted over so the variant shows its own. */
interface NamePlate {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  ink: string;
  size: number;
}
const PLATES: Record<string, NamePlate> = {
  // SIM800L: the grey shield can carries the name.
  [sim800l.type]: { x: 10, y: 4, w: 34, h: 20, fill: '#9e9e9e', ink: '#333', size: 4 },
  // HC-05: the dark module carries the name.
  [hc05.type]: { x: 10, y: 4, w: 50, h: 36, fill: '#2b2b2b', ink: '#ccc', size: 5 },
};

/** Same behaviour as `base`, relabelled for a sibling module. */
function variant(base: ComponentDef, type: string, name: string, description: string, label: string): ComponentDef {
  const Inner = base.Render;
  const plate = PLATES[base.type];
  return {
    ...base,
    type,
    name,
    description: `${description} ${base.description}`,
    Render: (props) => (
      <g>
        <Inner {...props} />
        {plate ? (
          <>
            <rect x={plate.x} y={plate.y} width={plate.w} height={plate.h} rx={1} fill={plate.fill} />
            <text x={plate.x + plate.w / 2} y={plate.y + plate.h / 2 + plate.size * 0.35} fontSize={Math.min(plate.size, (plate.w - 4) / (label.length * 0.62))} fill={plate.ink} textAnchor="middle" fontFamily={FONT} fontWeight={700}>
              {label}
            </text>
          </>
        ) : (
          <>
            <rect x={8} y={2} width={Math.min(base.width - 16, 60)} height={9} rx={1} fill="#000000aa" />
            <text x={10} y={9} fontSize={5} fill="#fff" fontFamily={FONT} fontWeight={800}>
              {label}
            </text>
          </>
        )}
      </g>
    ),
  };
}

const MODEMS = [
  variant(sim800l, 'sim800c', 'SIM800A / SIM800C GSM board', 'Quad-band GSM board (also the SIM800C USB stick).', 'SIM800C'),
  variant(sim800l, 'sim900', 'SIM900 / SIM900A GSM module or shield', 'Classic GSM module and Arduino shield.', 'SIM900'),
  variant(sim800l, 'sim300', 'SIM300 GSM modem', 'Legacy GSM modem (TTL side).', 'SIM300'),
  variant(sim800l, 'sim808', 'SIM808 / SIM868 GSM + GPS', 'GSM with a GNSS receiver (its GNSS AT commands are not modelled).', 'SIM808'),
  variant(sim800l, 'a7670c', 'SIM A7670C 4G LTE Cat-1 module', '4G drop-in for SIM800 boards (common AT subset).', 'A7670C'),
  variant(sim800l, 'sim7600', 'SIM7600EI 4G LTE + GPS', 'LTE Cat-4 modem (common AT subset).', 'SIM7600'),
  variant(sim800l, 'a9g', 'Ai-Thinker A9 / A9G GSM + GPRS + GPS', 'Low-cost GSM/GPS board (common AT subset).', 'A9G'),
];

const GPS_VARIANTS = [
  variant(neo6m, 'neo-7m', 'GPS module (u-blox NEO-7M)', 'GPS/GLONASS receiver, NEO-6M compatible.', 'NEO-7M'),
  variant(neo6m, 'sim28', 'SIM28 GPS receiver', 'Standalone GPS with TTL output.', 'SIM28'),
];

/** A drone GPS puck: the GPS NMEA output plus a compass on the same connector. */
function gpsCompass(type: string, name: string, description: string, label: string): ComponentDef {
  const pins = ['VCC', 'RX', 'TX', 'GND', 'SDA', 'SCL'];
  return {
    type,
    name,
    category: 'Communication',
    description: `${description} NMEA at 9600 baud (TinyGPSPlus) and an HMC5883L-compatible compass at I²C 0x1E (Adafruit_HMC5883_Unified).`,
    width: 80,
    height: 80,
    pins: headerPins(pins, 15, 80),
    props: {
      ...neo6m.props,
      mx: { type: 'range', label: 'Field X', default: 20, min: -200, max: 200, step: 0.5, unit: 'µT' },
      my: { type: 'range', label: 'Field Y', default: 0, min: -200, max: 200, step: 0.5, unit: 'µT' },
      mz: { type: 'range', label: 'Field Z', default: -40, min: -200, max: 200, step: 0.5, unit: 'µT' },
    },
    electrical(ctx, part) {
      neo6m.electrical?.(ctx, part);
      const n = nodesOf(ctx, pins);
      ctx.add(new HMC5883L(n, n.VCC, n.GND, [part.props.mx, part.props.my, part.props.mz]));
    },
    Render: () => (
      <g>
        <circle cx={40} cy={30} r={28} fill="#212121" />
        <circle cx={40} cy={30} r={18} fill="#c9a74a" opacity={0.8} />
        <text x={40} y={32} fontSize={6} fill="#111" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {label}
        </text>
        {pins.map((p, i) => (
          <g key={p}>
            <path d={`M${15 + i * 10} 66 V80`} stroke={LEG} strokeWidth={1.4} />
            <text x={15 + i * 10} y={64} fontSize={3.2} fill="#333" textAnchor="middle">
              {p}
            </text>
          </g>
        ))}
      </g>
    ),
  };
}

const GPS_COMPASS = [
  gpsCompass('gps-m8n', 'u-blox M8N GPS + compass', 'Drone GNSS puck (Radiolink TS100/SE100 class).', 'M8N'),
  gpsCompass('gps-m9n', 'u-blox M9N GPS + compass', 'Drone GNSS puck (Holybro M9N class).', 'M9N'),
  gpsCompass('gps-m10', 'u-blox M10 GPS + compass', 'Small FPV GNSS module (GEP-M10, HGLRC M100-5883 class).', 'M10'),
];

function serialRadio(type: string, name: string, description: string, color: string): ComponentDef {
  const pins = ['VCC', 'GND', 'DIN', 'DOUT'];
  return {
    type,
    name,
    category: 'Communication',
    description: `${description} Transparent serial link at 9600 baud: bytes into DIN come out of DOUT on every other powered radio set to the same channel/PAN.`,
    width: 70,
    height: 50,
    pins: headerPins(pins, 10, 50),
    props: { channel: { type: 'range', label: 'Channel / PAN', default: 12, min: 1, max: 127, step: 1, unit: '' } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 70));
      ctx.add(new HC12({ ...n, RXD: n.DIN, TXD: n.DOUT, SET: n.VCC }, n.VCC, n.GND, part.props.channel));
    },
    Render: ({ part }) => (
      <g>
        <Board w={70} h={40} color={color} label={name.split(' (')[0]} pins={pins} y={50} />
        <text x={35} y={26} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          CH {part.props.channel}
        </text>
      </g>
    ),
  };
}

const RADIOS = [
  serialRadio('xbee-s1', 'XBee S1 (802.15.4)', 'Digi XBee Series 1 in transparent mode (with a USB explorer or shield).', '#2e7d32'),
  serialRadio('cc2530', 'CC2530 Zigbee UART module', 'Zigbee core module in serial pass-through mode.', '#1565c0'),
];

const BLUETOOTH = [
  variant(hc05, 'hc-06', 'HC-06 Bluetooth module (slave)', 'Slave-only Classic Bluetooth serial bridge (4- and 6-pin versions).', 'HC-06'),
  variant(hc05, 'hm-10', 'HM-10 BLE 4.0 module (CC2541)', 'BLE serial bridge (transparent UART service once a phone connects).', 'HM-10'),
];

export const COMMS_2: ComponentDef[] = [...MODEMS, ...GPS_VARIANTS, ...GPS_COMPASS, ...RADIOS, ...BLUETOOTH];
