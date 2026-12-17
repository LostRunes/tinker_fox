import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDef } from '../parts';
import type { ComponentDef } from '../parts/types';
import { localToWorld, partBounds, partTransform, pinWorld, snap } from '../geometry';
import { useStore } from '../store';
import { useSim } from '../sim/runtime';
import { buildNetlist, pinKey } from '../sim/netlist';
import type { PartInstance, PinRef, Project, Wire } from '../types';
import { useLayout } from './layout';
import { WIRE_COLORS, autoWireColor } from './wireColors';
import { type PinHit, type Point, buildPinIndex, insertBend, moveBend, movedBy, pinPosition, planMove } from './wiring';

const EMPTY: Record<string, number> = {};
/** Pin pick radius in screen pixels. */
const PIN_HIT_PX = 9;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 8;

const PartView = memo(function PartView({
  part,
  def,
  state,
  running,
  selected,
}: {
  part: PartInstance;
  def: ComponentDef;
  state: Record<string, number>;
  running: boolean;
  selected: boolean;
}) {
  const setProp = useCallback(
    (key: string, value: unknown) => useStore.getState().setProp(part.id, key, value, false),
    [part.id],
  );
  return (
    <g data-part-id={part.id} transform={partTransform(part, def)} className="part">
      <def.Render part={part} state={state} running={running} setProp={setProp} />
      {selected && (
        <rect
          x={-4}
          y={-4}
          width={def.width + 8}
          height={def.height + 8}
          rx={4}
          fill="none"
          className="selection-outline"
          strokeWidth={1.4}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}
    </g>
  );
});

function WireView({ wire, points, selected, zoom }: { wire: Wire; points: Point[]; selected: boolean; zoom: number }) {
  const d = 'M' + points.map((p) => p.join(' ')).join(' L');
  const [a, b] = [points[0], points[points.length - 1]];
  const h = 3.2 / Math.min(zoom, 2);
  return (
    <g data-wire-id={wire.id} className="wire">
      <path d={d} stroke="transparent" strokeWidth={10} fill="none" />
      <path d={d} className="wire-outline" strokeWidth={4.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} stroke={wire.color} strokeWidth={2.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {selected && <path d={d} stroke="#fff" strokeWidth={1} strokeDasharray="3 3" fill="none" pointerEvents="none" />}
      <circle cx={a[0]} cy={a[1]} r={2.2} fill={wire.color} stroke="#0006" strokeWidth={0.6} />
      <circle cx={b[0]} cy={b[1]} r={2.2} fill={wire.color} stroke="#0006" strokeWidth={0.6} />
      {selected && (
        <>
          {wire.points.map((p, i) => (
            <rect key={i} data-bend={i} x={p[0] - h} y={p[1] - h} width={h * 2} height={h * 2} className="wire-handle" />
          ))}
          <circle data-end="from" cx={a[0]} cy={a[1]} r={h * 1.2} className="wire-handle end" />
          <circle data-end="to" cx={b[0]} cy={b[1]} r={h * 1.2} className="wire-handle end" />
        </>
      )}
    </g>
  );
}

/** Pin names (always upright) and connection dots, drawn over the parts. */
const PinOverlay = memo(function PinOverlay({
  project,
  connected,
  showLabels,
  focus,
}: {
  project: Project;
  connected: Set<string>;
  showLabels: boolean;
  focus: string | null;
}) {
  const items: React.ReactNode[] = [];
  for (const part of project.parts) {
    const def = getDef(part.type);
    if (!def || def.layer === 'base') continue;
    const [cx, cy] = localToWorld(part, def, def.width / 2, def.height / 2);
    const labels = showLabels && def.pinLabels !== false;
    for (const pin of def.pins) {
      const [x, y] = pinWorld(part, def, pin);
      const key = pinKey(part.id, pin.id);
      const isConnected = connected.has(key);
      if (isConnected) items.push(<circle key={`c${key}`} cx={x} cy={y} r={1.7} className="pin-dot" />);
      else if (focus === part.id) items.push(<circle key={`u${key}`} cx={x} cy={y} r={2.2} className="pin-dot open" />);
      if (!labels) continue;
      const dx = x - cx;
      const dy = y - cy;
      const text = pin.id.replace(/\.\d+$/, '');
      let transform: string;
      let anchor: 'start' | 'end';
      if (Math.abs(dy) >= Math.abs(dx)) {
        transform = dy > 0 ? `translate(${x + 2.6} ${y + 3.5}) rotate(90)` : `translate(${x + 2.6} ${y - 3.5}) rotate(-90)`;
        anchor = 'start';
      } else {
        transform = `translate(${dx > 0 ? x + 3.5 : x - 3.5} ${y + 2.6})`;
        anchor = dx > 0 ? 'start' : 'end';
      }
      items.push(
        <text key={`l${key}`} transform={transform} textAnchor={anchor} className="pin-label">
          {text}
        </text>,
      );
    }
  }
  return <g pointerEvents="none">{items}</g>;
});

type Drag =
  | {
      kind: 'move';
      start: Point;
      orig: Map<string, { x: number; y: number }>;
      wires: { id: string; mode: 'all' | 'from' | 'to'; points: Point[] }[];
      moved: boolean;
    }
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'bend'; wire: string; index: number; moved: boolean }
  | { kind: 'end'; wire: string; end: 'from' | 'to' };

interface Draft {
  from: PinRef;
  start: Point;
  points: Point[];
  cursor: Point;
  color: string;
}

export function Canvas() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const view = useStore((s) => s.view);
  const states = useSim((s) => s.states);
  const running = useSim((s) => s.running);
  const showLabels = useLayout((s) => s.showPinLabels);
  const wireColor = useLayout((s) => s.wireColor);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const space = useRef(false);
  const [hover, setHover] = useState<PinHit | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [endDrag, setEndDrag] = useState<{ wire: string; end: 'from' | 'to'; at: Point } | null>(null);

  const findPin = useMemo(() => buildPinIndex(project.parts), [project.parts]);
  const partsById = useMemo(() => new Map(project.parts.map((p) => [p.id, p])), [project.parts]);
  const netlist = useMemo(() => buildNetlist(project), [project.parts, project.wires]); // eslint-disable-line react-hooks/exhaustive-deps
  const connected = useMemo(() => {
    const set = new Set<string>();
    for (const [key, net] of netlist.net) if (netlist.members.get(net)!.length > 1) set.add(key);
    return set;
  }, [netlist]);
  const netHighlight = useMemo(() => {
    if (!hover) return [];
    const net = netlist.net.get(pinKey(hover.ref.part, hover.ref.pin));
    if (net === undefined) return [];
    return netlist.members
      .get(net)!
      .map((key) => {
        const [part, ...rest] = key.split(':');
        return pinPosition(partsById, { part, pin: rest.join(':') });
      })
      .filter((p): p is Point => !!p);
  }, [hover, netlist, partsById]);

  const pinPos = (ref: PinRef) => pinPosition(partsById, ref);
  const hitRadius = () => Math.min(12, Math.max(3, PIN_HIT_PX / useStore.getState().view.zoom));
  const newWireColor = (from: PinRef) => (wireColor === 'auto' ? autoWireColor(from.pin) : wireColor);

  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = useStore.getState().view;
    return [(e.clientX - r.left - v.x) / v.zoom, (e.clientY - r.top - v.y) / v.zoom];
  };

  const zoomAt = useCallback((factor: number, mx?: number, my?: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const v = useStore.getState().view;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
    const px = mx ?? r.width / 2;
    const py = my ?? r.height / 2;
    useStore.getState().setView({ zoom, x: px - ((px - v.x) / v.zoom) * zoom, y: py - ((py - v.y) / v.zoom) * zoom });
  }, []);

  const fit = useCallback(() => {
    const { project, setView } = useStore.getState();
    const svg = svgRef.current;
    if (!svg || !project.parts.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of project.parts) {
      const def = getDef(p.type);
      if (!def) continue;
      const b = partBounds(p, def);
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    }
    const r = svg.getBoundingClientRect();
    const pad = 50;
    const zoom = Math.min(4, (r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0));
    setView({ zoom, x: (r.width - (x1 - x0) * zoom) / 2 - x0 * zoom, y: (r.height - (y1 - y0) * zoom) / 2 - y0 * zoom });
  }, []);

  /** Colour for the wire being drawn, or the selected wire. */
  const applyColor = useCallback(
    (color: string) => {
      useLayout.getState().set({ wireColor: color });
      if (color === 'auto') return;
      setDraft((d) => (d ? { ...d, color } : d));
      const sel = useStore.getState().selection;
      if (sel?.kind === 'wire') useStore.getState().setWireColor(sel.id, color);
    },
    [],
  );

  useEffect(() => {
    const onFit = () => fit();
    const onZoom = (e: Event) => zoomAt((e as CustomEvent<number>).detail);
    window.addEventListener('tinkerfox:fit', onFit);
    window.addEventListener('tinkerfox:zoom', onZoom);
    const t = setTimeout(fit, 0);
    return () => {
      window.removeEventListener('tinkerfox:fit', onFit);
      window.removeEventListener('tinkerfox:zoom', onZoom);
      clearTimeout(t);
    };
  }, [fit, zoomAt]);

  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && !!e.target.closest('input,textarea,select,.monaco-editor');
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === 'Escape') setDraft(null);
      if (e.code === 'Space') {
        // Space is the pan key: don't let it also press the focused button (Start, a Library card…).
        e.preventDefault();
        space.current = true;
      }
      if (e.key === 'Backspace') setDraft((d) => (d && d.points.length ? { ...d, points: d.points.slice(0, -1) } : d));
      if (!e.ctrlKey && !e.metaKey && /^[0-9]$/.test(e.key)) {
        const sel = useStore.getState().selection;
        const entry = WIRE_COLORS[(parseInt(e.key, 10) + 9) % 10];
        if (entry && (sel?.kind === 'wire' || drafting.current)) applyColor(entry.color);
      }
      if (e.key === '+' || e.key === '=') zoomAt(1.25);
      if (e.key === '-' || e.key === '_') zoomAt(0.8);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      space.current = false;
      if (!typing(e)) e.preventDefault();
    };
    // Space released while another window had focus never sends keyup here.
    const blur = () => (space.current = false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [applyColor, zoomAt]);

  const drafting = useRef(false);
  drafting.current = !!draft;

  const startMove = (id: string, start: Point) => {
    const { orig, wires } = planMove(useStore.getState().project, id);
    drag.current = { kind: 'move', start, orig, wires, moved: false };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (touchDown(e) || pinch.current) return;
    const store = useStore.getState();
    const capture = () => svgRef.current!.setPointerCapture(e.pointerId);
    const startPan = () => {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: store.view.x, vy: store.view.y };
      capture();
    };
    if (e.button === 1 || (e.button === 0 && space.current)) return startPan();
    if (e.button !== 0) return;
    const w = toWorld(e);
    const target = e.target as Element;

    // Handles on the selected wire.
    const wireEl = target.closest('[data-wire-id]');
    const bend = target.getAttribute('data-bend');
    const end = target.getAttribute('data-end') as 'from' | 'to' | null;
    if (wireEl && bend !== null) {
      store.checkpoint();
      drag.current = { kind: 'bend', wire: wireEl.getAttribute('data-wire-id')!, index: +bend, moved: false };
      return capture();
    }
    if (wireEl && end) {
      store.checkpoint();
      drag.current = { kind: 'end', wire: wireEl.getAttribute('data-wire-id')!, end };
      setEndDrag({ wire: wireEl.getAttribute('data-wire-id')!, end, at: w });
      return capture();
    }

    const hit = findPin(w[0], w[1], hitRadius());
    if (draft) {
      if (hit && !(hit.ref.part === draft.from.part && hit.ref.pin === draft.from.pin)) {
        store.addWire(draft.from, hit.ref, draft.points, draft.color);
        setDraft(null);
      } else if (!hit) {
        setDraft({ ...draft, points: [...draft.points, [snap(w[0], 5), snap(w[1], 5)]] });
      }
      return;
    }
    if (hit) {
      setDraft({ from: hit.ref, start: [hit.x, hit.y], points: [], cursor: w, color: newWireColor(hit.ref) });
      store.select(null);
      return;
    }
    const partEl = target.closest('[data-part-id]');
    if (partEl) {
      const id = partEl.getAttribute('data-part-id')!;
      store.select({ kind: 'part', id });
      startMove(id, w);
      return capture();
    }
    if (wireEl) {
      store.select({ kind: 'wire', id: wireEl.getAttribute('data-wire-id')! });
      return;
    }
    store.select(null);
    startPan();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (touchMove(e) || pinch.current) return;
    const w = toWorld(e);
    const d = drag.current;
    const store = useStore.getState();
    if (d?.kind === 'pan') {
      store.setView({ ...store.view, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy });
      return;
    }
    if (d?.kind === 'move') {
      const dx = snap(w[0] - d.start[0]);
      const dy = snap(w[1] - d.start[1]);
      const first = d.orig.values().next().value!;
      const current = partsById.get(d.orig.keys().next().value!)!;
      if (current.x === first.x + dx && current.y === first.y + dy) return;
      if (!d.moved) store.checkpoint();
      d.moved = true;
      const { parts, wires } = movedBy(d, dx, dy);
      store.applyMove(parts, wires);
      return;
    }
    if (d?.kind === 'bend') {
      const wire = store.project.wires.find((x) => x.id === d.wire);
      if (!wire) return;
      store.updateWire(d.wire, { points: moveBend(wire.points, d.index, w) });
      return;
    }
    if (d?.kind === 'end') {
      setEndDrag({ wire: d.wire, end: d.end, at: w });
    }
    const hit = findPin(w[0], w[1], hitRadius());
    if (hit?.ref.part !== hover?.ref.part || hit?.ref.pin !== hover?.ref.pin) setHover(hit);
    if (draft) setDraft({ ...draft, cursor: w });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    touchUp(e);
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'end') {
      const w = toWorld(e);
      const hit = findPin(w[0], w[1], hitRadius());
      if (hit) useStore.getState().updateWire(d.wire, { [d.end]: hit.ref });
      setEndDrag(null);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const target = e.target as Element;
    const wireEl = target.closest('[data-wire-id]');
    if (!wireEl) return;
    const store = useStore.getState();
    const wire = store.project.wires.find((x) => x.id === wireEl.getAttribute('data-wire-id'));
    if (!wire) return;
    const bend = target.getAttribute('data-bend');
    store.checkpoint();
    if (bend !== null) {
      store.updateWire(wire.id, { points: wire.points.filter((_, i) => i !== +bend) });
      return;
    }
    // Insert a bend into the segment closest to the click.
    store.updateWire(wire.id, { points: insertBend(wire, pinPos(wire.from)!, pinPos(wire.to)!, toWorld(e)) });
    store.select({ kind: 'wire', id: wire.id });
  };

  // Wheel/trackpad: pinch (ctrl+wheel) zooms smoothly; a mouse wheel zooms in steps;
  // two-finger trackpad scrolling pans. Non-passive so the WebView doesn't zoom the page.
  useEffect(() => {
    const svg = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      const dx = e.deltaX * px;
      const dy = e.deltaY * px;
      const isMouseWheel = e.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 50 && Number.isInteger(dy));
      if (e.ctrlKey) zoomAt(Math.exp(-dy * 0.01), e.clientX - r.left, e.clientY - r.top);
      else if (isMouseWheel) zoomAt(Math.exp(-dy * 0.0015), e.clientX - r.left, e.clientY - r.top);
      else {
        const v = useStore.getState().view;
        useStore.getState().setView({ ...v, x: v.x - dx, y: v.y - dy });
      }
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Touchscreen pinch: two active touch pointers zoom around their midpoint and pan with it.
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ dist: number; mid: Point; view: { x: number; y: number; zoom: number } } | null>(null);
  const pinchState = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point };
  };
  const touchDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return false;
    const r = svgRef.current!.getBoundingClientRect();
    touches.current.set(e.pointerId, [e.clientX - r.left, e.clientY - r.top]);
    if (touches.current.size === 2) {
      drag.current = null;
      setDraft(null);
      pinch.current = { ...pinchState(), view: { ...useStore.getState().view } };
      return true;
    }
    return false;
  };
  const touchMove = (e: React.PointerEvent) => {
    if (!touches.current.has(e.pointerId)) return false;
    const r = svgRef.current!.getBoundingClientRect();
    touches.current.set(e.pointerId, [e.clientX - r.left, e.clientY - r.top]);
    const p = pinch.current;
    if (!p || touches.current.size < 2) return false;
    const { dist, mid } = pinchState();
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, p.view.zoom * (dist / p.dist)));
    // Keep the world point that was under the starting midpoint under the current midpoint.
    const wx = (p.mid[0] - p.view.x) / p.view.zoom;
    const wy = (p.mid[1] - p.view.y) / p.view.zoom;
    useStore.getState().setView({ zoom, x: mid[0] - wx * zoom, y: mid[1] - wy * zoom });
    return true;
  };
  const touchUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
  };

  const onDrop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData('application/x-tinkerfox-part');
    const def = getDef(type);
    if (!def) return;
    e.preventDefault();
    const [wx, wy] = toWorld(e);
    useStore.getState().addPart(type, snap(wx - def.width / 2), snap(wy - def.height / 2));
  };

  const ordered = useMemo(
    () => [...project.parts].sort((a, b) => Number(getDef(b.type)?.layer === 'base') - Number(getDef(a.type)?.layer === 'base')),
    [project.parts],
  );

  const selectedWire = selection?.kind === 'wire' ? project.wires.find((w) => w.id === selection.id) : undefined;
  const focusPart = selection?.kind === 'part' ? selection.id : null;
  const gridSize = 10 * view.zoom;
  return (
    <div
      className="canvas"
      style={{
        backgroundSize: `${gridSize * 5}px ${gridSize * 5}px, ${gridSize * 5}px ${gridSize * 5}px, ${gridSize}px ${gridSize}px, ${gridSize}px ${gridSize}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
        cursor: draft ? 'crosshair' : hover ? 'pointer' : undefined,
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          setDraft(null);
        }}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
          {ordered.map((part) => {
            const def = getDef(part.type);
            if (!def) return null;
            return (
              <PartView
                key={part.id}
                part={part}
                def={def}
                state={states.get(part.id) ?? EMPTY}
                running={running}
                selected={focusPart === part.id}
              />
            );
          })}
          <PinOverlay project={project} connected={connected} showLabels={showLabels && view.zoom >= 0.5} focus={focusPart} />
          {project.wires.map((w) => {
            let a = pinPos(w.from);
            let b = pinPos(w.to);
            if (endDrag?.wire === w.id) {
              if (endDrag.end === 'from') a = endDrag.at;
              else b = endDrag.at;
            }
            if (!a || !b) return null;
            return <WireView key={w.id} wire={w} points={[a, ...w.points, b]} selected={selectedWire?.id === w.id} zoom={view.zoom} />;
          })}
          {draft && (
            <polyline
              points={[draft.start, ...draft.points, draft.cursor].map((p) => p.join(',')).join(' ')}
              stroke={draft.color}
              strokeWidth={2.6}
              fill="none"
              strokeDasharray="5 3"
              strokeLinecap="round"
              pointerEvents="none"
            />
          )}
          {netHighlight.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={3.2} className="net-highlight" pointerEvents="none" />
          ))}
          {hover && <circle cx={hover.x} cy={hover.y} r={4.2} className="pin-hover" pointerEvents="none" />}
        </g>
      </svg>
      {hover && (
        <div className="pin-tip" style={{ left: hover.x * view.zoom + view.x, top: hover.y * view.zoom + view.y }}>
          {hover.label}
          {netHighlight.length > 1 && <span className="muted"> · {netHighlight.length} connected</span>}
        </div>
      )}
      {(draft || selectedWire) && (
        <div className="wire-palette">
          <span className="muted">{draft ? 'Wire colour' : 'Selected wire'}</span>
          {WIRE_COLORS.map((c, i) => (
            <button
              key={c.color}
              title={`${c.name} (${(i + 1) % 10})`}
              className={(draft ? draft.color : selectedWire?.color) === c.color ? 'active' : ''}
              style={{ background: c.color }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => applyColor(c.color)}
            />
          ))}
        </div>
      )}
      {draft && (
        <div className="canvas-hint">
          Click a pin to connect · click empty space to bend · Backspace undoes a bend · Esc cancels
        </div>
      )}
      <ZoomControls zoom={view.zoom} onZoom={(f) => zoomAt(f)} onFit={fit} />
    </div>
  );
}

function ZoomControls({ zoom, onZoom, onFit }: { zoom: number; onZoom(f: number): void; onFit(): void }) {
  const showLabels = useLayout((s) => s.showPinLabels);
  return (
    <div className="zoom-controls" onPointerDown={(e) => e.stopPropagation()}>
      <button onClick={() => onZoom(0.8)} title="Zoom out (−)">−</button>
      <button className="zoom-value" onClick={() => onZoom(1 / zoom)} title="Reset to 100%">
        {Math.round(zoom * 100)}%
      </button>
      <button onClick={() => onZoom(1.25)} title="Zoom in (+)">+</button>
      <button onClick={onFit} title="Fit circuit to view">Fit</button>
      <button
        className={showLabels ? 'active' : ''}
        onClick={() => useLayout.getState().set({ showPinLabels: !showLabels })}
        title="Show pin labels"
      >
        Pins
      </button>
    </div>
  );
}
