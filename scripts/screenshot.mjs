// Takes a real-time screenshot of the app with headless Edge/Chrome over the DevTools protocol.
// Usage: node scripts/screenshot.mjs <url> <out.png> [waitSeconds=6] [width=1500] [height=900]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, wait = '6', width = '1500', height = '900'] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node scripts/screenshot.mjs <url> <out.png> [waitSeconds] [width] [height]');
  process.exit(1);
}

if (typeof WebSocket === 'undefined') {
  console.error('This needs Node 22+, or Node 20 with: node --experimental-websocket scripts/screenshot.mjs …');
  process.exit(1);
}

const candidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const browser = candidates.find((p) => existsSync(p));
if (!browser) throw new Error('No Edge/Chrome found');

const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'tf-shot-'));
const proc = spawn(browser, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  `--window-size=${width},${height}`,
  '--no-first-run',
  'about:blank',
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {
    /* not up yet */
  }
}
if (!target) throw new Error('DevTools endpoint did not start');

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
// With TF_CONSOLE=1, console output and exceptions from the page and its workers are printed.
const showConsole = process.env.TF_CONSOLE === '1';
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (!showConsole) return;
  const where = msg.sessionId ? 'worker' : 'page';
  if (msg.method === 'Target.attachedToTarget') {
    const sessionId = msg.params.sessionId;
    for (const method of ['Runtime.enable', 'Runtime.runIfWaitingForDebugger'])
      ws.send(JSON.stringify({ id: ++id, method, sessionId }));
    ws.send(JSON.stringify({ id: ++id, method: 'Target.setAutoAttach', params: { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId }));
  }
  if (msg.method === 'Runtime.consoleAPICalled')
    console.log(`[${where} ${msg.params.type}]`, msg.params.args.map((a) => a.value ?? a.description).join(' '));
  if (msg.method === 'Runtime.exceptionThrown')
    console.log(`[${where} exception]`, msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });

if (showConsole) {
  await send('Runtime.enable');
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
}
await send('Emulation.setDeviceMetricsOverride', { width: +width, height: +height, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(parseFloat(wait) * 1000);
// TF_EVAL=<expression>: evaluated in the page after the wait, result printed.
if (process.env.TF_EVAL) {
  const res = await send('Runtime.evaluate', { expression: process.env.TF_EVAL, returnByValue: true, awaitPromise: true });
  console.log('eval:', JSON.stringify(res.result?.result?.value ?? res.result));
}
const targets = showConsole ? await send('Target.getTargets') : null;
if (targets) console.log('targets:', targets.result.targetInfos.map((t) => `${t.type}:${t.url.split('/').pop()}`).join(', '));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log(`saved ${out}`);
ws.close();
proc.kill();
await sleep(300);
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  /* profile still locked */
}
process.exit(0);
