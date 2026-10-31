import { useCallback, useRef } from 'react';
import { create } from 'zustand';
import { getDef } from '../parts';
import { useSim } from '../sim/runtime';
import { useStore } from '../store';

interface PopoutState {
  open: { id: string; x: number; y: number; scale: number }[];
  toggle(id: string): void;
  update(id: string, patch: Partial<{ x: number; y: number; scale: number }>): void;
}

export const usePopouts = create<PopoutState>((set) => ({
  open: [],
  toggle: (id) =>
    set((s) =>
      s.open.some((p) => p.id === id)
        ? { open: s.open.filter((p) => p.id !== id) }
        : { open: [...s.open, { id, x: 40 + s.open.length * 30, y: 40 + s.open.length * 30, scale: 2 }] },
    ),
  update: (id, patch) => set((s) => ({ open: s.open.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
}));

const EMPTY = {};

function Popout({ id, x, y, scale }: { id: string; x: number; y: number; scale: number }) {
  const part = useStore((s) => s.project.parts.find((p) => p.id === id));
  const state = useSim((s) => s.states.get(id) ?? EMPTY);
  const running = useSim((s) => s.running);
  const drag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const setProp = useCallback((k: string, v: unknown) => useStore.getState().setProp(id, k, v, false), [id]);
  const { update, toggle } = usePopouts.getState();
  const def = part && getDef(part.type);
  if (!part || !def) return null;
  return (
    <div className="popout" style={{ left: x, top: y }}>
      <header
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { sx: e.clientX, sy: e.clientY, x, y };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) update(id, { x: d.x + e.clientX - d.sx, y: d.y + e.clientY - d.sy });
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <span>
          {def.name} <span className="muted">{id}</span>
        </span>
        <span className="popout-actions">
          <button onClick={() => update(id, { scale: Math.max(1, scale - 0.5) })} title="Smaller">−</button>
          <button onClick={() => update(id, { scale: Math.min(5, scale + 0.5) })} title="Larger">+</button>
          <button onClick={() => toggle(id)} title="Close">✕</button>
        </span>
      </header>
      <svg width={def.width * scale} height={def.height * scale} viewBox={`-2 -2 ${def.width + 4} ${def.height + 4}`}>
        <def.Render part={part} state={state} running={running} setProp={setProp} />
      </svg>
    </div>
  );
}

export function Popouts() {
  const open = usePopouts((s) => s.open);
  return (
    <>
      {open.map((p) => (
        <Popout key={p.id} {...p} />
      ))}
    </>
  );
}
