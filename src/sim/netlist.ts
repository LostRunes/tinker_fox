import { getDef } from '../parts';
import { pinWorld } from '../geometry';
import type { Project } from '../types';

export const pinKey = (part: string, pin: string) => `${part}:${pin}`;

export interface Netlist {
  /** Net id for every pin key. */
  net: Map<string, number>;
  /** Pin keys in each net. */
  members: Map<number, string[]>;
  ground: Set<number>;
}

/**
 * Groups every pin into nets. Pins join when they are wired together, sit on the
 * same spot (a leg pushed into a breadboard hole), or are linked inside a part.
 */
export function buildNetlist(project: Project): Netlist {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = k;
    while (c !== r) {
      const next = parent.get(c)!;
      parent.set(c, r);
      c = next;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    if (!parent.has(a) || !parent.has(b)) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const groundKeys: string[] = [];
  const byPosition = new Map<string, string>();
  for (const part of project.parts) {
    const def = getDef(part.type);
    if (!def) continue;
    for (const pin of def.pins) {
      const key = pinKey(part.id, pin.id);
      parent.set(key, key);
      if (pin.ground) groundKeys.push(key);
      const [x, y] = pinWorld(part, def, pin);
      const pos = `${Math.round(x)},${Math.round(y)}`;
      const other = byPosition.get(pos);
      if (other) union(key, other);
      else byPosition.set(pos, key);
    }
    for (const group of [...(def.internal ?? []), ...(def.connections?.(part) ?? [])]) {
      for (let i = 1; i < group.length; i++) union(pinKey(part.id, group[0]), pinKey(part.id, group[i]));
    }
  }
  for (const w of project.wires) union(pinKey(w.from.part, w.from.pin), pinKey(w.to.part, w.to.pin));

  const ids = new Map<string, number>();
  const net = new Map<string, number>();
  const members = new Map<number, string[]>();
  for (const key of parent.keys()) {
    const root = find(key);
    let id = ids.get(root);
    if (id === undefined) {
      id = ids.size;
      ids.set(root, id);
      members.set(id, []);
    }
    net.set(key, id);
    members.get(id)!.push(key);
  }
  const ground = new Set(groundKeys.map((k) => net.get(k)!));
  return { net, members, ground };
}
