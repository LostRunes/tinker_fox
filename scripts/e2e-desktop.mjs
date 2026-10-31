// End-to-end check of the packaged desktop app: launches the release build with the WebView's DevTools port
// open, then drives it through window.__tinkerfox — loads examples, runs them, reads the Serial Monitor —
// and checks file save/open through the Tauri commands.
// Usage: node scripts/e2e-desktop.mjs [path-to-exe]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// An http(s) URL instead checks the web build in headless Edge (e.g. `npx vite preview`).
const exe = process.argv[2] ?? 'src-tauri/target/release/tinker-fox.exe';
const web = /^https?:/.test(exe);
if (!web && !existsSync(exe)) throw new Error(`no app at ${exe}`);
const port = 9400 + Math.floor(Math.random() * 400);
const data = mkdtempSync(join(tmpdir(), 'tf-e2e-'));
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const app = web
  ? spawn(edge, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${data}`, '--no-first-run', exe], { stdio: 'ignore' })
  : spawn(exe, [], {
      env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, WEBVIEW2_USER_DATA_FOLDER: data },
      stdio: 'ignore',
    });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  — ${detail}`}`);
};

let target;
for (let i = 0; i < 100 && !target; i++) {
  await sleep(300);
  try {
    target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  } catch {
    /* starting */
  }
}
if (!target) throw new Error('the app did not open a DevTools endpoint');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
ws.send(JSON.stringify({ id: 900001, method: 'Runtime.enable' }));
ws.send(JSON.stringify({ id: 900002, method: 'Target.setAutoAttach', params: { autoAttach: true, waitForDebuggerOnStart: false, flatten: true } }));
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  // Flat sessions: events from workers (and workers they start) carry a sessionId.
  if (m.sessionId && m.method === 'Runtime.exceptionThrown') errors.push('[worker] ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  if (m.sessionId && m.method === 'Runtime.consoleAPICalled') errors.push('[worker ' + m.params.type + '] ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Target.attachedToTarget') {
    const sessionId = m.params.sessionId;
    errors.push('[attached] ' + m.params.targetInfo.type + ' ' + m.params.targetInfo.url);
    for (const [method, params] of [['Runtime.enable', {}], ['Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }], ['Runtime.runIfWaitingForDebugger', {}]])
      ws.send(JSON.stringify({ id: ++id, method, params, sessionId }));
  }
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
/** Evaluates an expression in the app (awaiting promises) and returns its JSON value. */
async function evaluate(expression) {
  const msg = await new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  if (msg.result?.exceptionDetails) throw new Error(msg.result.exceptionDetails.exception?.description ?? 'exception');
  return msg.result?.result?.value;
}
const waitFor = async (expr, seconds) => {
  for (let i = 0; i < seconds * 4; i++) {
    if (await evaluate(expr).catch(() => false)) return true;
    await sleep(250);
  }
  return false;
};

try {
  check('App starts and exposes its handle', await waitFor('!!window.__tinkerfox', 30));
  console.log('environment:', JSON.stringify(await evaluate('({ isolated: self.crossOriginIsolated, sab: typeof SharedArrayBuffer, jspi: typeof WebAssembly.Suspending, origin: location.origin })')));

  /** Loads an example, runs it, and returns the board's Serial Monitor text after `seconds`. */
  async function runExample(example, board, seconds, until) {
    await evaluate(`(async () => { const t = window.__tinkerfox; t.stop(); t.loadExample(${JSON.stringify(example)}); await t.start(); return true; })()`);
    const ok = await waitFor(`(() => { const s = window.__tinkerfox.useSim.getState(); return ${until ? `new RegExp(${JSON.stringify(until)}).test(s.serial[${JSON.stringify(board)}] ?? '')` : 's.running'}; })()`, seconds);
    const state = await evaluate(`(() => { const s = window.__tinkerfox.useSim.getState(); return { serial: s.serial[${JSON.stringify(board)}] ?? '', log: s.log, error: s.logError, running: s.running }; })()`);
    if (!ok && process.env.TF_E2E_DEBUG) {
      console.log(JSON.stringify(state).slice(-600));
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      console.log('targets:', list.map((t) => `${t.type}:${t.url.split('/').pop()}`).join(', '));
      console.log('errors:', JSON.stringify(errors.slice(-25)));
    }
    return { ok, ...state };
  }

  let r = await runExample('pwm-rc', 'uno', 120, '\\d+\\s*\\n\\d+');
  check('Uno: compiles with the bundled toolchain and prints', r.ok, `log: ${r.log.slice(-300)} serial: ${r.serial.slice(-100)}`);

  r = await runExample('stm8-pwm', 'b', 120, 'knob \\d+');
  check('STM8: SDCC compile and run', r.ok, `log: ${r.log.slice(-300)} serial: ${r.serial.slice(-100)}`);

  // A Raspberry Pi Pico (arduino-pico core, its own ARM toolchain).
  await evaluate(`(async () => { const t = window.__tinkerfox; t.stop(); t.useStore.getState().setProject({ version: 1, parts: [{ id: 'pico', type: 'rpi-pico', x: 0, y: 0, rot: 0, props: {} }], wires: [], code: {} }); await t.start(); return true; })()`);
  const picoOk = await waitFor(`/Hello from the Pico/.test(window.__tinkerfox.useSim.getState().serial.pico ?? '')`, 300);
  const picoLog = await evaluate('window.__tinkerfox.useSim.getState().log');
  check('Pico: arduino-pico compiles and runs', picoOk, `log: ${String(picoLog).slice(-400)}`);

  r = await runExample('esp32-web', 'esp', 300, 'http://127\\.0\\.0\\.1:\\d+');
  check('ESP32: compiles to WebAssembly and starts its web server through the app bridge', r.ok, `log: ${r.log.slice(-300)} serial: ${r.serial.slice(-200)}`);
  const url = r.serial.match(/http:\/\/127\.0\.0\.1:\d+\/?/)?.[0];
  if (url) {
    let page = '';
    for (let i = 0; i < 20 && !page; i++) {
      page = await fetch(url).then((x) => x.text(), () => '');
      if (!page) await sleep(500);
    }
    check('ESP32: its web page answers from this computer', page.length > 0, 'no response');
  }

  r = await runExample('rpi-button', 'pi', 120, '\\S');
  check('Raspberry Pi: Python runs (Pyodide shipped with the app)', r.ok && !/Traceback/.test(r.serial), `serial: ${r.serial.slice(-300)}`);
  await evaluate('window.__tinkerfox.stop()');

  if (web) console.log('(web run: the desktop file commands are skipped)');
  else {
    const file = join(data, 'project.json').replace(/\\/g, '/');
    const saved = await evaluate(`window.__TAURI_INTERNALS__.invoke('write_text_file', { path: ${JSON.stringify(file)}, contents: JSON.stringify(window.__tinkerfox.useStore.getState().project) }).then(() => true, (e) => String(e))`);
    const back = await evaluate(`window.__TAURI_INTERNALS__.invoke('read_text_file', { path: ${JSON.stringify(file)} }).then((t) => JSON.parse(t).parts.length, (e) => String(e))`);
    check('Project save and open', saved === true && typeof back === 'number' && back > 0, `saved ${saved}, read ${back}`);
  }
} finally {
  ws.close();
  app.kill();
  await sleep(500);
  rmSync(data, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} end-to-end check(s) failed` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
