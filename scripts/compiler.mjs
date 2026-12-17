// Compiles an Arduino sketch with the bundled arduino-cli and returns Intel HEX
// (AVR) or a base64 flash image (RP2040 and other non-AVR cores). FQBNs of the form
// sdcc:<port>:<code size> are plain C programs for SDCC (8051, STM8).
// Used by the Vite dev server; the Tauri app does the same in Rust.
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const toolsDir = resolve(import.meta.dirname, '..', 'tools');
const exe = join(toolsDir, 'arduino-cli', process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli');
const cache = new Map();

export async function compileSketch(code, fqbn) {
  const key = createHash('sha256').update(fqbn + '\0' + code).digest('hex');
  if (cache.has(key)) return cache.get(key);
  if (fqbn.startsWith('sdcc:')) {
    const result = await compileSdcc(code, fqbn);
    if (result.ok) cache.set(key, result);
    return result;
  }
  const dir = await mkdtemp(join(tmpdir(), 'tinkerfox-'));
  try {
    const sketchDir = join(dir, 'sketch');
    const outDir = join(dir, 'out');
    await mkdir(sketchDir);
    await writeFile(join(sketchDir, 'sketch.ino'), code);
    const log = await new Promise((res) => {
      execFile(
        exe,
        // tinkerfox.zig.path: the WebAssembly toolchain for Tinker Fox's API-level boards (ESP32…).
        ['--config-file', join(toolsDir, 'arduino-cli.yaml'), 'compile', '--no-color', '-b', fqbn, '--jobs', process.env.TF_JOBS ?? '2', '--build-property', `tinkerfox.zig.path=${join(toolsDir, 'zig')}/`, '--output-dir', outDir, sketchDir],
        // cwd: on Windows arduino-cli preprocesses to `-o nul`, which zig writes as a real file named nul in the cwd.
        { cwd: dir, windowsHide: true, maxBuffer: 16 << 20 },
        (err, stdout, stderr) => res({ ok: !err, text: (stdout + stderr).replaceAll(sketchDir, 'sketch') }),
      );
    });
    const hexPath = join(outDir, 'sketch.ino.hex');
    const hasHex = await access(hexPath).then(() => true, () => false);
    const result = !log.ok
      ? { ok: false, log: log.text }
      : hasHex
        ? { ok: true, hex: await readFile(hexPath, 'utf8'), log: log.text }
        : { ok: true, bin: (await readFile(join(outDir, 'sketch.ino.bin'))).toString('base64'), log: log.text };
    if (result.ok) cache.set(key, result);
    return result;
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * SDCC: main.c → main.ihx for the port in the FQBN: sdcc:mcs51:<code size>:<internal RAM> (e.g. sdcc:mcs51:4096:128)
 * or sdcc:stm8:<code size>:<chip> (e.g. sdcc:stm8:8192:STM8S103, with Tinker Fox's stm8s.h beside the program).
 */
async function compileSdcc(code, fqbn) {
  const [, port, size, iram] = fqbn.split(':');
  const sdcc = join(toolsDir, 'sdcc', 'bin', process.platform === 'win32' ? 'sdcc.exe' : 'sdcc');
  const dir = await mkdtemp(join(tmpdir(), 'tinkerfox-'));
  try {
    await writeFile(join(dir, 'main.c'), code);
    if (port === 'stm8') await writeFile(join(dir, 'stm8s.h'), await readFile(join(toolsDir, '..', 'platform', 'tinkerfox-stm8', 'stm8s.h')));
    const args = [`-m${port}`, '--code-size', size ?? '8192', ...(port === 'mcs51' ? ['--iram-size', iram ?? '256'] : ['--out-fmt-ihx', '-I.', ...(iram ? [`-D${iram}`] : [])]), 'main.c'];
    const log = await new Promise((res) => {
      execFile(sdcc, args, { cwd: dir, windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout, stderr) => res({ ok: !err, text: (stdout + stderr).replaceAll(dir, '') }));
    });
    if (!log.ok) return { ok: false, log: log.text || 'sdcc failed' };
    return { ok: true, hex: await readFile(join(dir, 'main.ihx'), 'utf8'), log: log.text };
  } catch (e) {
    return { ok: false, log: `Could not run SDCC (${sdcc}): ${e.message}` };
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
