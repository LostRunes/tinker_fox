import type { ComponentDef, PinDef } from './parts/types';
import type { PartInstance } from './types';

export const GRID = 10;
export const snap = (v: number, step = GRID) => Math.round(v / step) * step;

/** Rotation pivot: a grid point near the part's centre, so rotated pins stay on the grid. */
export function pivot(def: ComponentDef): [number, number] {
  return [snap(def.width / 2), snap(def.height / 2)];
}

export function partTransform(part: PartInstance, def: ComponentDef) {
  const [cx, cy] = pivot(def);
  return `translate(${part.x} ${part.y}) rotate(${part.rot} ${cx} ${cy})`;
}

export function localToWorld(part: PartInstance, def: ComponentDef, x: number, y: number): [number, number] {
  const [cx, cy] = pivot(def);
  const dx = x - cx;
  const dy = y - cy;
  let rx = dx;
  let ry = dy;
  if (part.rot === 90) [rx, ry] = [-dy, dx];
  else if (part.rot === 180) [rx, ry] = [-dx, -dy];
  else if (part.rot === 270) [rx, ry] = [dy, -dx];
  return [part.x + cx + rx, part.y + cy + ry];
}

export function pinWorld(part: PartInstance, def: ComponentDef, pin: PinDef) {
  return localToWorld(part, def, pin.x, pin.y);
}

/** World-space bounding box of a part. */
export function partBounds(part: PartInstance, def: ComponentDef) {
  const corners = [
    localToWorld(part, def, 0, 0),
    localToWorld(part, def, def.width, def.height),
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.abs(xs[1] - xs[0]), h: Math.abs(ys[1] - ys[0]) };
}
