// Sketch worker for Python programs (Raspberry Pi boards): runs the program in Pyodide (CPython
// compiled to WebAssembly) on the shared runtime (runtime.ts). print()/input() are the Pi's
// terminal, shown in the Serial Monitor; GPIO, I²C, SPI and UART go through RPi.GPIO, gpiozero,
// smbus2, spidev and pyserial (py-lib.ts).
import { loadPyodide, version as pyodideVersion } from 'pyodide';
import { PY_LIB, PY_PRELUDE } from './py-lib';
import { PY_BLINKA } from './py-blinka';
import { PY_NETWORK } from './py-network';
import { PY_PAHO } from './py-paho';
import { type RuntimeStart, createRuntime, onStart } from './runtime';

interface Start extends RuntimeStart {
  python: string;
  /** The board ("rpi", "pyboard", "pico"…), as the module _tfboard.name. */
  board?: string;
}

/** Python bytes / bytearray / lists arrive as proxies; turn them into a Uint8Array. */
function toBytes(x: unknown): Uint8Array {
  if (x instanceof Uint8Array) return x;
  const proxy = x as { toJs?: () => unknown; destroy?: () => void } | null;
  if (proxy?.toJs) {
    const v = proxy.toJs();
    proxy.destroy?.();
    return v instanceof Uint8Array ? v.slice() : Uint8Array.from(v as ArrayLike<number>);
  }
  return Uint8Array.from((x as ArrayLike<number>) ?? []);
}

declare const process: { getBuiltinModule?: (id: string) => unknown } | undefined;
const inNode = typeof process !== 'undefined' && !!process.getBuiltinModule;

async function run(start: Start) {
  const rt = createRuntime(start);
  const encoder = new TextEncoder();
  const indexURL = inNode ? undefined : `${self.location.origin}${import.meta.env?.DEV ? '/node_modules/pyodide/' : '/pyodide/'}`;
  // Packages beyond the standard library (numpy…) come from Pyodide's repository when a program imports them;
  // under Node they are cached in tools/pyodide-packages.
  const py = await loadPyodide({
    ...(indexURL ? { indexURL } : {}),
    packageBaseUrl: `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/`,
    ...(inNode ? { packageCacheDir: 'tools/pyodide-packages' } : {}),
  });

  // The terminal: stdout/stderr to the Serial Monitor, stdin from it (line by line).
  const toTerminal = { write: (buf: Uint8Array) => (rt.serialWrite(0, buf.slice()), buf.length) };
  py.setStdout(toTerminal);
  py.setStderr(toTerminal);
  py.setStdin({
    stdin: () => {
      let line = '';
      for (;;) {
        const b = rt.serialRead(0);
        if (b < 0) {
          rt.sleepUs(1000);
          continue;
        }
        // Echo the typed line, as a terminal would.
        if (b === 10) {
          rt.serialWrite(0, encoder.encode(`${line}\n`));
          return `${line}\n`;
        }
        if (b !== 13) line += String.fromCharCode(b);
      }
    },
  });

  py.registerJsModule('_tfboard', { name: start.board ?? 'rpi' });
  py.registerJsModule('_tfhal', {
    pinMode: (pin: number, mode: number) => rt.pinMode(pin, mode),
    digitalWrite: (pin: number, high: number) => rt.digitalWrite(pin, high),
    digitalRead: (pin: number) => rt.digitalRead(pin),
    analogReadMv: (pin: number) => rt.analogReadMv(pin),
    pwm: (pin: number, hz: number, duty: number) => rt.pwm(pin, hz, duty),
    dacWriteMv: (pin: number, mv: number) => rt.dacWriteMv(pin, mv),
    attachInterrupt: (pin: number, mode: number) => rt.attachInterrupt(pin, mode),
    now: () => rt.now(),
    sleepUs: (us: number) => rt.sleepUs(us),
    serialWrite: (port: number, data: unknown) => rt.serialWrite(port, toBytes(data)),
    serialAvailable: (port: number) => rt.serialAvailable(port),
    serialRead: (port: number, peek: boolean) => rt.serialRead(port, peek),
    i2cWrite: (bus: number, addr: number, data: unknown, stop: boolean) => rt.i2cWrite(bus, addr, toBytes(data), stop),
    i2cRead: (bus: number, addr: number, len: number, stop: boolean) => rt.i2cRead(bus, addr, len, stop),
    cameraProbe: () => rt.cameraProbe(-1, -1),
    displaySize: (link: number) => {
      const s = rt.displaySize(link);
      return s ? s[0] * 65536 + s[1] : -1;
    },
    displayDraw: (link: number, json: string) => rt.displayDraw(link, json),
    displayEvents: (link: number) => rt.displayEvents(link),
    cameraCapture: (w: number, h: number, format: number, quality: number, flags: number, brightness: number) => rt.cameraCapture(-1, -1, w, h, format, quality, flags, brightness),
    spiBegin: (hz: number) => rt.spiBegin(hz),
    spiTransfer: (bus: number, data: unknown) => {
      const buf = toBytes(data);
      rt.spiTransfer(bus, buf);
      return buf;
    },
    // Sockets (MicroPython's network / socket on the Pico W): the same network worker as the ESP32 core.
    netConnect: (sock: number, host: string, port: number, tls: boolean) => rt.netConnect(sock, host, port, tls),
    netState: (sock: number) => rt.netState(sock),
    netAvailable: (sock: number) => rt.netAvailable(sock),
    netRead: (sock: number, len: number, peek: boolean) => rt.netRead(sock, len, peek),
    netSend: (sock: number, data: unknown) => rt.netSend(sock, toBytes(data)),
    netClose: (sock: number) => rt.netClose(sock),
    netListen: (listener: number, port: number) => rt.netListen(listener, port),
    netAccept: (listener: number) => rt.netAccept(listener),
    netUdp: (sock: number, port: number) => rt.netUdp(sock, port),
    netSendTo: (sock: number, host: string, port: number, data: unknown) => rt.netSendTo(sock, host, port, toBytes(data)),
  });

  const lib = '/home/pyodide/tinkerfox';
  const libs = { ...PY_LIB, ...PY_BLINKA, ...PY_NETWORK, ...PY_PAHO };
  for (const [path, source] of Object.entries(libs)) {
    const full = `${lib}/${path}`;
    py.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    py.FS.writeFile(full, source);
  }
  py.runPython(`import sys; sys.path.insert(0, ${JSON.stringify(lib)})`);
  py.runPython(PY_PRELUDE);

  // Packages the program imports that neither the standard library nor the simulator's own modules provide.
  // requests, socket and ssl stay the simulator's (they reach the circuit's network).
  const ours = new Set([...Object.keys(libs).map((p) => p.split('/')[0].replace(/\.py$/, '')), 'requests', 'socket', 'ssl']);
  const byImport = new Map<string, string>();
  for (const [name, pkg] of Object.entries(py.lockfile.packages)) for (const imp of pkg.imports ?? []) byImport.set(imp, name);
  let wanted: string[] = [];
  let loadError = '';
  try {
    const found = py.pyodide_py.code.find_imports(start.python);
    const imports = found.toJs() as string[];
    found.destroy();
    const modules = imports.filter((i) => !ours.has(i) && byImport.has(i));
    wanted = [...new Set(modules.map((i) => byImport.get(i)!))];
    if (wanted.length) {
      await py.loadPackage(wanted, { messageCallback: () => {}, errorCallback: (m: string) => (loadError ||= m) });
      // Importing takes a while (numpy ~1 s); do it while the board boots so the program starts promptly.
      if (!loadError) py.runPython(modules.map((m) => `import ${m}`).join('; '));
    }
  } catch (e) {
    loadError ||= e instanceof Error ? e.message : String(e);
  }
  const dispatch = py.globals.get('_tf_dispatch') as (pin: number) => void;
  rt.setHandlers(
    (pin) => dispatch(pin),
    () => {},
  );

  rt.begin();
  if (wanted.length)
    rt.log(loadError ? `Couldn't load ${wanted.join(', ')} (the first use needs the internet): ${loadError}` : `Loaded ${wanted.join(', ')}`);
  try {
    py.runPython(start.python, { filename: 'main.py' });
    rt.serialWrite(0, encoder.encode('\n'));
    rt.log('Program finished');
  } catch (e) {
    // Python errors carry the traceback; show it in the terminal as python3 would.
    rt.serialWrite(0, encoder.encode(`\n${e instanceof Error ? e.message : String(e)}\n`));
    rt.log('Program stopped with an error');
  }
  rt.finish();
}

onStart(run);
