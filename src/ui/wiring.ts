// Wiring logic behind the canvas, kept free of React and the DOM so it can be tested: picking pins, what moves
// with a part, how wires follow a move, and editing bend points.
import { getDef } from '../parts';
import type { ComponentDef } from '../parts/types';
import { partBounds, pinWorld, snap } from '../geometry';
import type { PartInstance, PinRef, Project, Wire } from '../types';

export type Point = [number, number];

export interface PinHit {
  ref: PinRef;
  x: number;
  y: number;
  label: string;
  /** The pin belongs to a base-layer part (a breadboard hole). */
  base: boolean;
}

/** Spatial index of every pin, bucketed on the 10-unit grid; returns the nearest pin within a radius. */
export function buildPinIndex(parts: PartInstance[]) {
  const buckets = new Map<string, PinHit[]>();
  for (const part of parts) {
    const def = getDef(part.type);
    if (!def) continue;
    for (const pin of def.pins) {
      const [x, y] = pinWorld(part, def, pin);
      const key = `${Math.round(x / 10)},${Math.round(y / 10)}`;
      const hit: PinHit = {
        ref: { part: part.id, pin: pin.id },
        x,
        y,
        label: `${def.name} · ${pin.label ?? pin.id}`,
        base: def.layer === 'base',
      };
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = []));
      b.push(hit);
    }
  }
  return (wx: number, wy: number, radius: number): PinHit | null => {
    let best: PinHit | null = null;
    let bestD = radius * radius;
    const cx = Math.round(wx / 10);
    const cy = Math.round(wy / 10);
    const reach = Math.ceil(radius / 10);
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (const h of buckets.get(`${cx + dx},${cy + dy}`) ?? []) {
          const d = (h.x - wx) ** 2 + (h.y - wy) ** 2;
          // A leg sitting in a breadboard hole wins over the hole, so wires follow the part.
          if (d < bestD - 0.01 || (Math.abs(d - bestD) < 0.01 && !h.base && best?.base)) {
            best = h;
            bestD = d;
          }
        }
      }
    }
    return best;
  };
}

const pinMaps = new WeakMap<ComponentDef, Map<string, ComponentDef['pins'][number]>>();
export function findPinDef(def: ComponentDef, id: string) {
  let map = pinMaps.get(def);
  if (!map) pinMaps.set(def, (map = new Map(def.pins.map((p) => [p.id, p]))));
  return map.get(id);
}

export function pinPosition(partsById: Map<string, PartInstance>, ref: PinRef): Point | null {
  const part = partsById.get(ref.part);
  const def = part && getDef(part.type);
  const pin = def && findPinDef(def, ref.pin);
  return part && def && pin ? pinWorld(part, def, pin) : null;
}

/** Parts whose legs sit in the holes of `board` (they move with it). */
export function mountedOn(project: Project, board: PartInstance): string[] {
  const def = getDef(board.type)!;
  const holes = new Set(def.pins.map((p) => pinWorld(board, def, p).map(Math.round).join(',')));
  return project.parts
    .filter((p) => p.id !== board.id && getDef(p.type)?.layer !== 'base')
    .filter((p) => {
      const d = getDef(p.type);
      return d?.pins.some((pin) => holes.has(pinWorld(p, d, pin).map(Math.round).join(',')));
    })
    .map((p) => p.id);
}

/** What a drag of one part takes along: the parts (a breadboard brings what's plugged in) and the wires. */
export interface MovePlan {
  orig: Map<string, { x: number; y: number }>;
  /** 'all': both ends move, the whole wire shifts; 'from' / 'to': one end moves. */
  wires: { id: string; mode: 'all' | 'from' | 'to'; points: Point[] }[];
}

export function planMove(project: Project, id: string): MovePlan {
  const byId = new Map(project.parts.map((p) => [p.id, p]));
  const part = byId.get(id)!;
  const ids = getDef(part.type)?.layer === 'base' ? [id, ...mountedOn(project, part)] : [id];
  const set = new Set(ids);
  const orig = new Map(ids.map((pid) => [pid, { x: byId.get(pid)!.x, y: byId.get(pid)!.y }]));
  const wires = project.wires
    .filter((w) => set.has(w.from.part) || set.has(w.to.part))
    .map((w) => ({
      id: w.id,
      mode: (set.has(w.from.part) && set.has(w.to.part) ? 'all' : set.has(w.from.part) ? 'from' : 'to') as 'all' | 'from' | 'to',
      points: w.points.map((p) => [...p] as Point),
    }));
  return { orig, wires };
}

/** Part positions and wire bend points after moving by (dx, dy). */
export function movedBy(plan: MovePlan, dx: number, dy: number) {
  const parts = new Map([...plan.orig].map(([id, p]) => [id, { x: p.x + dx, y: p.y + dy }]));
  const wires = new Map<string, Point[]>();
  for (const wire of plan.wires) {
    const pts = wire.points.map((p) => [...p] as Point);
    // Both ends moving: translate the whole wire. One end: drag the nearest bend with it.
    if (wire.mode === 'all') pts.forEach((p) => ((p[0] += dx), (p[1] += dy)));
    else if (pts.length) {
      const p = wire.mode === 'from' ? pts[0] : pts[pts.length - 1];
      p[0] += dx;
      p[1] += dy;
    }
    wires.set(wire.id, pts);
  }
  return { parts, wires };
}

/** A bend point dragged to `to` (on the 5-unit grid). */
export function moveBend(points: Point[], index: number, to: Point): Point[] {
  return points.map((p, i) => (i === index ? ([snap(to[0], 5), snap(to[1], 5)] as Point) : p));
}

/** Bend points with a new bend at `at`, in the segment of the wire closest to it. */
export function insertBend(wire: Wire, from: Point, to: Point, at: Point): Point[] {
  const all = [from, ...wire.points, to];
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < all.length - 1; i++) {
    const dist = segmentDistance(at, all[i], all[i + 1]);
    if (dist < bestD) {
      bestD = dist;
      best = i;
    }
  }
  const points = [...wire.points];
  points.splice(best, 0, [snap(at[0], 5), snap(at[1], 5)]);
  return points;
}

export function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Unit vector a pin leaves its part in: out of the nearest edge (rotated with the part); none for breadboard
 *  holes and pins in the middle of a part. */
export function pinExit(part: PartInstance, def: ComponentDef, pinId: string): Point {
  const pin = findPinDef(def, pinId);
  if (!pin || def.layer === 'base') return [0, 0];
  const edges: [number, Point][] = [
    [pin.y, [0, -1]],
    [def.height - pin.y, [0, 1]],
    [pin.x, [-1, 0]],
    [def.width - pin.x, [1, 0]],
  ];
  const [dist, [dx, dy]] = edges.reduce((a, b) => (b[0] < a[0] ? b : a));
  if (dist > 12) return [0, 0];
  if (part.rot === 90) return [-dy, dx];
  if (part.rot === 180) return [-dx, -dy];
  if (part.rot === 270) return [dy, -dx];
  return [dx, dy];
}

/** Bend points for a tidy right-angled wire: straight out of each pin, then a single corner between them. */
/** `lane` spaces detours apart, so wires going around the drawing don't lie on top of each other. */
export function orthogonalRoute(parts: PartInstance[], wire: Pick<Wire, 'from' | 'to'>, lane = 0, stub = 15): Point[] {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const a = pinPosition(byId, wire.from);
  const b = pinPosition(byId, wire.to);
  if (!a || !b) return [];
  const pa = byId.get(wire.from.part)!;
  const pb = byId.get(wire.to.part)!;
  const ea = pinExit(pa, getDef(pa.type)!, wire.from.pin);
  const eb = pinExit(pb, getDef(pb.type)!, wire.to.pin);
  // Stubs stay exactly in line with their pins (pins needn't sit on the grid).
  const a1: Point = [a[0] + ea[0] * stub, a[1] + ea[1] * stub];
  const b1: Point = [b[0] + eb[0] * stub, b[1] + eb[1] * stub];
  // Of the two corners, take the one whose path crosses fewer parts; on a tie, leave a vertically exiting
  // pin vertically (and a horizontal one horizontally).
  const boxes = parts
    .filter((p) => getDef(p.type)?.layer !== 'base')
    .map((p) => partBounds(p, getDef(p.type)!))
    .map((r) => ({ x0: r.x + 3, y0: r.y + 3, x1: r.x + r.w - 3, y1: r.y + r.h - 3 }));
  const crossings = (path: Point[]) => {
    let n = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const [p, q] = [path[i], path[i + 1]];
      const [x0, x1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
      const [y0, y1] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
      for (const r of boxes) if (x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0) n++;
    }
    return n;
  };
  const vertical = ea[1] !== 0 || (ea[0] === 0 && eb[0] !== 0);
  const preferred: Point[] = [vertical ? [a1[0], b1[1]] : [b1[0], a1[1]]];
  const candidates: Point[][] = [preferred, [vertical ? [b1[0], a1[1]] : [a1[0], b1[1]]]];
  // Detours around the whole drawing, on each side, for ends that face away from each other.
  if (boxes.length) {
    const gap = (lane % 8) * 10;
    const top = Math.min(...boxes.map((r) => r.y0), a1[1], b1[1]) - 20 - gap;
    const bottom = Math.max(...boxes.map((r) => r.y1), a1[1], b1[1]) + 20 + gap;
    const left = Math.min(...boxes.map((r) => r.x0), a1[0], b1[0]) - 20 - gap;
    const right = Math.max(...boxes.map((r) => r.x1), a1[0], b1[0]) + 20 + gap;
    for (const y of [top, bottom].map((v) => snap(v, 5))) candidates.push([[a1[0], y], [b1[0], y]]);
    for (const x of [left, right].map((v) => snap(v, 5))) candidates.push([[x, a1[1]], [x, b1[1]]]);
  }
  const length = (path: Point[]) => path.slice(1).reduce((n, p, i) => n + Math.abs(p[0] - path[i][0]) + Math.abs(p[1] - path[i][1]), 0);
  const score = (mid: Point[]) => {
    const path = [a1, ...mid, b1];
    return crossings(path) * 1e6 + length(path) + (mid === preferred ? 0 : 1);
  };
  const mid = candidates.reduce((best, c) => (score(c) < score(best) ? c : best));
  const pts: Point[] = [];
  for (const p of [a1, ...mid, b1]) {
    const last = pts[pts.length - 1] ?? a;
    if (p[0] !== last[0] || p[1] !== last[1]) pts.push(p);
  }
  // Drop bends in the middle of a straight run.
  const all = [a, ...pts, b];
  return pts.filter((p, i) => {
    const prev = all[i];
    const next = all[i + 2];
    return !((prev[0] === p[0] && p[0] === next[0]) || (prev[1] === p[1] && p[1] === next[1]));
  });
}
