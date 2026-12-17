// Batch 18: RFID tags / cards as parts, the 125 kHz USB (keyboard-emulating) reader and the RAMPS 1.4
// 3D-printer shield.
import type { ComponentDef, PinDef } from '../types';
import { type DeviceHost, PinDevice } from '../../sim/device';
import { Resistor, type Stamper } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { FONT, nodesOf } from './sensors';
import { A4988 } from './actuators';
import { TagDevice, type TagKind, tagOver } from './rfid-tags';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

// ── RFID tag / card ────────────────────────────────────────────────────────
const KIND_LABEL: Record<TagKind, string> = { mifare: 'MIFARE Classic 1K (S50)', ntag: 'NTAG215 sticker / NFC', em4100: 'EM4100 125 kHz' };
const parseUid = (s: string) => (String(s).replace(/[^0-9a-f]/gi, '').match(/../g) ?? []).map((h) => parseInt(h, 16));
const rfidTag: ComponentDef = {
  type: 'rfid-tag',
  name: 'RFID tag / card (125 kHz EM4100, 13.56 MHz MIFARE S50 / NFC)',
  category: 'Communication',
  description: 'A passive card, key fob or sticker. Type the id of the reader it is held over (an RC522, PN532 or the 125 kHz USB reader); clear it to take the tag away. MIFARE and NTAG tags are read by 13.56 MHz readers, EM4100 tags by 125 kHz readers.',
  width: 80,
  height: 50,
  pins: [],
  props: {
    kind: { type: 'select', label: 'Tag type', default: 'mifare', options: (Object.keys(KIND_LABEL) as TagKind[]).map((k) => option(k, KIND_LABEL[k])) },
    uid: { type: 'text', label: 'UID (hex)', default: 'A1 B2 C3 D4' },
    over: { type: 'text', label: 'Held over reader (part id)', default: '', placeholder: 'e.g. rfid' },
  },
  electrical(ctx, part) {
    const over = String(part.props.over ?? '').trim();
    if (over) ctx.add(new TagDevice({ kind: part.props.kind as TagKind, uid: parseUid(String(part.props.uid)), over }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={80} height={50} rx={5} fill={part.props.kind === 'em4100' ? '#455a64' : '#eceff1'} stroke="#90a4ae" />
      <path d="M58 14 a10 10 0 0 1 0 22 M63 10 a15 15 0 0 1 0 30" fill="none" stroke={part.props.kind === 'em4100' ? '#cfd8dc' : '#607d8b'} strokeWidth={1.5} />
      <text x={8} y={20} fontSize={5} fontFamily={FONT} fill={part.props.kind === 'em4100' ? '#fff' : '#263238'}>
        {KIND_LABEL[part.props.kind as TagKind].split(' (')[0]}
      </text>
      <text x={8} y={32} fontSize={5} fontFamily="monospace" fill={part.props.kind === 'em4100' ? '#fff' : '#263238'}>
        {String(part.props.uid)}
      </text>
      <text x={8} y={44} fontSize={4} fontFamily={FONT} fill="#e65100">
        {part.props.over ? `on ${part.props.over}` : 'not on a reader'}
      </text>
    </g>
  ),
};

// ── 125 kHz USB RFID reader (keyboard emulation) ───────────────────────────
class UsbRfid extends PinDevice {
  typed = '';
  version = 0;
  private last = '';
  constructor(readonly id: string) {
    super({}, -1, -1);
  }
  attach(host: DeviceHost) {
    super.attach(host);
    const poll = () => {
      const t = tagOver(this.id, ['em4100']);
      const key = t ? t.uid.join(',') : '';
      if (t && key !== this.last) {
        // Readers "type" the card number as 10 decimal digits (the low 32 bits) and Enter.
        const n = t.uid.slice(-4).reduce((v, b) => v * 256 + b, 0);
        this.typed = (this.typed + `${String(n).padStart(10, '0')}\n`).slice(-200);
        this.version++;
      }
      this.last = key;
      this.after(0.25, poll);
    };
    this.after(0.25, poll);
  }
}
function TypedText({ id }: { id: string }) {
  const v = useViews((s) => s.views.get(id)) as { typed?: string } | undefined;
  const lines = (v?.typed ?? '').trim().split('\n').slice(-3);
  return (
    <g>
      <rect x={6} y={30} width={88} height={30} rx={2} fill="#0b1a10" />
      {lines.map((l, i) => (
        <text key={i} x={10} y={40 + i * 8} fontSize={6} fill="#8fe3a0" fontFamily="monospace">
          {l}
        </text>
      ))}
    </g>
  );
}
const usbRfid: ComponentDef = {
  type: 'usb-rfid-125k',
  name: '125 kHz USB RFID reader (EM4100, keyboard emulation)',
  category: 'Communication',
  description: 'Desk reader that appears to the PC as a keyboard: hold an EM4100 tag over it (set the tag\'s "held over" to this reader\'s id) and it types the card number as 10 digits plus Enter — shown here on its PC-side text box.',
  width: 100,
  height: 66,
  pins: [],
  electrical(ctx, part) {
    const dev = new UsbRfid(part.id);
    ctx.add(dev);
    ctx.view(() => ({ version: dev.version, typed: dev.typed }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={100} height={66} rx={6} fill="#263238" />
      <circle cx={50} cy={15} r={9} fill="none" stroke="#90a4ae" strokeWidth={1.5} />
      <TypedText id={part.id} />
    </g>
  ),
};

// ── RAMPS 1.4 ──────────────────────────────────────────────────────────────
/** The Mega pins RAMPS uses (Marlin's pins_RAMPS.h) for each stepper socket. */
const AXES = [
  { axis: 'X', step: 'A0', dir: 'A1', en: '38' },
  { axis: 'Y', step: 'A6', dir: 'A7', en: 'A2' },
  { axis: 'Z', step: '46', dir: '48', en: 'A8' },
  { axis: 'E0', step: '26', dir: '28', en: '24' },
  { axis: 'E1', step: '36', dir: '34', en: '30' },
];
const OUTPUTS = [
  { name: 'HE0', pin: '10', label: 'Hotend (D10)' },
  { name: 'FAN', pin: '9', label: 'Fan / HE1 (D9)' },
  { name: 'BED', pin: '8', label: 'Heated bed (D8)' },
];
const THERMS = [
  { name: 'T0', pin: 'A13' },
  { name: 'T1', pin: 'A14' },
  { name: 'T2', pin: 'A15' },
];
const ENDSTOPS: [string, string][] = [['X-MIN', '3'], ['X-MAX', '2'], ['Y-MIN', '14'], ['Y-MAX', '15'], ['Z-MIN', '18'], ['Z-MAX', '19']];
const SERVOS: [string, string][] = [['SERVO1', '11'], ['SERVO2', '6'], ['SERVO3', '5'], ['SERVO4', '4']];
class HeaterSwitches extends PinDevice {
  constructor(n: N) {
    super(n, n['5V'], n.GND, { inputs: OUTPUTS.map((o) => o.pin), vmin: 3 });
  }
  protected stateKey() {
    return OUTPUTS.map((o) => (this.level(o.pin) ? '1' : '0')).join('');
  }
  protected onEdge() {
    this.markChanged();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    // Low-side MOSFETs: each output's − terminal is pulled to ground while its Mega pin is HIGH.
    for (const o of OUTPUTS) s.conductance(this.nodes[`${o.name}-`], this.nodes['12V-'], this.powered && this.level(o.pin) ? 1 / 0.02 : 1e-9);
  }
}
const megaPins = [...new Set([...AXES.flatMap((a) => [a.step, a.dir, a.en]), ...OUTPUTS.map((o) => o.pin), ...THERMS.map((t) => t.pin), ...ENDSTOPS.map(([, pin]) => pin), ...SERVOS.map(([, pin]) => pin)])];
const rampsPins: PinDef[] = [
  ...megaPins.map((id, i) => ({ id, label: `Mega ${id}`, x: 10 + i * 10, y: 8 })),
  { id: '5V', label: 'Mega 5V', x: 10 + megaPins.length * 10, y: 8 },
  { id: 'GND', label: 'Mega GND', x: 20 + megaPins.length * 10, y: 8, ground: true },
  { id: '12V+', label: '12 V in +', x: 10, y: 110 },
  { id: '12V-', label: '12 V in −', x: 20, y: 110, ground: true },
  ...OUTPUTS.flatMap((o, i) => [
    { id: `${o.name}+`, label: `${o.label} +`, x: 40 + i * 24, y: 110 },
    { id: `${o.name}-`, label: `${o.label} −`, x: 50 + i * 24, y: 110 },
  ]),
  ...THERMS.map((t, i) => ({ id: t.name, label: `Thermistor ${t.name} (${t.pin})`, x: 120 + i * 10, y: 110 })),
  ...ENDSTOPS.map(([name, pin], i) => ({ id: name, label: `${name} endstop (D${pin})`, x: 160 + i * 10, y: 110 })),
  ...SERVOS.map(([name, pin], i) => ({ id: name, label: `${name} (D${pin})`, x: 230 + i * 10, y: 110 })),
];
const rampsWidth = Math.max(280, 40 + megaPins.length * 10);
const rampsAt = (id: string) => rampsPins.find((p) => p.id === id)!;
/** Header blocks drawn under the pins: a caption over each block and a short label per pin. */
const RAMPS_HEADERS: { caption: string; ids: string[]; short: string[] }[] = [
  { caption: 'MEGA', ids: [...megaPins, '5V', 'GND'], short: [...megaPins, '5V', 'GND'] },
  { caption: '12V IN', ids: ['12V+', '12V-'], short: ['+', '−'] },
  ...OUTPUTS.map((o) => ({ caption: o.name, ids: [`${o.name}+`, `${o.name}-`], short: ['+', '−'] })),
  { caption: 'THERM', ids: THERMS.map((t) => t.name), short: THERMS.map((t) => t.name) },
  { caption: 'ENDSTOPS', ids: ENDSTOPS.map(([n]) => n), short: ['X−', 'X+', 'Y−', 'Y+', 'Z−', 'Z+'] },
  { caption: 'SERVOS', ids: SERVOS.map(([n]) => n), short: ['1', '2', '3', '4'] },
];
function RampsHeader({ caption, ids, short }: (typeof RAMPS_HEADERS)[number]) {
  const pts = ids.map(rampsAt);
  const x0 = pts[0].x - 4.5;
  const x1 = pts[pts.length - 1].x + 4.5;
  const y = pts[0].y;
  const top = y < 60;
  return (
    <g>
      <rect x={x0} y={y - 4.5} width={x1 - x0} height={9} rx={1} fill="#212121" />
      {pts.map((p, i) => (
        <g key={p.id}>
          <rect x={p.x - 1.5} y={p.y - 1.5} width={3} height={3} fill="#d4af37" />
          <text x={p.x} y={top ? y + 9 : y - 6} fontSize={2.8} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {short[i]}
          </text>
        </g>
      ))}
      {!top && (
        <text x={(x0 + x1) / 2} y={y - 11} fontSize={3.6} fill="#ffecb3" textAnchor="middle" fontFamily={FONT} fontWeight={700}>
          {caption}
        </text>
      )}
    </g>
  );
}
const ramps: ComponentDef = {
  type: 'ramps-14',
  name: 'RAMPS 1.4 3D-printer shield (Mega)',
  category: 'Modules',
  description:
    'The classic Marlin board: five A4988 stepper sockets (X, Y, Z, E0, E1 — STEP/DIR/EN on the Mega pins Marlin uses, 1/16 microstepping jumpers fitted; the axis readouts count microsteps), MOSFET outputs for the hotend (D10), fan (D9) and heated bed (D8) switched to 12 V ground, thermistor inputs T0–T2 on A13–A15 with 4.7 kΩ pull-ups, and endstop / servo headers. Wire the top row to the Mega pin of the same name.',
  width: rampsWidth,
  height: 120,
  pinLabels: false,
  pins: rampsPins,
  internal: [...ENDSTOPS.map(([name, pin]) => [name, pin]), ...SERVOS.map(([name, pin]) => [name, pin]), ['12V+', 'HE0+', 'FAN+', 'BED+']],
  electrical(ctx) {
    const n = nodesOf(ctx, rampsPins.map((p) => p.id));
    ctx.add(new Resistor(n['12V-'], n.GND, 0.01));
    for (const t of THERMS) {
      ctx.add(new Resistor(n['5V'], n[t.pin], 4700));
      ctx.add(new Resistor(n[t.name], n[t.pin], 0.01));
    }
    ctx.add(new HeaterSwitches(n));
    for (const a of AXES) {
      const st = ctx.state(`axis${a.axis}`, () => ({ micro: 0 }));
      ctx.add(new A4988({ STEP: n[a.step], DIR: n[a.dir], EN: n[a.en] }, n['5V'], n.GND, n['12V+'], st, 16));
      ctx.probe(a.axis.toLowerCase(), () => st.micro);
    }
  },
  Render: ({ state }) => (
    <g>
      <rect x={0} y={0} width={rampsWidth} height={120} rx={4} fill="#c62828" stroke="#7f0000" />
      {RAMPS_HEADERS.map((hd) => (
        <RampsHeader key={hd.caption} {...hd} />
      ))}
      {AXES.map((a, i) => (
        <g key={a.axis}>
          <rect x={20 + i * 46} y={30} width={38} height={44} rx={2} fill="#1b5e20" />
          <rect x={30 + i * 46} y={40} width={18} height={18} fill="#212121" />
          <text x={39 + i * 46} y={70} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            {a.axis}
          </text>
          <text x={39 + i * 46} y={84} fontSize={5} fill="#ffecb3" textAnchor="middle" fontFamily="monospace">
            {Math.round(state[a.axis.toLowerCase()] ?? 0)}
          </text>
        </g>
      ))}
      <text x={rampsWidth - 40} y={96} fontSize={7} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        RAMPS 1.4
      </text>
    </g>
  ),
};

export const BATCH_18: ComponentDef[] = [rfidTag, usbRfid, ramps];
