// Cameras: DVP sensor modules (OV2640 / OV3660 / OV5640, OV7670) for esp_camera, and the Raspberry Pi CSI
// cameras for picamera2. Each renders a chosen synthetic scene; boards find them by their SCCB pins or by the
// CSI ribbon.
import type { ComponentDef, PinDef } from '../types';
import { PinDevice } from '../../sim/device';
import { Resistor, VoltageSource } from '../../sim/solver';
import { type CameraSettings, type CameraTarget, PixFormat, SCENES, SENSORS, type Scene, encodeFrame, renderScene } from '../../sim/camera';
import { FONT, nodesOf } from './sensors';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

export const SCENE_PROP = {
  type: 'select' as const,
  label: 'What the camera sees',
  default: 'landscape',
  options: SCENES.map((s) => option(s, s[0].toUpperCase() + s.slice(1))),
};

/** A sensor answering on its SCCB pins (DVP modules) or its CSI ribbon (Raspberry Pi cameras). */
export class CameraSensor extends PinDevice implements CameraTarget {
  frames = 0;
  constructor(
    n: N,
    vcc: number,
    gnd: number,
    readonly model: string,
    readonly scene: Scene,
    link: { sda?: string; scl?: string; csi?: string },
    readonly cam: { pwdn?: string; noJpeg?: boolean; tint?: [number, number, number] } = {},
  ) {
    super(n, vcc, gnd, { inputs: cam.pwdn ? [cam.pwdn] : [], vmin: 1.6 });
    this.camera = this;
    this.bus = { camera: link.csi ? { csi: n[link.csi] } : { sda: n[link.sda!], scl: n[link.scl!] } };
  }
  private awake() {
    return this.powered && !(this.cam.pwdn && this.level(this.cam.pwdn));
  }
  cameraId() {
    const s = SENSORS[this.model];
    return this.awake() ? { pid: s.pid, name: s.name } : { pid: -1, name: '' };
  }
  cameraFrame(w: number, h: number, format: PixFormat, quality: number, t: number, settings: CameraSettings) {
    const s = SENSORS[this.model];
    if (!this.awake() || w <= 0 || h <= 0 || w > s.maxW || h > s.maxH) return new Uint8Array(0);
    if (format === PixFormat.JPEG && this.cam.noJpeg) return new Uint8Array(0);
    const rgb = renderScene(this.scene, w, h, t, settings);
    if (this.cam.tint) {
      const [r, g, b] = this.cam.tint;
      for (let i = 0; i < rgb.length; i += 3) {
        rgb[i] = Math.min(255, rgb[i] * r);
        rgb[i + 1] = Math.min(255, rgb[i + 1] * g);
        rgb[i + 2] = Math.min(255, rgb[i + 2] * b);
      }
    }
    this.frames++;
    return encodeFrame(rgb, w, h, format, quality);
  }
}

/** Little lens drawing shared by the parts. */
const Lens = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill="#111" stroke="#555" strokeWidth={1.2} />
    <circle cx={x} cy={y} r={r * 0.55} fill="#1d2a4a" />
    <circle cx={x - r * 0.2} cy={y - r * 0.2} r={r * 0.15} fill="#9fb4e6" opacity={0.7} />
  </g>
);

// ── DVP modules ────────────────────────────────────────────────────────────
const DVP_PINS = ['3V3', 'GND', 'SIOD', 'SIOC', 'VSYNC', 'HREF', 'PCLK', 'XCLK', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'RESET', 'PWDN'];
function dvpModule(o: { type: string; name: string; description: string; models: string[]; noJpeg?: boolean; color: string }): ComponentDef {
  const width = 10 * DVP_PINS.length + 10;
  const pins: PinDef[] = DVP_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 70, ground: id === 'GND' || undefined }));
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 70,
    pins,
    props: {
      ...(o.models.length > 1 ? { model: { type: 'select', label: 'Sensor', default: o.models[0], options: o.models.map((m) => option(m, SENSORS[m].name)) } } : {}),
      scene: SCENE_PROP,
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, DVP_PINS);
      ctx.add(new Resistor(n['3V3'], n.GND, 300));
      const model = String(part.props.model ?? o.models[0]);
      const cam = new CameraSensor(n, n['3V3'], n.GND, model, part.props.scene, { sda: 'SIOD', scl: 'SIOC' }, { pwdn: 'PWDN', noJpeg: o.noJpeg });
      ctx.add(cam);
      ctx.probe('frames', () => cam.frames);
    },
    Render: ({ part }) => (
      <g>
        <rect x={4} y={0} width={width - 8} height={62} rx={3} fill={o.color} />
        <rect x={width / 2 - 18} y={8} width={36} height={36} rx={2} fill="#222" />
        <Lens x={width / 2} y={26} r={14} />
        <text x={width / 2} y={56} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {SENSORS[String(part.props.model ?? o.models[0])].name}
        </text>
        {pins.map((p) => (
          <text key={p.id} x={p.x} y={66} fontSize={2.8} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {p.id}
          </text>
        ))}
      </g>
    ),
  };
}
const ovDvp = dvpModule({
  type: 'ov2640-camera',
  name: 'OV2640 / OV3660 / OV5640 DVP camera module',
  description:
    'The ESP32-CAM style 24-pin sensor on a breakout: wire SIOD/SIOC (SCCB) and the DVP pins to the board and name them in camera_config_t — esp_camera finds the sensor by its SCCB pins and esp_camera_fb_get() returns real frames (JPEG, RGB565, YUV422, grayscale) of the scene you choose. PWDN high powers it down. Pick OV2640 (2 MP), OV3660 (3 MP) or OV5640 (5 MP).',
  models: ['ov2640', 'ov3660', 'ov5640'],
  color: '#263238',
});
const ov7670 = dvpModule({
  type: 'ov7670-camera',
  name: 'OV7670 camera module (VGA, no FIFO)',
  description:
    'Classic 0.3 MP sensor with SCCB control (address 0x21) and an 8-bit parallel bus. With esp_camera on an ESP32 it delivers RGB565, YUV422 or grayscale frames up to 640×480 of the chosen scene — it has no JPEG encoder. (Too fast for an Uno to read pixel by pixel.)',
  models: ['ov7670'],
  noJpeg: true,
  color: '#1565c0',
});

// ── Raspberry Pi CSI cameras ───────────────────────────────────────────────
function piCamera(o: { type: string; name: string; description: string; model: string; variants?: [string, string][]; color: string; w: number }): ComponentDef {
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: `${o.description} Connect its CSI pin to the Raspberry Pi’s CSI (camera) pin; picamera2 (Picamera2: configure, start, capture_array, capture_file) then reads frames of the scene you choose.`,
    width: o.w,
    height: o.w,
    pins: [{ id: 'CSI', label: 'CSI ribbon', x: o.w / 2, y: o.w }],
    props: {
      ...(o.variants ? { variant: { type: 'select', label: 'Version', default: o.variants[0][0], options: o.variants.map(([v, l]) => option(v, l)) } } : {}),
      scene: SCENE_PROP,
    },
    electrical(ctx, part) {
      const n = { CSI: ctx.node('CSI'), VCC: ctx.internal() };
      // The ribbon carries its power: an internal 3.3 V rail.
      ctx.add(new VoltageSource(n.VCC, -1, 3.3, 10));
      const noir = String(part.props.variant ?? '').includes('noir');
      const cam = new CameraSensor(n, n.VCC, -1, o.model, part.props.scene, { csi: 'CSI' }, { tint: noir ? [1.15, 0.85, 1.05] : undefined });
      ctx.add(cam);
      ctx.probe('frames', () => cam.frames);
    },
    Render: () => (
      <g>
        <rect x={0} y={0} width={o.w} height={o.w - 6} rx={3} fill={o.color} />
        <rect x={o.w / 2 - 11} y={8} width={22} height={22} fill="#222" />
        <Lens x={o.w / 2} y={19} r={9} />
        <rect x={o.w / 2 - 12} y={o.w - 10} width={24} height={4} fill="#d4af37" />
        <text x={o.w / 2} y={o.w - 13} fontSize={4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {SENSORS[o.model].name}
        </text>
      </g>
    ),
  };
}
const piCam3 = piCamera({
  type: 'rpi-camera-module-3',
  name: 'Raspberry Pi Camera Module 3 (IMX708)',
  description: '12 MP autofocus camera (Sony IMX708) in standard, wide-angle and NoIR (no IR filter — skin and plants look pink) versions.',
  model: 'imx708',
  variants: [
    ['standard', 'Standard'],
    ['wide', 'Wide (120°)'],
    ['noir', 'NoIR'],
    ['wide-noir', 'Wide NoIR'],
  ],
  color: '#2e7d32',
  w: 50,
});
const piCamV2 = piCamera({
  type: 'rpi-camera-v2',
  name: 'Raspberry Pi Camera V2 (IMX219, 8 MP)',
  description: 'Fixed-focus 8 MP Sony IMX219 camera, also as the NoIR version and Waveshare IMX219 boards.',
  model: 'imx219',
  variants: [
    ['standard', 'Standard'],
    ['noir', 'NoIR'],
  ],
  color: '#2e7d32',
  w: 50,
});
const piHq = piCamera({
  type: 'rpi-hq-camera',
  name: 'Raspberry Pi High Quality Camera (IMX477)',
  description: '12.3 MP Sony IMX477 with a C/CS lens mount for interchangeable lenses.',
  model: 'imx477',
  color: '#37474f',
  w: 60,
});
const piOv5647 = piCamera({
  type: 'rpi-camera-ov5647',
  name: 'Raspberry Pi 5 MP camera (OV5647)',
  description: 'The budget 5 MP OmniVision OV5647 camera (original Pi camera v1.3 and its many clones).',
  model: 'ov5647',
  color: '#1b5e20',
  w: 46,
});

export const CAMERA_PARTS: ComponentDef[] = [ovDvp, ov7670, piCam3, piCamV2, piHq, piOv5647];
