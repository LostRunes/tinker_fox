import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sendSerial, useSim } from '../sim/runtime';
import { useStore } from '../store';
import { useLayout } from './layout';

const SERIES_COLORS = ['#4f8cff', '#ff5d5d', '#3ecf6b', '#ffb020', '#c77dff', '#22d3ee', '#f472b6', '#a3e635'];
const LINE_ENDINGS = { '\n': 'Newline', '': 'No line ending', '\r': 'Carriage return', '\r\n': 'Both NL & CR' };

function SerialMonitor({ boardId }: { boardId: string }) {
  const text = useSim((s) => s.serial[boardId] ?? '');
  const running = useSim((s) => s.running);
  const [input, setInput] = useState('');
  const [ending, setEnding] = useState('\n');
  const [autoscroll, setAutoscroll] = useState(true);
  const out = useRef<HTMLPreElement>(null);

  useLayoutEffect(() => {
    if (autoscroll && out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [text, autoscroll]);

  const send = () => {
    sendSerial(boardId, input + ending);
    setInput('');
  };

  return (
    <div className="serial">
      <pre ref={out}>{text || <span className="muted">{running ? 'Waiting for serial output…' : 'Start the simulation to see serial output.'}</span>}</pre>
      <div className="serial-input">
        <input
          value={input}
          placeholder={running ? 'Send to board (Enter)' : 'Simulation not running'}
          disabled={!running}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <select value={ending} onChange={(e) => setEnding(e.target.value)}>
          {Object.entries(LINE_ENDINGS).map(([v, l]) => (
            <option key={l} value={v}>
              {l}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={autoscroll} onChange={(e) => setAutoscroll(e.target.checked)} /> Autoscroll
        </label>
        <button onClick={() => useSim.getState().clearSerial(boardId)}>Clear</button>
      </div>
    </div>
  );
}

function SerialPlotter({ boardId }: { boardId: string }) {
  const plot = useSim((s) => s.plots[boardId]);
  const theme = useLayout((s) => s.theme);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = canvas.current!.parentElement!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const series = plot ? [...plot.series.entries()] : [];
    const all = series.flatMap(([, v]) => v);
    const left = 52;
    const top = 26;
    const w = size.w - left - 12;
    const h = size.h - top - 18;
    if (w <= 0 || h <= 0) return;

    let lo = all.length ? Math.min(...all) : 0;
    let hi = all.length ? Math.max(...all) : 1;
    if (hi - lo < 1e-9) {
      hi += 1;
      lo -= 1;
    }
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    const y = (v: number) => top + h - ((v - lo) / (hi - lo)) * h;

    const css = getComputedStyle(document.documentElement);
    const muted = css.getPropertyValue('--muted').trim();
    const textColor = css.getPropertyValue('--text').trim();
    g.font = '15px VT323, ui-monospace, monospace';
    g.strokeStyle = css.getPropertyValue('--line-soft').trim();
    g.fillStyle = muted;
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4;
      const yy = Math.round(y(v)) + 0.5;
      g.beginPath();
      g.moveTo(left, yy);
      g.lineTo(left + w, yy);
      g.stroke();
      g.fillText(parseFloat(v.toPrecision(4)).toString(), 4, yy + 4);
    }

    let lx = left;
    series.forEach(([label, values], i) => {
      const color = SERIES_COLORS[i % SERIES_COLORS.length];
      g.strokeStyle = color;
      g.lineWidth = 1.6;
      g.beginPath();
      const step = w / Math.max(1, 600 - 1);
      const offset = 600 - values.length;
      values.forEach((v, j) => {
        const px = left + (offset + j) * step;
        if (j === 0) g.moveTo(px, y(v));
        else g.lineTo(px, y(v));
      });
      g.stroke();
      g.fillStyle = color;
      g.fillRect(lx, 8, 10, 10);
      g.fillStyle = textColor;
      const text = `${label}: ${values[values.length - 1] ?? ''}`;
      g.fillText(text, lx + 14, 17);
      lx += g.measureText(text).width + 30;
    });
    if (!series.length) {
      g.fillStyle = muted;
      g.fillText('Print numbers with Serial.println(value) or "a:1,b:2" to plot them.', left, top + h / 2);
    }
  }, [plot, plot?.version, size, theme]);

  return (
    <div className="plotter">
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} />
    </div>
  );
}

function Output() {
  const log = useSim((s) => s.log);
  const error = useSim((s) => s.logError);
  return <pre className={`output ${error ? 'error' : ''}`}>{log || <span className="muted">Compiler output appears here.</span>}</pre>;
}

export function BottomPanel() {
  const tab = useSim((s) => s.bottomTab);
  const setTab = useSim((s) => s.setBottomTab);
  const activeBoard = useStore((s) => s.activeBoard);
  const tabs = [
    ['serial', 'Serial Monitor'],
    ['plotter', 'Serial Plotter'],
    ['output', 'Output'],
  ] as const;
  return (
    <div className="bottom">
      <div className="tabs">
        {tabs.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
        {activeBoard && <span className="muted tab-note">{activeBoard}</span>}
      </div>
      <div className="tab-body">
        {tab === 'serial' && activeBoard && <SerialMonitor boardId={activeBoard} />}
        {tab === 'plotter' && activeBoard && <SerialPlotter boardId={activeBoard} />}
        {tab === 'output' && <Output />}
        {tab !== 'output' && !activeBoard && <p className="muted pad">No microcontroller in the circuit.</p>}
      </div>
    </div>
  );
}
