// Screens for the Raspberry Pi: an HDMI touch monitor (5" / 7" / 10.1") and the official 7" DSI touch display.
// Python draws on them with pygame (the commands are rasterised here); taps on the screen become mouse events.
import { useEffect, useRef } from 'react';
import type { ComponentDef } from '../types';
import { type DisplayTarget, PinDevice } from '../../sim/device';
import { type DrawCommand, Raster } from '../../sim/raster';
import { VoltageSource } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { FONT } from './sensors';

const option = (value: string, label = value) => ({ value, label });

interface ScreenState {
  raster: Raster;
  events: [string, number, number][];
  lastTap: string;
  version: number;
}

class PiScreen extends PinDevice implements DisplayTarget {
  constructor(
    n: Record<string, number>,
    readonly st: ScreenState,
    link: string,
  ) {
    super(n, n.VCC, -1, { vmin: 3 });
    this.display = this;
    this.bus = { display: { link: n[link] } };
  }
  displaySize(): [number, number] {
    return [this.st.raster.w, this.st.raster.h];
  }
  displayDraw(cmds: DrawCommand[]) {
    this.st.raster.draw(cmds);
    this.st.version++;
  }
  displayEvents() {
    return this.st.events.splice(0);
  }
}

/** The framebuffer as an <image>, redrawn when the screen changes. */
function ScreenImage({ id, x, y, w, h }: { id: string; x: number; y: number; w: number; h: number }) {
  const v = useViews((s) => s.views.get(id)) as { version?: number; w?: number; h?: number; rgb?: Uint8Array } | undefined;
  const ref = useRef<SVGImageElement>(null);
  useEffect(() => {
    if (!v?.rgb || !v.w || !v.h || typeof document === 'undefined' || !ref.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.w;
    canvas.height = v.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(v.w, v.h);
    for (let i = 0, o = 0; i < v.rgb.length; i += 3, o += 4) {
      img.data[o] = v.rgb[i];
      img.data[o + 1] = v.rgb[i + 1];
      img.data[o + 2] = v.rgb[i + 2];
      img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ref.current.setAttribute('href', canvas.toDataURL());
  }, [v?.version, v?.rgb, v?.w, v?.h]);
  return v?.rgb ? <image ref={ref} x={x} y={y} width={w} height={h} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} /> : null;
}

function screenPart(o: { type: string; name: string; description: string; link: 'HDMI' | 'DSI'; sizes: [string, number, number, string][]; color: string }): ComponentDef {
  const W = 260;
  const H = 175;
  const sx = 12;
  const sy = 12;
  const sw = W - 24;
  const sh = H - 36;
  return {
    type: o.type,
    name: o.name,
    category: 'Displays',
    description: o.description,
    width: W,
    height: H,
    pins: [{ id: o.link, label: `${o.link} cable`, x: W / 2, y: H }],
    props: {
      ...(o.sizes.length > 1 ? { size: { type: 'select' as const, label: 'Size', default: o.sizes[0][0], options: o.sizes.map(([v, , , l]) => option(v, l)) } } : {}),
      tap: { type: 'text' as const, label: 'Last tap (kind,x,y,n)', default: '' },
    },
    electrical(ctx, part) {
      const [, w, h] = o.sizes.find(([v]) => v === part.props.size) ?? o.sizes[0];
      const n = { [o.link]: ctx.node(o.link), VCC: ctx.internal() };
      // Powered from its own USB / the Pi's 5 V.
      ctx.add(new VoltageSource(n.VCC, -1, 5, 1));
      const st = ctx.state('screen', (): ScreenState => ({ raster: new Raster(w, h), events: [], lastTap: '', version: 0 }));
      if (st.raster.w !== w || st.raster.h !== h) st.raster = new Raster(w, h);
      // A tap from the picture: "down,x,y,n" / "up,x,y,n" in screen pixels.
      const tap = String(part.props.tap ?? '');
      if (tap && tap !== st.lastTap) {
        st.lastTap = tap;
        const [kind, x, y] = tap.split(',');
        st.events.push([kind, Number(x), Number(y)]);
      }
      ctx.add(new PiScreen(n, st, o.link));
      ctx.view(() => ({ version: st.version, ...st.raster.thumbnail(320) }));
      ctx.probe('frames', () => st.version);
    },
    Render: ({ part, running, setProp }) => {
      const [, w, h] = o.sizes.find(([v]) => v === part.props.size) ?? o.sizes[0];
      const at = (e: React.PointerEvent, kind: string) => {
        const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
        const x = Math.round(((e.clientX - box.left) / box.width) * w);
        const y = Math.round(((e.clientY - box.top) / box.height) * h);
        setProp('tap', `${kind},${x},${y},${Date.now()}`);
      };
      return (
        <g>
          <rect x={0} y={0} width={W} height={H - 6} rx={6} fill={o.color} stroke="#000" />
          <rect x={sx} y={sy} width={sw} height={sh} fill="#000" />
          <ScreenImage id={part.id} x={sx} y={sy} w={sw} h={sh} />
          <rect
            x={sx}
            y={sy}
            width={sw}
            height={sh}
            fill="transparent"
            style={{ cursor: running ? 'pointer' : 'default' }}
            onPointerDown={(e) => {
              if (!running) return;
              e.stopPropagation();
              at(e, 'down');
            }}
            onPointerUp={(e) => running && at(e, 'up')}
          />
          <text x={W / 2} y={H - 12} fontSize={6} fill="#bbb" textAnchor="middle" fontFamily={FONT}>
            {`${w}×${h} · ${o.link}`}
          </text>
        </g>
      );
    },
  };
}

const hdmiDisplay = screenPart({
  type: 'hdmi-touch-display',
  name: 'HDMI touch display 5" / 7" / 10.1" (800×480 – 1024×600)',
  description:
    'A small monitor for the Raspberry Pi: wire its HDMI pin to the Pi’s HDMI pin (USB touch is assumed connected). Python draws on it with pygame — display.set_mode(), fill, draw.rect/circle/line/polygon/ellipse, font text, display.flip() — and taps on the picture arrive as MOUSEBUTTONDOWN / MOUSEBUTTONUP events at screen coordinates.',
  link: 'HDMI',
  sizes: [
    ['5', 800, 480, '5" 800×480'],
    ['7', 1024, 600, '7" 1024×600'],
    ['10', 1024, 600, '10.1" 1024×600'],
  ],
  color: '#212121',
});
const dsiDisplay = screenPart({
  type: 'rpi-7in-display',
  name: 'Official Raspberry Pi 7" touch display (DSI)',
  description:
    'The official 800×480 capacitive touch screen on the DSI ribbon: wire its DSI pin to the Pi’s DSI pin. Python draws with pygame (display.set_mode() picks it when no HDMI screen is connected); taps arrive as mouse events.',
  link: 'DSI',
  sizes: [['7', 800, 480, '7" 800×480']],
  color: '#1b1b1b',
});

export const PI_DISPLAYS: ComponentDef[] = [hdmiDisplay, dsiDisplay];
