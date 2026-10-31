// Simulated image sensors: a choice of synthetic scenes rendered at the requested size, delivered in the
// formats camera drivers ask for (RGB565, YUV422, grayscale, RGB888, JPEG).
import { encode as encodeJpeg } from './jpeg-encoder';

/** esp32-camera pixformat_t values (the Python side asks for RGB888 or JPEG too). */
export const enum PixFormat {
  RGB565 = 0,
  YUV422 = 1,
  YUV420 = 2,
  GRAYSCALE = 3,
  JPEG = 4,
  RGB888 = 5,
  RAW = 6,
  RGB444 = 7,
  RGB555 = 8,
}

export interface CameraSettings {
  vflip: boolean;
  hmirror: boolean;
  /** −2 … 2 */
  brightness: number;
  /** Colour-bar test pattern instead of the scene. */
  colorbar: boolean;
}

/** A sensor seen by a board's camera driver. */
export interface CameraTarget {
  /** Sensor product id as the driver reads it (OV2640 0x26, OV5640 0x5640, IMX219 0x0219 …) and its name. */
  cameraId(): { pid: number; name: string };
  /** One frame; `t` is simulated time (scenes may move). */
  cameraFrame(w: number, h: number, format: PixFormat, quality: number, t: number, settings: CameraSettings): Uint8Array;
}

export const SCENES = ['landscape', 'face', 'colorbars', 'checker', 'gradient', 'dark'] as const;
export type Scene = (typeof SCENES)[number];

const BARS: [number, number, number][] = [
  [255, 255, 255],
  [255, 255, 0],
  [0, 255, 255],
  [0, 255, 0],
  [255, 0, 255],
  [255, 0, 0],
  [0, 0, 255],
  [0, 0, 0],
];

/** Renders a scene as RGB888 (row-major, top-left first). */
export function renderScene(scene: Scene, w: number, h: number, t: number, s: CameraSettings): Uint8Array {
  const out = new Uint8Array(w * h * 3);
  const gain = 1 + 0.15 * s.brightness;
  const sunX = 0.2 + 0.6 * ((t / 20) % 1);
  for (let y = 0; y < h; y++) {
    const sy = s.vflip ? h - 1 - y : y;
    const v = sy / h;
    for (let x = 0; x < w; x++) {
      const sx = s.hmirror ? w - 1 - x : x;
      const u = sx / w;
      let r = 0;
      let g = 0;
      let b = 0;
      if (s.colorbar || scene === 'colorbars') [r, g, b] = BARS[Math.min(7, Math.floor(u * 8))];
      else if (scene === 'checker') r = g = b = (Math.floor(u * 8) + Math.floor(v * 6)) % 2 ? 230 : 25;
      else if (scene === 'gradient') [r, g, b] = [u * 255, v * 255, (1 - u) * 255];
      else if (scene === 'dark') r = g = b = 6 + ((x * 7 + y * 13) % 5);
      else if (scene === 'face') {
        const dx = (u - 0.5) * (w / h);
        const dy = v - 0.5;
        const d = Math.hypot(dx, dy);
        [r, g, b] = [40, 90, 170];
        if (d < 0.38) [r, g, b] = [250, 205, 60];
        const eye = Math.min(Math.hypot(dx + 0.13, dy + 0.1), Math.hypot(dx - 0.13, dy + 0.1));
        if (eye < 0.05) [r, g, b] = [30, 30, 30];
        if (Math.abs(Math.hypot(dx, dy + 0.02) - 0.22) < 0.025 && dy > 0.05) [r, g, b] = [150, 40, 30];
      } else {
        // Landscape: sky gradient, a sun drifting across, hills.
        const hill = 0.62 + 0.08 * Math.sin(u * 9) + 0.05 * Math.sin(u * 23 + 1);
        if (v > hill) [r, g, b] = [40 + 60 * (1 - v), 140 - 50 * v, 40];
        else [r, g, b] = [90 + 80 * v, 150 + 70 * v, 235];
        if (Math.hypot((u - sunX) * (w / h), v - 0.22) < 0.07) [r, g, b] = [255, 230, 120];
      }
      const i = (y * w + x) * 3;
      out[i] = Math.min(255, r * gain);
      out[i + 1] = Math.min(255, g * gain);
      out[i + 2] = Math.min(255, b * gain);
    }
  }
  return out;
}

/** Converts RGB888 to the requested pixel format (RGB565/555/444 big-endian as the esp32-camera driver delivers them). */
export function encodeFrame(rgb: Uint8Array, w: number, h: number, format: PixFormat, quality: number): Uint8Array {
  const n = w * h;
  switch (format) {
    case PixFormat.RGB565:
    case PixFormat.RGB555:
    case PixFormat.RGB444: {
      const out = new Uint8Array(n * 2);
      for (let i = 0; i < n; i++) {
        const [r, g, b] = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
        const v =
          format === PixFormat.RGB565 ? ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3) : format === PixFormat.RGB555 ? ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3) : ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        out[i * 2] = v >> 8;
        out[i * 2 + 1] = v & 0xff;
      }
      return out;
    }
    case PixFormat.GRAYSCALE:
    case PixFormat.RAW: {
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]);
      return out;
    }
    case PixFormat.YUV422:
    case PixFormat.YUV420: {
      // YUYV: Y0 U Y1 V for each pixel pair.
      const out = new Uint8Array(n * 2);
      for (let i = 0; i < n; i += 2) {
        const p = [i, Math.min(n - 1, i + 1)].map((k) => [rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]]);
        const y = p.map(([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b);
        const [r, g, b] = p[0];
        out[i * 2] = y[0];
        out[i * 2 + 1] = 128 - 0.169 * r - 0.331 * g + 0.5 * b;
        out[i * 2 + 2] = y[1];
        out[i * 2 + 3] = 128 + 0.5 * r - 0.419 * g - 0.081 * b;
      }
      return out;
    }
    case PixFormat.JPEG: {
      const rgba = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        rgba[i * 4] = rgb[i * 3];
        rgba[i * 4 + 1] = rgb[i * 3 + 1];
        rgba[i * 4 + 2] = rgb[i * 3 + 2];
        rgba[i * 4 + 3] = 255;
      }
      // esp32-camera quality is 0–63, lower is better.
      const q = Math.max(5, Math.min(95, Math.round(100 - quality * 1.4)));
      return new Uint8Array(encodeJpeg({ data: rgba, width: w, height: h }, q).data);
    }
    default:
      return rgb;
  }
}

/** Sensors the parts offer, with the ids their drivers check. */
export const SENSORS: Record<string, { pid: number; name: string; maxW: number; maxH: number; sccb: number }> = {
  ov2640: { pid: 0x26, name: 'OV2640', maxW: 1600, maxH: 1200, sccb: 0x30 },
  ov3660: { pid: 0x3660, name: 'OV3660', maxW: 2048, maxH: 1536, sccb: 0x3c },
  ov5640: { pid: 0x5640, name: 'OV5640', maxW: 2592, maxH: 1944, sccb: 0x3c },
  ov7670: { pid: 0x76, name: 'OV7670', maxW: 640, maxH: 480, sccb: 0x21 },
  imx708: { pid: 0x0708, name: 'imx708', maxW: 4608, maxH: 2592, sccb: 0x1a },
  imx219: { pid: 0x0219, name: 'imx219', maxW: 3280, maxH: 2464, sccb: 0x10 },
  imx477: { pid: 0x0477, name: 'imx477', maxW: 4056, maxH: 3040, sccb: 0x1a },
  ov5647: { pid: 0x5647, name: 'ov5647', maxW: 2592, maxH: 1944, sccb: 0x36 },
};
