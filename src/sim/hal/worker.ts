// Sketch worker for WebAssembly sketches (ESP32, ESP8266…): instantiates the sketch and maps its
// tf_hal.h imports (pointers into wasm memory) onto the shared runtime (runtime.ts).
import { type RuntimeStart, createRuntime, onStart } from './runtime';

interface Start extends RuntimeStart {
  wasm: Uint8Array<ArrayBuffer>;
}

class ExitError extends Error {}
/** Thrown out of the sketch to reboot the chip (deep-sleep wake-up, esp_restart). */
class RestartError extends Error {}

/** What survives a reboot: RTC memory (RTC_DATA_ATTR variables), and why the chip restarted. */
interface Persist {
  rtc: Uint8Array | null;
  /** esp_sleep_wakeup_cause_t */
  cause: number;
  /** esp_reset_reason_t */
  reason: number;
}
const WAKE = { UNDEFINED: 0, EXT0: 2, EXT1: 3, TIMER: 4 };
const RESET = { POWERON: 1, SW: 3, DEEPSLEEP: 8 };

/** JS Promise Integration: lets a FreeRTOS task's WebAssembly stack be suspended and resumed later. */
type Jspi = {
  Suspending: new (fn: (...a: number[]) => unknown) => WebAssembly.ImportValue;
  promising: <F extends (...a: never[]) => unknown>(fn: F) => (...a: Parameters<F>) => Promise<unknown>;
};
const jspi = typeof (WebAssembly as unknown as Partial<Jspi>).Suspending === 'function' ? (WebAssembly as unknown as Jspi) : null;

/** One FreeRTOS task: its saved stack pointer, wake-up time and the resolver that continues it. */
interface Task {
  id: number;
  tcb: number;
  prio: number;
  sp: number;
  wake: number;
  started: boolean;
  suspended: boolean;
  resume: ((v: number) => void) | null;
  /** When it last got the CPU (round robin among equal priorities). */
  turn: number;
}
/** FreeRTOS's tick: an equal-priority task that hasn't waited for this long gives way. */
const SLICE = 1e-3;

async function run(start: Start) {
  const rt = createRuntime(start);
  const module = new WebAssembly.Module(start.wasm);
  const persist: Persist = { rtc: null, cause: WAKE.UNDEFINED, reason: RESET.POWERON };
  rt.begin();
  // Each pass is one boot of the chip; deep sleep and esp_restart() start the sketch again from setup().
  while ((await boot(rt, module, persist)) === 'restart') rt.resetPeripherals();
  rt.finish();
}

/** Instantiates the sketch and runs it until it ends ('done') or reboots ('restart'). */
function boot(rt: ReturnType<typeof createRuntime>, module: WebAssembly.Module, persist: Persist): Promise<'done' | 'restart'> {
  const decoder = new TextDecoder();
  let memory: WebAssembly.Memory;
  const mem = () => new Uint8Array(memory.buffer);
  let lastFrame: Uint8Array = new Uint8Array(0);
  const view = (ptr: number, len: number) => mem().subarray(ptr, ptr + len);

  const tf: Record<string, (...a: number[]) => number | void> = {
    pin_mode: (pin, mode) => rt.pinMode(pin, mode),
    digital_write: (pin, high) => rt.digitalWrite(pin, high),
    gpio_write: (pin, high) => rt.digitalWrite(pin, high),
    gpio_direction: (pin, output) => rt.gpioDirection(pin, output),
    digital_read: (pin) => rt.digitalRead(pin),
    analog_read_mv: (pin) => rt.analogReadMv(pin),
    pwm: (pin, hz, duty) => rt.pwm(pin, hz, duty),
    rmt_write: (pin, ptr, count, tickNs) => rt.rmtWrite(pin, new Uint32Array(mem().slice(ptr, ptr + count * 4).buffer), tickNs),
    neopixel_show: (pin, ptr, len, khz) => rt.neopixelShow(pin, view(ptr, len), khz || 800),
    timer_alarm: (id, periodUs, reload) => rt.timerAlarm(id, periodUs, reload),
    dac_write_mv: (pin, mv) => rt.dacWriteMv(pin, mv),
    tone: (pin, hz, ms) => rt.tone(pin, hz, ms),
    attach_interrupt: (pin, mode) => rt.attachInterrupt(pin, mode),
    micros: () => rt.micros(),
    sleep_us: (us, mayYield) => sleep(us, !!mayYield),
    task_create: (tcb, stackTop, prio) => taskCreate(tcb, stackTop, prio),
    task_current: () => current.id,
    task_priority: (id, prio) => {
      const t = tasks.get(id);
      if (t) t.prio = prio;
    },
    serial_begin: () => {},
    serial_write: (port, ptr, len) => rt.serialWrite(port, view(ptr, len).slice()),
    serial_available: (port) => rt.serialAvailable(port),
    serial_read: (port, peek) => rt.serialRead(port, !!peek),
    i2c_begin: (_bus, _sda, _scl, hz) => rt.i2cBegin(hz),
    i2c_write: (bus, addr, ptr, len, stop) => rt.i2cWrite(bus, addr, view(ptr, len).slice(), !!stop),
    i2c_read(bus, addr, ptr, len, stop) {
      const got = rt.i2cRead(bus, addr, len, !!stop);
      mem().set(got, ptr);
      return got.length;
    },
    spi_begin: (_bus, _sck, _miso, _mosi, hz) => rt.spiBegin(hz),
    spi_transfer(bus, ptr, len) {
      const data = view(ptr, len).slice();
      rt.spiTransfer(bus, data);
      mem().set(data, ptr);
    },
    i2s_write: (port, ptr, frames, ch, rate, bck, ws, sd) => rt.i2sWrite(port, new Int16Array(mem().slice(ptr, ptr + frames * ch * 2).buffer), frames, ch, rate, bck, ws, sd),
    ble_scan(ptr, max, ms) {
      const got = rt.bleScan(ms).subarray(0, max);
      mem().set(got, ptr);
      return got.length;
    },
    cam_probe: (sda, scl) => rt.cameraProbe(sda, scl),
    cam_capture(sda, scl, w, h, format, quality, flags, brightness) {
      lastFrame = rt.cameraCapture(sda, scl, w, h, format, quality, flags, brightness);
      return lastFrame.length;
    },
    cam_copy(ptr, len) {
      mem().set(lastFrame.subarray(0, len), ptr);
    },
    i2s_read(port, ptr, frames, ch, rate, bck, ws, sd) {
      const got = rt.i2sRead(port, frames, ch, rate, bck, ws, sd);
      mem().set(new Uint8Array(got.buffer), ptr);
      return frames;
    },
    net_connect: (sock, hostPtr, hostLen, port, tls) => rt.netConnect(sock, decoder.decode(view(hostPtr, hostLen).slice()), port, tls),
    net_state: (sock) => rt.netState(sock),
    net_available: (sock) => rt.netAvailable(sock),
    net_read(sock, ptr, len, peek) {
      const got = rt.netRead(sock, len, !!peek);
      mem().set(got, ptr);
      return got.length;
    },
    net_send: (sock, ptr, len) => rt.netSend(sock, view(ptr, len)),
    net_close: (sock) => rt.netClose(sock),
    net_listen: (listener, port) => rt.netListen(listener, port),
    net_accept: (listener) => rt.netAccept(listener),
    net_udp: (sock, port) => rt.netUdp(sock, port),
    net_sendto: (sock, hostPtr, hostLen, port, ptr, len) => rt.netSendTo(sock, decoder.decode(view(hostPtr, hostLen).slice()), port, view(ptr, len)),
    log: (ptr, len) => rt.log(view(ptr, len).slice()),
    boot(start, end) {
      rtcRange = [start, end];
      if (persist.rtc && persist.rtc.length === end - start) mem().set(persist.rtc, start);
      return persist.cause | (persist.reason << 8);
    },
    deep_sleep(us, ext0Pin, ext0Level, ext1Lo, ext1Hi, ext1Mode) {
      // Asleep, every pin floats; the chip wakes on the timer or the configured pin levels.
      rt.resetPeripherals();
      const deadline = us > 0 ? rt.now() + us * 1e-6 : Infinity;
      const ext1 = [...Array(64).keys()].filter((pin) => (pin < 32 ? (ext1Lo >>> pin) & 1 : (ext1Hi >>> (pin - 32)) & 1));
      for (;;) {
        if (ext0Pin >= 0 && rt.digitalRead(ext0Pin) === (ext0Level ? 1 : 0)) return reboot(WAKE.EXT0, RESET.DEEPSLEEP);
        if (ext1.length) {
          const high = ext1.map((pin) => rt.digitalRead(pin) === 1);
          // ESP_EXT1_WAKEUP_ALL_LOW (0), ANY_HIGH (1), ANY_LOW (2)
          if (ext1Mode === 1 ? high.some(Boolean) : ext1Mode === 2 ? high.some((h) => !h) : high.every((h) => !h)) return reboot(WAKE.EXT1, RESET.DEEPSLEEP);
        }
        if (rt.now() >= deadline) return reboot(WAKE.TIMER, RESET.DEEPSLEEP);
        const step = ext0Pin >= 0 || ext1.length ? 1e-3 : 1;
        rt.sleepUs(Math.max(1, Math.min(step, deadline - rt.now()) * 1e6));
      }
    },
    restart: () => reboot(WAKE.UNDEFINED, RESET.SW),
  };
  let rtcRange: [number, number] = [0, 0];
  /** Keeps RTC memory and unwinds the sketch so that it boots again. */
  function reboot(cause: number, reason: number): never {
    persist.rtc = mem().slice(rtcRange[0], rtcRange[1]);
    persist.cause = cause;
    persist.reason = reason;
    throw new RestartError();
  }

  // WASI: stdout/stderr go to Serial (as printf does on ESP32); the rest are harmless stubs.
  const wasi: Record<string, (...a: number[]) => number> = {
    fd_write(fd, iovs, iovsLen, nwritten) {
      const dv = new DataView(memory.buffer);
      let total = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv.getUint32(iovs + i * 8, true);
        const len = dv.getUint32(iovs + i * 8 + 4, true);
        if (fd === 1 || fd === 2) rt.serialWrite(0, view(ptr, len).slice());
        total += len;
      }
      dv.setUint32(nwritten, total, true);
      return 0;
    },
    clock_time_get(_id, _precision, out) {
      new DataView(memory.buffer).setBigUint64(out, BigInt(Math.round(rt.now() * 1e9)), true);
      return 0;
    },
    random_get(buf, len) {
      const m = mem();
      for (let i = 0; i < len; i++) m[buf + i] = (Math.random() * 256) | 0;
      return 0;
    },
    proc_exit() {
      throw new ExitError();
    },
    environ_sizes_get(count, size) {
      const dv = new DataView(memory.buffer);
      dv.setUint32(count, 0, true);
      dv.setUint32(size, 0, true);
      return 0;
    },
    args_sizes_get(count, size) {
      return wasi.environ_sizes_get(count, size);
    },
    environ_get: () => 0,
    args_get: () => 0,
    fd_close: () => 0,
    fd_seek: () => 0,
    fd_fdstat_get: () => 0,
    sched_yield: () => 0,
  };

  // ── FreeRTOS tasks ─────────────────────────────────────────────────────────
  // Tasks take turns on one thread: each has its own WebAssembly stack (JSPI) and shadow stack, and the one due
  // first in simulated time runs next. A task gives way when it waits (delay, polling waits) or, between
  // calls, after a 1 ms slice when an equal or higher priority task is ready.
  const tasks = new Map<number, Task>();
  let current: Task = { id: 0, tcb: 0, prio: 1, sp: 0, wake: 0, started: true, suspended: false, resume: null, turn: 0 };
  tasks.set(0, current);
  let nextId = 1;
  let turns = 0;
  let sliceStart = 0;
  let stackPointer: WebAssembly.Global | null = null;
  let taskEntry: ((tcb: number) => Promise<unknown>) | null = null;
  const runnable = (t: Task) => !t.suspended && (t.resume !== null || !t.started);

  function taskCreate(tcb: number, stackTop: number, prio: number): number {
    if (!jspi || !stackPointer || !taskEntry) return -1;
    const t: Task = { id: nextId++, tcb, prio, sp: stackTop, wake: rt.now(), started: false, suspended: false, resume: null, turn: 0 };
    tasks.set(t.id, t);
    return t.id;
  }

  /** delay() and friends: let time pass, or (returning 1) ask the caller to yield to a task due first. */
  function sleep(us: number, mayYield: boolean): number {
    if (tasks.size > 1 && mayYield) {
      const now = rt.now();
      const wake = now + Math.max(0, us) * 1e-6;
      // A wait (delay of a tick or more, or yield()) gives way to any task due by its end; the short costs of
      // I/O calls only to a ready task of higher priority, or of equal priority once the slice is used up.
      const waiting = us === 0 || us >= 1000;
      for (const t of tasks.values()) {
        if (t === current || !runnable(t)) continue;
        const due = waiting ? t.wake <= wake : t.wake <= now && (t.prio > current.prio || (t.prio === current.prio && now - sliceStart >= SLICE));
        if (due) {
          current.wake = wake;
          return 1;
        }
      }
    }
    rt.sleepUs(us);
    return 0;
  }

  /** Suspends the current task (its wake time already set) and switches to the next. */
  function park(): Promise<number> {
    const me = current;
    me.sp = stackPointer!.value as number;
    return new Promise<number>((resolve) => {
      me.resume = resolve;
      queueMicrotask(schedule);
    });
  }

  /** Runs the task due first: ready ones by priority, then round robin; otherwise the earliest to wake. */
  function schedule() {
    for (;;) {
      const now = rt.now();
      let next: Task | null = null;
      for (const t of tasks.values()) {
        if (!runnable(t)) continue;
        if (!next) next = t;
        else {
          const tReady = t.wake <= now;
          const nReady = next.wake <= now;
          if (tReady !== nReady) {
            if (tReady) next = t;
          } else if (tReady ? t.prio > next.prio || (t.prio === next.prio && t.turn < next.turn) : t.wake < next.wake) next = t;
        }
      }
      if (!next) {
        // Everything is suspended or waiting on something only an interrupt can change.
        rt.sleepUs(1000);
        continue;
      }
      if (next.wake > now) rt.sleepUs((next.wake - now) * 1e6);
      current = next;
      next.turn = ++turns;
      sliceStart = rt.now();
      stackPointer!.value = next.sp;
      if (!next.started) {
        next.started = true;
        taskEntry!(next.tcb).catch(crashed);
      } else {
        const resume = next.resume!;
        next.resume = null;
        resume(0);
      }
      return;
    }
  }

  let settle!: (outcome: 'done' | 'restart') => void;
  const outcome = new Promise<'done' | 'restart'>((resolve) => (settle = resolve));
  let settled = false;
  /** The sketch (or a task) ended: normally, by a reboot, or by crashing. */
  function crashed(e?: unknown) {
    if (settled) return;
    settled = true;
    if (e instanceof RestartError) return settle('restart');
    if (e !== undefined && !(e instanceof ExitError)) rt.log(`Sketch crashed: ${e instanceof Error ? e.message : String(e)}`);
    settle('done');
  }

  const taskImports: Record<string, WebAssembly.ImportValue> = jspi
    ? {
        task_yield: new jspi.Suspending(() => park()),
        task_delete: new jspi.Suspending((id: number) => {
          const t = tasks.get(id);
          if (!t || id === 0) {
            // loop() ending itself (vTaskDelete(NULL) in setup) just stops; it never runs again.
            if (t && t === current) {
              t.suspended = true;
              return park();
            }
            return 0;
          }
          tasks.delete(id);
          if (t === current) return park();
          return 0;
        }),
        task_suspend: new jspi.Suspending((id: number, suspend: number) => {
          const t = tasks.get(id);
          if (!t) return 0;
          t.suspended = !!suspend;
          if (suspend && t === current) {
            current.wake = rt.now();
            return park();
          }
          return 0;
        }),
      }
    : {
        task_yield: () => 0,
        // Without JSPI only loop() runs: deleting or suspending it parks it for good.
        task_delete: () => {
          for (;;) rt.sleepUs(1e6);
        },
        task_suspend: (_id: number, suspend: number) => {
          if (suspend) for (;;) rt.sleepUs(1e6);
        },
      };

  const imports: Record<string, Record<string, WebAssembly.ImportValue>> = {};
  for (const imp of WebAssembly.Module.imports(module)) {
    if (imp.kind !== 'function') continue;
    const table = imp.module === 'tf' ? tf : imp.module === 'wasi_snapshot_preview1' ? wasi : {};
    (imports[imp.module] ??= {})[imp.name] = (imp.module === 'tf' ? taskImports[imp.name] : undefined) ?? table[imp.name] ?? (() => 0);
  }
  const instance = new WebAssembly.Instance(module, imports);
  memory = instance.exports.memory as WebAssembly.Memory;
  rt.setHandlers(
    instance.exports.tf_dispatch_interrupt as (pin: number) => void,
    (instance.exports.tf_dispatch_timer as ((id: number) => void) | undefined) ?? (() => {}),
  );

  stackPointer = (instance.exports.__stack_pointer as WebAssembly.Global | undefined) ?? null;
  const entry = instance.exports.tf_task_entry as ((tcb: number) => void) | undefined;
  if (jspi && entry) taskEntry = jspi.promising(entry);

  try {
    // With JSPI the sketch runs on its own stack so that loop() can be suspended in favour of other tasks.
    if (jspi && stackPointer) jspi.promising(instance.exports._start as () => void)().then(() => crashed(), crashed);
    else {
      (instance.exports._start as () => void)();
      crashed();
    }
  } catch (e) {
    crashed(e);
  }
  return outcome;
}

onStart(run);
