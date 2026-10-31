import { invoke, isTauri } from '../lib/platform';
import type { Firmware } from './mcu-api';

export interface CompileResult {
  ok: boolean;
  hex?: string;
  /** Base64 flash image for non-AVR cores. */
  bin?: string;
  log: string;
}

/** Turns a compile result into the simulator's firmware form. */
export function toFirmware(res: CompileResult): Firmware | null {
  if (res.hex) return { hex: res.hex };
  if (res.bin) return { bin: Uint8Array.from(atob(res.bin), (c) => c.charCodeAt(0)) };
  return null;
}

/** Compiles a sketch with arduino-cli (Tauri backend on desktop, dev server in a browser). */
export async function compile(code: string, fqbn: string): Promise<CompileResult> {
  if (isTauri) return invoke<CompileResult>('compile_sketch', { code, fqbn });
  const res = await fetch('/api/compile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, fqbn }),
  });
  if (!res.ok) return { ok: false, log: `Compile server error: HTTP ${res.status}` };
  return res.json();
}
