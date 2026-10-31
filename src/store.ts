import { create } from 'zustand';
import { getDef } from './parts';
import { defaultProps } from './parts/types';
import type { PartInstance, PinRef, Project, Rotation, Selection, Wire } from './types';

const STORAGE_KEY = 'tinkerfox.project';
const HISTORY_LIMIT = 200;

export const uid = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 8)}`;

function starterProject(): Project {
  const uno = getDef('arduino-uno')!;
  const part = (id: string, type: string, x: number, y: number, rot: Rotation = 0, props = {}): PartInstance => ({
    id,
    type,
    x,
    y,
    rot,
    props: { ...defaultProps(getDef(type)!), ...props },
  });
  const pin = (p: string, id: string): PinRef => ({ part: p, pin: id });
  return {
    version: 1,
    parts: [
      part('bb1', 'breadboard-half', 40, 280),
      part('uno', 'arduino-uno', 400, 260),
      part('led1', 'led', 130, 360, 180),
      part('r1', 'resistor', 100, 340),
    ],
    wires: [
      { id: 'w1', from: pin('uno', '13'), to: pin('bb1', '7a'), points: [[524, 250], [110, 250]], color: '#2e9e44' },
      { id: 'w2', from: pin('bb1', '12a'), to: pin('bb1', 'tn.9'), points: [], color: '#222' },
      { id: 'w3', from: pin('bb1', 'tn.24'), to: pin('uno', 'GND.1'), points: [[340, 240], [514, 240]], color: '#222' },
    ],
    code: { uno: uno.board!.defaultCode },
  };
}

function loadSaved(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const p = raw ? (JSON.parse(raw) as Project) : null;
    return p?.version === 1 ? p : null;
  } catch {
    return null;
  }
}

export interface View {
  x: number;
  y: number;
  zoom: number;
}

interface State {
  project: Project;
  past: Project[];
  future: Project[];
  selection: Selection;
  view: View;
  activeBoard: string | null;
  fileName: string | null;

  /** Snapshot the current project so the next edit can be undone. */
  checkpoint(): void;
  undo(): void;
  redo(): void;
  setProject(project: Project, fileName?: string | null): void;
  newProject(): void;

  addPart(type: string, x: number, y: number): string;
  movePart(id: string, x: number, y: number): void;
  rotatePart(id: string): void;
  setProp(id: string, key: string, value: unknown, history?: boolean): void;
  addWire(from: PinRef, to: PinRef, points: [number, number][], color: string): void;
  updateWire(id: string, patch: Partial<Omit<Wire, 'id'>>): void;
  /** Sets many part positions and wire bend points at once (used while dragging). */
  applyMove(parts: Map<string, { x: number; y: number }>, wires: Map<string, [number, number][]>): void;
  setWireColor(id: string, color: string): void;
  deleteSelection(): void;
  setCode(boardId: string, code: string): void;
  select(sel: Selection): void;
  setView(view: View): void;
  setActiveBoard(id: string | null): void;
}

const firstBoard = (p: Project) => p.parts.find((x) => getDef(x.type)?.board)?.id ?? null;

const initial = loadSaved() ?? starterProject();

export const useStore = create<State>((set, get) => {
  const edit = (fn: (p: Project) => Project, history = true) => {
    if (history) get().checkpoint();
    set((s) => ({ project: fn(s.project) }));
  };
  const mapPart = (id: string, fn: (p: PartInstance) => PartInstance) =>
    edit((p) => ({ ...p, parts: p.parts.map((x) => (x.id === id ? fn(x) : x)) }), false);

  return {
    project: initial,
    past: [],
    future: [],
    selection: null,
    view: { x: 40, y: 20, zoom: 1.4 },
    activeBoard: firstBoard(initial),
    fileName: null,

    checkpoint() {
      set((s) => ({ past: [...s.past.slice(-HISTORY_LIMIT), s.project], future: [] }));
    },
    undo() {
      const { past, project, future } = get();
      if (!past.length) return;
      set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], selection: null });
    },
    redo() {
      const { past, project, future } = get();
      if (!future.length) return;
      set({ project: future[0], past: [...past, project], future: future.slice(1), selection: null });
    },
    setProject(project, fileName = null) {
      set({ project, past: [], future: [], selection: null, activeBoard: firstBoard(project), fileName });
    },
    newProject() {
      get().setProject({ version: 1, parts: [], wires: [], code: {} });
    },

    addPart(type, x, y) {
      const def = getDef(type)!;
      const id = uid(type.split('-')[0]);
      edit((p) => ({
        ...p,
        parts: [...p.parts, { id, type, x, y, rot: 0, props: defaultProps(def) }],
        code: def.board ? { ...p.code, [id]: def.board.defaultCode } : p.code,
      }));
      set((s) => ({ selection: { kind: 'part', id }, activeBoard: def.board && !s.activeBoard ? id : s.activeBoard }));
      return id;
    },
    movePart(id, x, y) {
      mapPart(id, (p) => (p.x === x && p.y === y ? p : { ...p, x, y }));
    },
    rotatePart(id) {
      get().checkpoint();
      mapPart(id, (p) => ({ ...p, rot: ((p.rot + 90) % 360) as Rotation }));
    },
    setProp(id, key, value, history = true) {
      if (history) get().checkpoint();
      mapPart(id, (p) => ({ ...p, props: { ...p.props, [key]: value } }));
    },
    addWire(from, to, points, color) {
      edit((p) => ({ ...p, wires: [...p.wires, { id: uid('w'), from, to, points, color }] }));
    },
    updateWire(id, patch) {
      edit((p) => ({ ...p, wires: p.wires.map((w) => (w.id === id ? { ...w, ...patch } : w)) }), false);
    },
    applyMove(parts, wires) {
      edit(
        (p) => ({
          ...p,
          parts: p.parts.map((x) => {
            const pos = parts.get(x.id);
            return pos && (pos.x !== x.x || pos.y !== x.y) ? { ...x, ...pos } : x;
          }),
          wires: p.wires.map((w) => {
            const pts = wires.get(w.id);
            return pts ? { ...w, points: pts } : w;
          }),
        }),
        false,
      );
    },
    setWireColor(id, color) {
      edit((p) => ({ ...p, wires: p.wires.map((w) => (w.id === id ? { ...w, color } : w)) }));
    },
    deleteSelection() {
      const sel = get().selection;
      if (!sel) return;
      if (sel.kind === 'wire') {
        edit((p) => ({ ...p, wires: p.wires.filter((w) => w.id !== sel.id) }));
      } else {
        edit((p) => {
          const code = { ...p.code };
          delete code[sel.id];
          return {
            ...p,
            parts: p.parts.filter((x) => x.id !== sel.id),
            wires: p.wires.filter((w: Wire) => w.from.part !== sel.id && w.to.part !== sel.id),
            code,
          };
        });
        if (get().activeBoard === sel.id) set({ activeBoard: firstBoard(get().project) });
      }
      set({ selection: null });
    },
    setCode(boardId, code) {
      edit((p) => ({ ...p, code: { ...p.code, [boardId]: code } }), false);
    },
    select(selection) {
      set({ selection });
      if (selection?.kind === 'part' && getDef(get().project.parts.find((p) => p.id === selection.id)?.type ?? '')?.board) {
        set({ activeBoard: selection.id });
      }
    },
    setView(view) {
      set({ view });
    },
    setActiveBoard(activeBoard) {
      set({ activeBoard });
    },
  };
});

// Autosave (debounced).
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s.project));
    } catch {
      /* storage unavailable */
    }
  }, 500);
});
