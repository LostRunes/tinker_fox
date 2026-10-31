// Shared-memory layout between the simulator (HalMcu) and a sketch worker running a Tinker Fox
// WebAssembly sketch. The two take turns: the simulator sets a target time and hands the turn
// to the sketch, which runs until it reaches that time or needs the simulator (an output changed,
// an I²C/SPI transfer…), then hands the turn back with a stop reason.

export const SAB_BYTES = 64 * 1024;
/** GPIO numbers the HAL can address (STM32 ports A–G, the Due's 0–76, virtual LED-matrix pins from 100). */
export const PINS = 256;
export const SERIAL_PORTS = 3;

/** Int32 slots at byte 0. */
export const CTL = {
  TURN: 0, // 0 = simulator, 1 = sketch
  READY: 1, // 0 loading, 1 running, 2 failed
  REASON: 2,
  ARG0: 3,
  ARG1: 4,
  ARG2: 5,
  ARG3: 6,
  RESULT: 7,
  IN_SEQ: 8, // bumped by the simulator whenever input levels change
  /** Serial byte counts: TX (sketch → simulator) at 10–12, RX written/read at 13–15 and 16–18. */
  TX_COUNT: 10,
  RX_COUNT: 13,
  RX_READ: 16,
} as const;

export const enum Reason {
  Time = 0,
  Pin = 1,
  I2CWrite = 2,
  I2CRead = 3,
  Spi = 4,
  Flush = 5,
  Neopixel = 6,
  Log = 7,
  Exit = 8,
  Dac = 9,
  Rmt = 10,
  /** The sketch used the network for the first time: start the network worker. */
  NetStart = 11,
  /** I²S output block: header ints at DATA (rate, channels, bck, ws, sd, frames), 16-bit samples at DATA + 32. */
  I2SWrite = 12,
  /** I²S input block: same header; the simulator fills 32-bit samples at DATA + 32. */
  I2SRead = 13,
  /**
   * Camera: ARG0 op (0 probe → RESULT pid or −1; 1 capture → RESULT bytes; 2 read the captured frame from
   * offset ARG3 into DATA → RESULT bytes), ARG1/ARG2 the SCCB SDA/SCL GPIOs (−1/−1: the CSI connector).
   * Capture takes ints at DATA: width, height, pixformat, quality.
   */
  Camera = 14,
  /**
   * Screen on the HDMI (ARG1 0) or DSI (ARG1 1) connector: ARG0 op 0 size → RESULT (w << 16) | h or −1;
   * 1 draw: JSON commands in chunks (ARG2 total bytes, ARG3 offset, bytes at DATA); 2 events → JSON at DATA,
   * RESULT bytes.
   */
  Display = 15,
  /**
   * Bluetooth LE scan for ARG1 ms: the simulator writes [count] then per advertiser [address ×6, RSSI (int8),
   * payload length, payload…] at DATA; RESULT = bytes.
   */
  Ble = 16,
}

/** Byte offset of I²S samples inside DATA (after the header ints). */
export const I2S_SAMPLES = 32;

/** Float64 slots at byte 128: sketch time, target time and simulator time (seconds); RMT tick (ns). */
export const F64 = { OFFSET: 128, SKETCH_T: 0, TARGET_T: 1, SIM_T: 2, RMT_TICK_NS: 3 } as const;

/** Per-pin regions. */
export const OUT_MODE = 256; // Uint8[PINS]: PinMode as driven by the sketch
export const IN_LEVEL = OUT_MODE + PINS; // Uint8[PINS]: input level seen by the sketch
export const IRQ_MODE = IN_LEVEL + PINS; // Uint8[PINS]: 0 none, 1 change, 2 falling, 3 rising
export const ANALOG_MV = IRQ_MODE + PINS; // Int32[PINS]
export const PWM_HZ = ANALOG_MV + PINS * 4; // Float64[PINS]
export const PWM_DUTY = PWM_HZ + PINS * 8; // Float64[PINS]
export const DATA = PWM_DUTY + PINS * 8; // Uint8[DATA_BYTES]: I²C/SPI/NeoPixel payloads
export const DATA_BYTES = 6144;
export const TX_BUF = DATA + DATA_BYTES; // Uint8[SERIAL_PORTS][SERIAL_BYTES]
export const RX_BUF = TX_BUF + SERIAL_PORTS * 4096;
export const SERIAL_BYTES = 4096;
/** Text written with tf_log, as UTF-8 at LOG_BUF with its length in ARG0. */
export const LOG_BUF = RX_BUF + SERIAL_PORTS * SERIAL_BYTES;
