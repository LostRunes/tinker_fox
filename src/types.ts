export type Rotation = 0 | 90 | 180 | 270;

export interface PartInstance {
  id: string;
  type: string;
  x: number;
  y: number;
  rot: Rotation;
  props: Record<string, any>;
}

export interface PinRef {
  part: string;
  pin: string;
}

export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
  /** Bend points in world coordinates, between `from` and `to`. */
  points: [number, number][];
  color: string;
}

export interface Project {
  version: 1;
  parts: PartInstance[];
  wires: Wire[];
  /** Sketch source keyed by board part id. */
  code: Record<string, string>;
}

export type Selection = { kind: 'part' | 'wire'; id: string } | null;
