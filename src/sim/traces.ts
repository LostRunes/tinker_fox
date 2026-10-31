import { create } from 'zustand';

/** One oscilloscope frame: per channel, [x (0–1), min, max] triplets. */
export interface Trace {
  window: number;
  triggered: boolean;
  channels: Float32Array[];
}

/** Oscilloscope traces by part id (kept apart from the main stores to avoid import cycles). */
export const useTraces = create<{ traces: Map<string, Trace> }>(() => ({ traces: new Map() }));

/** Latest published device views (display pixels etc.) by part id. */
export const useViews = create<{ views: Map<string, Record<string, unknown>> }>(() => ({ views: new Map() }));

/** Latest time-averaged part readings by part id, mirrored here so instruments can watch other parts. */
export const useReadings = create<{ states: Map<string, Record<string, number>> }>(() => ({ states: new Map() }));
