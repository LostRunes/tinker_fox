// Python libraries for simulated Raspberry Pi boards, installed into Pyodide's file system by
// py-worker.ts. They sit on `_tfhal`, a JS module exposing the shared runtime (runtime.ts).
// Pin numbers given to `_tfhal` are BCM GPIO numbers.

export const PY_LIB: Record<string, string> = {
  'RPi/__init__.py': '',

  'RPi/GPIO.py': `"""RPi.GPIO on the Tinker Fox simulator."""
import _tfhal

VERSION = "0.7.1"
RPI_INFO = {"P1_REVISION": 3, "REVISION": "c03114", "TYPE": "Pi 4 Model B", "MANUFACTURER": "Sony", "PROCESSOR": "BCM2711", "RAM": "4G"}
RPI_REVISION = 3

BCM = 11
BOARD = 10
HIGH = 1
LOW = 0
OUT = 0
IN = 1
PUD_OFF = 20
PUD_DOWN = 21
PUD_UP = 22
RISING = 31
FALLING = 32
BOTH = 33
HARD_PWM = 43
SERIAL = 40
SPI = 41
I2C = 42
UNKNOWN = -1

# Physical header pin -> BCM GPIO.
_BOARD_TO_BCM = {3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24, 19: 10, 21: 9,
                 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12, 33: 13, 35: 19, 36: 16, 37: 26,
                 38: 20, 40: 21}

_mode = None
_warnings = True
_setup = {}
_callbacks = {}
_events = set()
_last_event = {}


def setmode(mode):
    global _mode
    if mode not in (BCM, BOARD):
        raise ValueError("An invalid mode was passed to setmode()")
    _mode = mode


def getmode():
    return _mode


def setwarnings(flag):
    global _warnings
    _warnings = bool(flag)


def _bcm(channel):
    if _mode is None:
        raise RuntimeError("Please set pin numbering mode using GPIO.setmode(GPIO.BOARD) or GPIO.setmode(GPIO.BCM)")
    if _mode == BOARD:
        if channel not in _BOARD_TO_BCM:
            raise ValueError("The channel sent is invalid on a Raspberry Pi")
        return _BOARD_TO_BCM[channel]
    if not 0 <= channel <= 27:
        raise ValueError("The channel sent is invalid on a Raspberry Pi")
    return channel


def _channels(channel):
    return list(channel) if isinstance(channel, (list, tuple)) else [channel]


def setup(channel, direction, pull_up_down=PUD_OFF, initial=None):
    for ch in _channels(channel):
        pin = _bcm(ch)
        if direction == OUT:
            if initial is not None:
                _tfhal.digitalWrite(pin, 1 if initial else 0)
            _tfhal.pinMode(pin, 1)
        elif direction == IN:
            _tfhal.pinMode(pin, 2 if pull_up_down == PUD_UP else 3 if pull_up_down == PUD_DOWN else 0)
        else:
            raise ValueError("An invalid direction was passed to setup()")
        _setup[pin] = direction


def output(channel, value):
    values = _channels(value) if isinstance(value, (list, tuple)) else None
    for i, ch in enumerate(_channels(channel)):
        pin = _bcm(ch)
        if _setup.get(pin) != OUT:
            raise RuntimeError("The GPIO channel has not been set up as an OUTPUT")
        _tfhal.digitalWrite(pin, 1 if (values[i] if values else value) else 0)


def input(channel):
    pin = _bcm(channel)
    if pin not in _setup:
        raise RuntimeError("You must setup() the GPIO channel first")
    _tfhal.sleepUs(0.1)
    return _tfhal.digitalRead(pin)


def gpio_function(channel):
    return _setup.get(_bcm(channel), IN)


def cleanup(channel=None):
    pins = [_bcm(c) for c in _channels(channel)] if channel is not None else list(_setup)
    for pin in pins:
        _tfhal.pwm(pin, 0, 0)
        _tfhal.attachInterrupt(pin, 0)
        _tfhal.pinMode(pin, 0)
        _setup.pop(pin, None)
        _callbacks.pop(pin, None)


def add_event_detect(channel, edge, callback=None, bouncetime=None):
    pin = _bcm(channel)
    if _setup.get(pin) != IN:
        raise RuntimeError("You must setup() the GPIO channel as an input first")
    if pin in _callbacks:
        raise RuntimeError("Conflicting edge detection already enabled for this GPIO channel")
    _callbacks[pin] = {"edge": edge, "fns": [callback] if callback else [], "bounce": (bouncetime or 0) / 1000}
    _tfhal.attachInterrupt(pin, 3 if edge == RISING else 2 if edge == FALLING else 1)


def add_event_callback(channel, callback):
    pin = _bcm(channel)
    if pin not in _callbacks:
        raise RuntimeError("Add event detection using add_event_detect first before adding a callback")
    _callbacks[pin]["fns"].append(callback)


def remove_event_detect(channel):
    pin = _bcm(channel)
    _callbacks.pop(pin, None)
    _tfhal.attachInterrupt(pin, 0)


def event_detected(channel):
    pin = _bcm(channel)
    if pin in _events:
        _events.discard(pin)
        return True
    return False


def wait_for_edge(channel, edge, bouncetime=None, timeout=None):
    pin = _bcm(channel)
    start = _tfhal.now()
    last = _tfhal.digitalRead(pin)
    while timeout is None or (_tfhal.now() - start) * 1000 < timeout:
        _tfhal.sleepUs(50)
        level = _tfhal.digitalRead(pin)
        if level != last:
            last = level
            if edge == BOTH or (edge == RISING and level) or (edge == FALLING and not level):
                return channel
    return None


def _dispatch(pin):
    """Runs edge callbacks (called by the simulator on a watched pin change)."""
    entry = _callbacks.get(pin)
    if entry is None:
        return
    now = _tfhal.now()
    if entry["bounce"] and now - _last_event.get(pin, -1e9) < entry["bounce"]:
        return
    _last_event[pin] = now
    _events.add(pin)
    channel = pin
    if _mode == BOARD:
        channel = next((k for k, v in _BOARD_TO_BCM.items() if v == pin), pin)
    for fn in entry["fns"]:
        fn(channel)


class PWM:
    """Software PWM, as RPi.GPIO does it (generated by the simulator)."""

    def __init__(self, channel, frequency):
        self._pin = _bcm(channel)
        if _setup.get(self._pin) != OUT:
            raise RuntimeError("You must setup() the GPIO channel as an output first")
        if frequency <= 0:
            raise ValueError("frequency must be greater than 0.0")
        self._freq = float(frequency)
        self._duty = 0.0
        self._running = False

    def start(self, dutycycle):
        self._duty = float(dutycycle)
        self._running = True
        self._apply()

    def ChangeDutyCycle(self, dutycycle):
        if not 0.0 <= dutycycle <= 100.0:
            raise ValueError("dutycycle must have a value from 0.0 to 100.0")
        self._duty = float(dutycycle)
        self._apply()

    def ChangeFrequency(self, frequency):
        self._freq = float(frequency)
        self._apply()

    def stop(self):
        self._running = False
        _tfhal.pwm(self._pin, 0, 0)

    def _apply(self):
        if self._running:
            _tfhal.pwm(self._pin, self._freq, self._duty / 100.0)
`,

  'gpiozero/__init__.py': `"""A subset of gpiozero on the Tinker Fox simulator (BCM pin numbers, or "GPIO17" / "BOARD11")."""
import _tfhal
from signal import pause

_BOARD_TO_BCM = {3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24, 19: 10, 21: 9,
                 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12, 33: 13, 35: 19, 36: 16, 37: 26,
                 38: 20, 40: 21}
_handlers = {}


def _pin(pin):
    if isinstance(pin, int):
        return pin
    s = str(pin).upper()
    if s.startswith("GPIO"):
        return int(s[4:])
    if s.startswith("BCM"):
        return int(s[3:])
    if s.startswith("BOARD"):
        return _BOARD_TO_BCM[int(s[5:])]
    if s.startswith("J8:"):
        return _BOARD_TO_BCM[int(s[3:])]
    return int(s)


def _sleep(seconds):
    _tfhal.sleepUs(max(0.0, seconds) * 1e6)


def _dispatch(pin):
    fn = _handlers.get(pin)
    if fn:
        fn()


class Device:
    def __init__(self, pin):
        self.pin = _pin(pin)
        self.closed = False

    def close(self):
        _tfhal.pwm(self.pin, 0, 0)
        _tfhal.attachInterrupt(self.pin, 0)
        _tfhal.pinMode(self.pin, 0)
        _handlers.pop(self.pin, None)
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


class OutputDevice(Device):
    def __init__(self, pin, active_high=True, initial_value=False, **kwargs):
        super().__init__(pin)
        self.active_high = active_high
        _tfhal.digitalWrite(self.pin, 1 if bool(initial_value) == active_high else 0)
        _tfhal.pinMode(self.pin, 1)
        self._blink = None

    def on(self):
        self._stop_blink()
        _tfhal.digitalWrite(self.pin, 1 if self.active_high else 0)

    def off(self):
        self._stop_blink()
        _tfhal.digitalWrite(self.pin, 0 if self.active_high else 1)

    def toggle(self):
        self.value = not self.value

    @property
    def value(self):
        return int(_tfhal.digitalRead(self.pin) == (1 if self.active_high else 0))

    @value.setter
    def value(self, v):
        self.on() if v else self.off()

    @property
    def is_active(self):
        return bool(self.value)

    def _stop_blink(self):
        if self._blink:
            _tfhal.pwm(self.pin, 0, 0)
            self._blink = None

    def blink(self, on_time=1, off_time=1, n=None, background=True):
        # Background blinking is a hardware-generated square wave in the simulator.
        if n is None and background:
            period = on_time + off_time
            duty = on_time / period if self.active_high else off_time / period
            self._blink = True
            _tfhal.pwm(self.pin, 1.0 / period, duty)
            return
        for _ in range(n or 1):
            self.on()
            _sleep(on_time)
            self.off()
            _sleep(off_time)


class DigitalOutputDevice(OutputDevice):
    pass


class LED(DigitalOutputDevice):
    is_lit = OutputDevice.is_active


class Buzzer(DigitalOutputDevice):
    def beep(self, on_time=1, off_time=1, n=None, background=True):
        self.blink(on_time, off_time, n, background)


class PWMOutputDevice(Device):
    def __init__(self, pin, active_high=True, initial_value=0, frequency=100, **kwargs):
        super().__init__(pin)
        self.active_high = active_high
        self.frequency = frequency
        _tfhal.pinMode(self.pin, 1)
        self._value = 0.0
        self.value = initial_value

    @property
    def value(self):
        return self._value

    @value.setter
    def value(self, v):
        v = min(1.0, max(0.0, float(v)))
        self._value = v
        duty = v if self.active_high else 1.0 - v
        if duty <= 0.0 or duty >= 1.0:
            _tfhal.pwm(self.pin, 0, 0)
            _tfhal.digitalWrite(self.pin, 1 if duty >= 1.0 else 0)
        else:
            _tfhal.pwm(self.pin, self.frequency, duty)

    def on(self):
        self.value = 1

    def off(self):
        self.value = 0

    def toggle(self):
        self.value = 1 - self._value

    @property
    def is_active(self):
        return self._value > 0

    def pulse(self, fade_in_time=1, fade_out_time=1, n=None, background=True):
        steps = 25
        for _ in range(n or 1):
            for i in range(steps + 1):
                self.value = i / steps
                _sleep(fade_in_time / steps)
            for i in range(steps, -1, -1):
                self.value = i / steps
                _sleep(fade_out_time / steps)


class PWMLED(PWMOutputDevice):
    is_lit = PWMOutputDevice.is_active


class RGBLED:
    def __init__(self, red, green, blue, active_high=True, initial_value=(0, 0, 0), pwm=True, **kwargs):
        self._leds = [PWMLED(p, active_high) for p in (red, green, blue)]
        self.color = initial_value

    @property
    def color(self):
        return tuple(l.value for l in self._leds)

    @color.setter
    def color(self, rgb):
        for led, v in zip(self._leds, rgb):
            led.value = v

    value = color

    def on(self):
        self.color = (1, 1, 1)

    def off(self):
        self.color = (0, 0, 0)

    def close(self):
        for l in self._leds:
            l.close()


class InputDevice(Device):
    def __init__(self, pin, pull_up=False, active_state=None, **kwargs):
        super().__init__(pin)
        _tfhal.pinMode(self.pin, 2 if pull_up else 3 if pull_up is False else 0)
        self.pull_up = pull_up
        self.active_high = (not pull_up) if active_state is None else bool(active_state)

    @property
    def value(self):
        _tfhal.sleepUs(0.1)
        return int(_tfhal.digitalRead(self.pin) == (1 if self.active_high else 0))

    @property
    def is_active(self):
        return bool(self.value)


class DigitalInputDevice(InputDevice):
    def __init__(self, pin, pull_up=False, active_state=None, bounce_time=None, **kwargs):
        super().__init__(pin, pull_up, active_state)
        self._when_activated = None
        self._when_deactivated = None
        self._last = self.value
        _handlers[self.pin] = self._edge
        _tfhal.attachInterrupt(self.pin, 1)

    def _edge(self):
        v = self.value
        if v == self._last:
            return
        self._last = v
        fn = self._when_activated if v else self._when_deactivated
        if fn:
            fn() if fn.__code__.co_argcount == 0 else fn(self)

    def wait_for_active(self, timeout=None):
        return self._wait(True, timeout)

    def wait_for_inactive(self, timeout=None):
        return self._wait(False, timeout)

    def _wait(self, state, timeout):
        start = _tfhal.now()
        while bool(self.value) != state:
            if timeout is not None and _tfhal.now() - start >= timeout:
                return False
            _tfhal.sleepUs(1000)
        return True

    when_activated = property(lambda s: s._when_activated, lambda s, f: setattr(s, "_when_activated", f))
    when_deactivated = property(lambda s: s._when_deactivated, lambda s, f: setattr(s, "_when_deactivated", f))


class Button(DigitalInputDevice):
    def __init__(self, pin, pull_up=True, active_state=None, bounce_time=None, hold_time=1, hold_repeat=False, **kwargs):
        super().__init__(pin, pull_up, active_state, bounce_time)

    is_pressed = DigitalInputDevice.is_active
    wait_for_press = DigitalInputDevice.wait_for_active
    wait_for_release = DigitalInputDevice.wait_for_inactive
    when_pressed = DigitalInputDevice.when_activated
    when_released = DigitalInputDevice.when_deactivated


class MotionSensor(DigitalInputDevice):
    def __init__(self, pin, pull_up=False, **kwargs):
        super().__init__(pin, pull_up)

    motion_detected = DigitalInputDevice.is_active
    wait_for_motion = DigitalInputDevice.wait_for_active
    wait_for_no_motion = DigitalInputDevice.wait_for_inactive
    when_motion = DigitalInputDevice.when_activated
    when_no_motion = DigitalInputDevice.when_deactivated


class LineSensor(DigitalInputDevice):
    pass


class Servo(PWMOutputDevice):
    """value -1..1 maps to min_pulse_width..max_pulse_width at frame_width (50 Hz)."""

    def __init__(self, pin, initial_value=0.0, min_pulse_width=1 / 1000, max_pulse_width=2 / 1000, frame_width=20 / 1000, **kwargs):
        self.min_pulse_width = min_pulse_width
        self.max_pulse_width = max_pulse_width
        self.frame_width = frame_width
        self._servo_value = None
        super().__init__(pin, frequency=1.0 / frame_width)
        self.value = initial_value

    @property
    def value(self):
        return self._servo_value

    @value.setter
    def value(self, v):
        if v is None:
            self._servo_value = None
            _tfhal.pwm(self.pin, 0, 0)
            return
        v = min(1.0, max(-1.0, float(v)))
        self._servo_value = v
        width = self.min_pulse_width + (v + 1) / 2 * (self.max_pulse_width - self.min_pulse_width)
        _tfhal.pwm(self.pin, 1.0 / self.frame_width, width / self.frame_width)

    def min(self):
        self.value = -1

    def mid(self):
        self.value = 0

    def max(self):
        self.value = 1

    def detach(self):
        self.value = None


class AngularServo(Servo):
    def __init__(self, pin, initial_angle=0.0, min_angle=-90, max_angle=90, **kwargs):
        self.min_angle = min_angle
        self.max_angle = max_angle
        super().__init__(pin, **kwargs)
        self.angle = initial_angle

    @property
    def angle(self):
        v = self.value
        return None if v is None else self.min_angle + (v + 1) / 2 * (self.max_angle - self.min_angle)

    @angle.setter
    def angle(self, a):
        self.value = None if a is None else (a - self.min_angle) / (self.max_angle - self.min_angle) * 2 - 1


class Motor:
    def __init__(self, forward, backward, enable=None, pwm=True, **kwargs):
        self._fwd = PWMOutputDevice(forward) if pwm else DigitalOutputDevice(forward)
        self._bwd = PWMOutputDevice(backward) if pwm else DigitalOutputDevice(backward)
        self._en = DigitalOutputDevice(enable, initial_value=True) if enable is not None else None

    def forward(self, speed=1):
        self._bwd.off()
        self._fwd.value = speed

    def backward(self, speed=1):
        self._fwd.off()
        self._bwd.value = speed

    def stop(self):
        self._fwd.off()
        self._bwd.off()

    def reverse(self):
        f, b = self._fwd.value, self._bwd.value
        self._fwd.value, self._bwd.value = b, f


class DistanceSensor:
    """HC-SR04: a 10 µs trigger pulse, then times the echo."""

    def __init__(self, echo, trigger, max_distance=1, **kwargs):
        self._echo = _pin(echo)
        self._trigger = _pin(trigger)
        self.max_distance = max_distance
        _tfhal.pinMode(self._trigger, 1)
        _tfhal.digitalWrite(self._trigger, 0)
        _tfhal.pinMode(self._echo, 0)

    @property
    def distance(self):
        _tfhal.digitalWrite(self._trigger, 1)
        _tfhal.sleepUs(10)
        _tfhal.digitalWrite(self._trigger, 0)
        deadline = _tfhal.now() + 0.05
        while not _tfhal.digitalRead(self._echo):
            if _tfhal.now() > deadline:
                return self.max_distance
            _tfhal.sleepUs(2)
        start = _tfhal.now()
        while _tfhal.digitalRead(self._echo):
            if _tfhal.now() - start > 0.04:
                return self.max_distance
            _tfhal.sleepUs(2)
        return min(self.max_distance, (_tfhal.now() - start) * 343 / 2)

    @property
    def value(self):
        return self.distance / self.max_distance


__all__ = [n for n in dir() if not n.startswith("_")]
`,

  'smbus2/__init__.py': `"""smbus2 / smbus on the simulated I2C bus 1 (GPIO2 SDA, GPIO3 SCL)."""
import _tfhal


class i2c_msg:
    def __init__(self, addr, flags, data):
        self.addr = addr
        self.flags = flags
        self.buf = bytes(data)
        self.len = len(self.buf)

    @staticmethod
    def read(address, length):
        return i2c_msg(address, 1, bytes(length))

    @staticmethod
    def write(address, buf):
        return i2c_msg(address, 0, bytes(buf if not isinstance(buf, str) else buf.encode()))

    def __iter__(self):
        return iter(self.buf)

    def __bytes__(self):
        return self.buf


class SMBus:
    def __init__(self, bus=None, force=False):
        self.bus = bus

    def open(self, bus):
        self.bus = bus

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def _write(self, addr, data, stop=True):
        code = _tfhal.i2cWrite(1, addr, bytes(data), stop)
        if code:
            raise OSError(121, "Remote I/O error")

    def _read(self, addr, n):
        data = bytes(_tfhal.i2cRead(1, addr, n, True).to_py())
        if len(data) < n:
            raise OSError(121, "Remote I/O error")
        return data

    def write_quick(self, i2c_addr, force=None):
        self._write(i2c_addr, b"")

    def read_byte(self, i2c_addr, force=None):
        return self._read(i2c_addr, 1)[0]

    def write_byte(self, i2c_addr, value, force=None):
        self._write(i2c_addr, [value & 0xFF])

    def read_byte_data(self, i2c_addr, register, force=None):
        self._write(i2c_addr, [register], stop=False)
        return self._read(i2c_addr, 1)[0]

    def write_byte_data(self, i2c_addr, register, value, force=None):
        self._write(i2c_addr, [register, value & 0xFF])

    def read_word_data(self, i2c_addr, register, force=None):
        self._write(i2c_addr, [register], stop=False)
        d = self._read(i2c_addr, 2)
        return d[0] | d[1] << 8

    def write_word_data(self, i2c_addr, register, value, force=None):
        self._write(i2c_addr, [register, value & 0xFF, (value >> 8) & 0xFF])

    def read_i2c_block_data(self, i2c_addr, register, length, force=None):
        self._write(i2c_addr, [register], stop=False)
        return list(self._read(i2c_addr, length))

    def write_i2c_block_data(self, i2c_addr, register, data, force=None):
        self._write(i2c_addr, [register] + list(data))

    read_block_data = read_i2c_block_data
    write_block_data = write_i2c_block_data

    def i2c_rdwr(self, *msgs):
        for i, m in enumerate(msgs):
            last = i == len(msgs) - 1
            if m.flags & 1:
                m.buf = self._read(m.addr, m.len)
            else:
                self._write(m.addr, m.buf, stop=last)
`,

  'smbus/__init__.py': `from smbus2 import SMBus  # noqa: F401
`,

  'pygame/__init__.py': `"""A subset of pygame that draws on the screen wired to the Pi's HDMI (or DSI) connector; taps on a touch
screen arrive as mouse events. Text uses a 5x7 bitmap font scaled to the requested size."""
import _tfhal, json, time as _time
from pygame.locals import *  # noqa: F401,F403
from pygame.locals import QUIT, MOUSEMOTION, MOUSEBUTTONDOWN, MOUSEBUTTONUP

_state = {"link": None, "screen": None, "mouse": (0, 0), "pressed": False, "start": _tfhal.now()}


class error(RuntimeError):
    pass


_NAMES = {"black": (0, 0, 0), "white": (255, 255, 255), "red": (255, 0, 0), "green": (0, 255, 0), "blue": (0, 0, 255),
          "yellow": (255, 255, 0), "cyan": (0, 255, 255), "magenta": (255, 0, 255), "gray": (128, 128, 128),
          "grey": (128, 128, 128), "orange": (255, 165, 0), "purple": (128, 0, 128), "darkgreen": (0, 100, 0),
          "darkblue": (0, 0, 139), "lightblue": (173, 216, 230), "pink": (255, 192, 203), "brown": (165, 42, 42)}


def _rgb(c):
    if isinstance(c, str):
        c = c.lower().replace(" ", "")
        if c.startswith("#"):
            return (int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16))
        return _NAMES[c]
    if isinstance(c, int):
        return ((c >> 16) & 255, (c >> 8) & 255, c & 255)
    return (int(c[0]), int(c[1]), int(c[2]))


class Color(tuple):
    def __new__(cls, r, g=None, b=None, a=255):
        if g is None:
            r, g, b = _rgb(r)
        return tuple.__new__(cls, (int(r), int(g), int(b), int(a)))

    r = property(lambda s: s[0])
    g = property(lambda s: s[1])
    b = property(lambda s: s[2])
    a = property(lambda s: s[3])


class Rect:
    def __init__(self, *a):
        if len(a) == 1:
            a = tuple(a[0])
        if len(a) == 2:
            a = (a[0][0], a[0][1], a[1][0], a[1][1])
        self.x, self.y, self.w, self.h = (int(v) for v in a)

    width = property(lambda s: s.w, lambda s, v: setattr(s, "w", v))
    height = property(lambda s: s.h, lambda s, v: setattr(s, "h", v))
    left = property(lambda s: s.x, lambda s, v: setattr(s, "x", v))
    top = property(lambda s: s.y, lambda s, v: setattr(s, "y", v))
    right = property(lambda s: s.x + s.w, lambda s, v: setattr(s, "x", v - s.w))
    bottom = property(lambda s: s.y + s.h, lambda s, v: setattr(s, "y", v - s.h))
    centerx = property(lambda s: s.x + s.w // 2, lambda s, v: setattr(s, "x", v - s.w // 2))
    centery = property(lambda s: s.y + s.h // 2, lambda s, v: setattr(s, "y", v - s.h // 2))
    center = property(lambda s: (s.centerx, s.centery), lambda s, v: (setattr(s, "centerx", v[0]), setattr(s, "centery", v[1])))
    topleft = property(lambda s: (s.x, s.y), lambda s, v: (setattr(s, "x", v[0]), setattr(s, "y", v[1])))
    bottomright = property(lambda s: (s.right, s.bottom))
    size = property(lambda s: (s.w, s.h))

    def collidepoint(self, *p):
        x, y = p[0] if len(p) == 1 else p
        return self.x <= x < self.x + self.w and self.y <= y < self.y + self.h

    def colliderect(self, o):
        o = Rect(o)
        return self.x < o.right and o.x < self.right and self.y < o.bottom and o.y < self.bottom

    def move(self, dx, dy):
        return Rect(self.x + dx, self.y + dy, self.w, self.h)

    def move_ip(self, dx, dy):
        self.x += dx
        self.y += dy

    def inflate(self, dx, dy):
        return Rect(self.x - dx // 2, self.y - dy // 2, self.w + dx, self.h + dy)

    def copy(self):
        return Rect(self.x, self.y, self.w, self.h)

    def __iter__(self):
        return iter((self.x, self.y, self.w, self.h))

    def __getitem__(self, i):
        return (self.x, self.y, self.w, self.h)[i]

    def __len__(self):
        return 4

    def __repr__(self):
        return "<rect(%d, %d, %d, %d)>" % (self.x, self.y, self.w, self.h)


def _shift(c, dx, dy):
    """A command moved by (dx, dy): x, y sit at 4 and 5 except for lines (two points) and polygons (a list)."""
    c = list(c)
    if c[0] == "poly":
        c[5] = [v + (dx if i % 2 == 0 else dy) for i, v in enumerate(c[5])]
    else:
        c[4] += dx
        c[5] += dy
        if c[0] == "line":
            c[6] += dx
            c[7] += dy
    return c


class Surface:
    def __init__(self, size, flags=0, *args):
        self._w, self._h = int(size[0]), int(size[1])
        self._cmds = []

    def get_size(self):
        return (self._w, self._h)

    def get_width(self):
        return self._w

    def get_height(self):
        return self._h

    def get_rect(self, **kw):
        r = Rect(0, 0, self._w, self._h)
        for k, v in kw.items():
            setattr(r, k, v)
        return r

    def fill(self, color, rect=None, special_flags=0):
        r, g, b = _rgb(color)
        if rect is None:
            # A full fill hides everything drawn before it.
            self._cmds = [["fill", r, g, b, 0, 0, self._w, self._h]]
        else:
            x, y, w, h = Rect(rect)
            self._cmds.append(["fill", r, g, b, x, y, w, h])
        return Rect(0, 0, self._w, self._h)

    def blit(self, source, dest, area=None, special_flags=0):
        dx, dy = (dest[0], dest[1])
        for c in source._cmds:
            self._cmds.append(_shift(c, dx, dy))
        return Rect(dx, dy, source._w, source._h)

    def set_at(self, pos, color):
        r, g, b = _rgb(color)
        self._cmds.append(["pixel", r, g, b, pos[0], pos[1]])

    def convert(self, *a):
        return self

    convert_alpha = convert

    def set_alpha(self, *a):
        pass

    def set_colorkey(self, *a):
        pass

    def copy(self):
        s = Surface((self._w, self._h))
        s._cmds = list(self._cmds)
        return s


class draw:
    @staticmethod
    def rect(surface, color, rect, width=0, border_radius=0, **kw):
        r, g, b = _rgb(color)
        x, y, w, h = Rect(rect)
        surface._cmds.append(["rect", r, g, b, x, y, w, h, width])
        return Rect(x, y, w, h)

    @staticmethod
    def circle(surface, color, center, radius, width=0, **kw):
        r, g, b = _rgb(color)
        surface._cmds.append(["circle", r, g, b, center[0], center[1], radius, width])
        return Rect(center[0] - radius, center[1] - radius, radius * 2, radius * 2)

    @staticmethod
    def ellipse(surface, color, rect, width=0):
        r, g, b = _rgb(color)
        x, y, w, h = Rect(rect)
        surface._cmds.append(["ellipse", r, g, b, x, y, w, h, width])
        return Rect(x, y, w, h)

    @staticmethod
    def line(surface, color, start, end, width=1):
        r, g, b = _rgb(color)
        surface._cmds.append(["line", r, g, b, start[0], start[1], end[0], end[1], width])
        return Rect(min(start[0], end[0]), min(start[1], end[1]), abs(end[0] - start[0]) + 1, abs(end[1] - start[1]) + 1)

    @staticmethod
    def lines(surface, color, closed, points, width=1):
        pts = list(points) + ([points[0]] if closed else [])
        for a, b in zip(pts, pts[1:]):
            draw.line(surface, color, a, b, width)

    @staticmethod
    def polygon(surface, color, points, width=0):
        r, g, b = _rgb(color)
        surface._cmds.append(["poly", r, g, b, width, [v for p in points for v in (p[0], p[1])]])

    @staticmethod
    def aaline(surface, color, start, end, blend=1):
        return draw.line(surface, color, start, end, 1)


class _Font:
    def __init__(self, name=None, size=24):
        self.scale = max(1, round(size / 8))

    def render(self, text, antialias, color, background=None):
        r, g, b = _rgb(color)
        s = Surface(self.size(text))
        s._cmds.append(["text", r, g, b, 0, 0, self.scale, str(text), list(_rgb(background)) if background is not None else None])
        return s

    def size(self, text):
        return (6 * self.scale * len(str(text)), 8 * self.scale)

    def get_height(self):
        return 8 * self.scale

    get_linesize = get_height


class font:
    Font = _Font

    @staticmethod
    def init():
        pass

    @staticmethod
    def SysFont(name, size, bold=False, italic=False):
        return _Font(None, size)

    @staticmethod
    def get_default_font():
        return "freesansbold.ttf"


def _connector():
    if _state["link"] is None:
        for link in (0, 1):
            if _tfhal.displaySize(link) >= 0:
                _state["link"] = link
                break
    if _state["link"] is None:
        raise error("No available video device: wire a display to the Pi's HDMI or DSI pin")
    return _state["link"]


class display:
    @staticmethod
    def init():
        pass

    @staticmethod
    def set_mode(size=(0, 0), flags=0, depth=0, display=0, vsync=0):
        link = _connector()
        v = _tfhal.displaySize(link)
        native = (v // 65536, v % 65536)
        if not size or size[0] == 0 or (flags & FULLSCREEN):
            size = native
        _state["screen"] = Surface(size)
        _state["screen"]._cmds = [["fill", 0, 0, 0, 0, 0, size[0], size[1]]]
        return _state["screen"]

    @staticmethod
    def get_surface():
        return _state["screen"]

    @staticmethod
    def flip():
        s = _state["screen"]
        if s is None:
            raise error("video system not initialized")
        _tfhal.displayDraw(_connector(), json.dumps(s._cmds))
        s._cmds = []

    @staticmethod
    def update(rects=None):
        display.flip()

    @staticmethod
    def set_caption(title, icontitle=None):
        pass

    @staticmethod
    def get_window_size():
        return _state["screen"].get_size() if _state["screen"] else (0, 0)

    class Info:
        def __init__(self):
            v = _tfhal.displaySize(_connector())
            self.current_w, self.current_h = v // 65536, v % 65536

    @staticmethod
    def quit():
        pass


class Event:
    def __init__(self, type, dict=None, **kw):
        self.type = type
        self.dict = dict or kw
        for k, v in self.dict.items():
            setattr(self, k, v)

    def __repr__(self):
        return "<Event(%d %s)>" % (self.type, self.dict)


class event:
    Event = Event
    _queue = []

    @staticmethod
    def _pull():
        if _state["link"] is None:
            return
        for kind, x, y in json.loads(_tfhal.displayEvents(_state["link"])):
            pos = (int(x), int(y))
            _state["mouse"] = pos
            if kind == "down":
                _state["pressed"] = True
                event._queue.append(Event(MOUSEBUTTONDOWN, pos=pos, button=1))
            elif kind == "up":
                _state["pressed"] = False
                event._queue.append(Event(MOUSEBUTTONUP, pos=pos, button=1))
            else:
                event._queue.append(Event(MOUSEMOTION, pos=pos, rel=(0, 0), buttons=(int(_state["pressed"]), 0, 0)))

    @staticmethod
    def get(eventtype=None, pump=True):
        event._pull()
        out, event._queue = event._queue, []
        return out

    @staticmethod
    def poll():
        event._pull()
        return event._queue.pop(0) if event._queue else Event(0)

    @staticmethod
    def wait(timeout=0):
        t0 = _tfhal.now()
        while True:
            event._pull()
            if event._queue:
                return event._queue.pop(0)
            if timeout and (_tfhal.now() - t0) * 1000 >= timeout:
                return Event(0)
            _time.sleep(0.01)

    @staticmethod
    def pump():
        event._pull()

    @staticmethod
    def post(e):
        event._queue.append(e)

    @staticmethod
    def clear(*a):
        event._queue = []


class mouse:
    @staticmethod
    def get_pos():
        return _state["mouse"]

    @staticmethod
    def get_pressed(num_buttons=3):
        return (_state["pressed"], False, False)

    @staticmethod
    def set_visible(v):
        return True


class key:
    @staticmethod
    def get_pressed():
        return {}

    @staticmethod
    def name(k):
        return chr(k) if 32 <= k < 127 else ""


class _Clock:
    def __init__(self):
        self._last = _tfhal.now()
        self._fps = 0.0

    def tick(self, framerate=0):
        now = _tfhal.now()
        if framerate:
            wait = 1 / framerate - (now - self._last)
            if wait > 0:
                _time.sleep(wait)
        now2 = _tfhal.now()
        dt = now2 - self._last
        self._fps = 1 / dt if dt > 0 else 0.0
        self._last = now2
        return int(dt * 1000)

    def get_fps(self):
        return self._fps

    def get_time(self):
        return 0


class time:
    Clock = _Clock

    @staticmethod
    def get_ticks():
        return int((_tfhal.now() - _state["start"]) * 1000)

    @staticmethod
    def delay(ms):
        _time.sleep(ms / 1000)
        return ms

    wait = delay


def init():
    return (6, 0)


def quit():
    pass


def get_init():
    return True
`,

  'pygame/locals.py': `QUIT, ACTIVEEVENT, KEYDOWN, KEYUP = 256, 32768, 768, 769
MOUSEMOTION, MOUSEBUTTONDOWN, MOUSEBUTTONUP = 1024, 1025, 1026
FINGERMOTION, FINGERDOWN, FINGERUP = 1794, 1792, 1793
USEREVENT = 32850
FULLSCREEN, NOFRAME, RESIZABLE, SRCALPHA, HWSURFACE, DOUBLEBUF = -2147483648, 32, 16, 65536, 1, 1073741824
K_ESCAPE, K_RETURN, K_SPACE, K_UP, K_DOWN, K_LEFT, K_RIGHT, K_q = 27, 13, 32, 1073741906, 1073741905, 1073741904, 1073741903, 113
`,

  'machine/__init__.py': `"""MicroPython's machine module on the simulator: Pin, ADC, DAC, PWM, I2C/SoftI2C, SPI, UART, Timer."""
import _tfhal, sys, time

import _tfboard

_PICO = _tfboard.name in ("pico", "picow")
# Pyboard pin names (X1… Y12, LEDs, the USR switch); the Pico's "LED" is GP25; other boards use GPIO numbers.
if _PICO:
    _NAMES = {"LED": 25, **{"GP%d" % i: i for i in range(29)}}
else:
    _NAMES = {**{"X%d" % i: i - 1 for i in range(1, 13)}, **{"X%d" % i: i - 1 for i in range(17, 23)},
              **{"Y%d" % i: 31 + i for i in range(1, 13)}, "LED_RED": 60, "LED_GREEN": 61, "LED_YELLOW": 62, "LED_BLUE": 63, "SW": 64, "USR": 64}
_irq = {}


def _gpio(id):
    if isinstance(id, Pin):
        return id._gpio
    if isinstance(id, str):
        name = id.upper().replace("PIN_", "")
        if name in _NAMES:
            return _NAMES[name]
        if name.startswith("GPIO"):
            return int(name[4:])
        raise ValueError("unknown pin %r" % id)
    return int(id)


def _dispatch(gpio):
    h = _irq.get(gpio)
    if h:
        h[1](h[0])


class Pin:
    IN, OUT, OPEN_DRAIN, ALT = 0, 1, 2, 3
    PULL_UP, PULL_DOWN, PULL_NONE = 1, 2, None
    IRQ_FALLING, IRQ_RISING = 1, 2
    OUT_PP, OUT_OD, AF_PP = 1, 2, 3

    class board:
        pass

    def __init__(self, id, mode=-1, pull=-1, value=None):
        self._gpio = _gpio(id)
        self._mode = None
        if mode != -1:
            self.init(mode, pull, value)

    def init(self, mode=-1, pull=-1, value=None):
        if value is not None:
            _tfhal.digitalWrite(self._gpio, 1 if value else 0)
        if mode in (Pin.OUT, Pin.OPEN_DRAIN):
            _tfhal.pinMode(self._gpio, 1)
        elif mode == Pin.IN:
            _tfhal.pinMode(self._gpio, 2 if pull == Pin.PULL_UP else 3 if pull == Pin.PULL_DOWN else 0)
        self._mode = mode

    def value(self, v=None):
        if v is None:
            return _tfhal.digitalRead(self._gpio)
        _tfhal.digitalWrite(self._gpio, 1 if v else 0)

    def __call__(self, v=None):
        return self.value(v)

    def on(self):
        self.value(1)

    def off(self):
        self.value(0)

    high, low = on, off

    def toggle(self):
        self.value(0 if self.value() else 1)

    def irq(self, handler=None, trigger=3):
        if handler is None:
            _irq.pop(self._gpio, None)
            _tfhal.attachInterrupt(self._gpio, 0)
            return
        _irq[self._gpio] = (self, handler)
        _tfhal.attachInterrupt(self._gpio, 1 if trigger == 3 else 2 if trigger == Pin.IRQ_FALLING else 3)

    def name(self):
        return next((k for k, v in _NAMES.items() if v == self._gpio), str(self._gpio))

    def __repr__(self):
        return "Pin(%s)" % self.name()


for _n in _NAMES:
    setattr(Pin.board, _n, _n)


class ADC:
    CORE_TEMP = 4

    def __init__(self, pin, atten=None):
        # On the Pico ADC(0)-ADC(3) are channels (GP26-GP29) and ADC(4) the temperature sensor.
        if _PICO and isinstance(pin, int) and 0 <= pin <= 4:
            pin = -1 if pin == 4 else 26 + pin
        self._gpio = -1 if pin == -1 else _gpio(pin)

    def read_u16(self):
        if self._gpio == -1:
            # The RP2040's sensor: 0.706 V at 27 C, falling 1.721 mV per degree (the room is 25 C).
            return int((0.706 + 2 * 0.001721) * 65535 / 3.3)
        return min(65535, int(_tfhal.analogReadMv(self._gpio) * 65535 / 3300))

    def read(self):
        return self.read_u16() >> 4

    def read_uv(self):
        return int(_tfhal.analogReadMv(self._gpio) * 1000)


class DAC:
    def __init__(self, pin, bits=8):
        self._gpio = _gpio({1: "X5", 2: "X6"}.get(pin, pin))
        self._bits = bits

    def write(self, value):
        _tfhal.dacWriteMv(self._gpio, value * 3300 / ((1 << self._bits) - 1))


class PWM:
    def __init__(self, pin, freq=1000, duty_u16=0, duty=None):
        self._gpio = _gpio(pin)
        self._freq = freq
        self._duty = duty_u16 / 65535 if duty is None else duty / 1023
        _tfhal.pinMode(self._gpio, 1)
        self._apply()

    def _apply(self):
        _tfhal.pwm(self._gpio, self._freq, self._duty)

    def freq(self, f=None):
        if f is None:
            return self._freq
        self._freq = f
        self._apply()

    def duty_u16(self, d=None):
        if d is None:
            return int(self._duty * 65535)
        self._duty = d / 65535
        self._apply()

    def duty(self, d=None):
        if d is None:
            return int(self._duty * 1023)
        self._duty = d / 1023
        self._apply()

    def deinit(self):
        _tfhal.pwm(self._gpio, 0, 0)


class I2C:
    def __init__(self, id=1, scl=None, sda=None, freq=400000):
        pass

    def scan(self):
        found = []
        for a in range(0x08, 0x78):
            if _tfhal.i2cWrite(1, a, b"", True) == 0:
                found.append(a)
        return found

    def writeto(self, addr, buf, stop=True):
        return _tfhal.i2cWrite(1, addr, bytes(buf), stop)

    def readfrom(self, addr, n, stop=True):
        return bytes(_tfhal.i2cRead(1, addr, n, stop).to_py())

    def readfrom_into(self, addr, buf, stop=True):
        buf[:] = self.readfrom(addr, len(buf), stop)

    def writeto_mem(self, addr, reg, buf, addrsize=8):
        self.writeto(addr, bytes([reg]) + bytes(buf))

    def readfrom_mem(self, addr, reg, n, addrsize=8):
        self.writeto(addr, bytes([reg]), False)
        return self.readfrom(addr, n)

    def readfrom_mem_into(self, addr, reg, buf, addrsize=8):
        buf[:] = self.readfrom_mem(addr, reg, len(buf))


SoftI2C = I2C


class SPI:
    MSB, LSB = 0, 1

    def __init__(self, id=1, baudrate=1000000, **kw):
        _tfhal.spiBegin(baudrate)

    def init(self, baudrate=1000000, **kw):
        _tfhal.spiBegin(baudrate)

    def write(self, buf):
        _tfhal.spiTransfer(0, bytes(buf))

    def read(self, n, write=0):
        return bytes(_tfhal.spiTransfer(0, bytes([write] * n)).to_py())

    def write_readinto(self, out, into):
        into[:] = bytes(_tfhal.spiTransfer(0, bytes(out)).to_py())

    def readinto(self, buf, write=0):
        buf[:] = self.read(len(buf), write)


SoftSPI = SPI


class UART:
    def __init__(self, id=1, baudrate=9600, **kw):
        # Port 0 is the REPL / Serial Monitor; hardware UARTs follow the board's list (the Pico's UART0 and UART1).
        self._port = ({0: 1, 1: 2} if _PICO else {1: 1, 2: 2}).get(id, 1)

    def init(self, baudrate=9600, **kw):
        pass

    def write(self, data):
        data = data.encode() if isinstance(data, str) else bytes(data)
        _tfhal.serialWrite(self._port, data)
        return len(data)

    def any(self):
        return _tfhal.serialAvailable(self._port)

    def read(self, n=-1):
        out = bytearray()
        while self.any() and (n < 0 or len(out) < n):
            out.append(_tfhal.serialRead(self._port, False))
        return bytes(out) if out else None

    def readline(self):
        out = bytearray()
        while self.any():
            b = _tfhal.serialRead(self._port, False)
            out.append(b)
            if b == 10:
                break
        return bytes(out) if out else None


class Timer:
    ONE_SHOT, PERIODIC = 0, 1

    def __init__(self, id=-1, mode=1, period=-1, freq=None, callback=None):
        self._entry = None
        if callback is not None:
            self.init(mode=mode, period=period, freq=freq, callback=callback)

    def init(self, mode=1, period=-1, freq=None, callback=None):
        self.deinit()
        seconds = 1 / freq if freq else period / 1000
        self._entry = [_tfhal.now() + seconds, seconds if mode == Timer.PERIODIC else 0, lambda: callback(self)]
        _timers().append(self._entry)

    def deinit(self):
        if self._entry and self._entry in _timers():
            _timers().remove(self._entry)
        self._entry = None


def _timers():
    import builtins
    return builtins._tf_timers


def freq():
    return 168000000


def reset():
    raise SystemExit


def unique_id():
    return b"\\x37\\x00\\x2f\\x00\\x0e\\x47\\x33\\x38\\x30\\x36\\x37\\x39"


def disable_irq():
    return 0


def enable_irq(state=0):
    pass


def idle():
    time.sleep(0.001)


def lightsleep(ms=None):
    time.sleep((ms or 0) / 1000)


deepsleep = lightsleep
`,

  'pyb/__init__.py': `"""The Pyboard's pyb module: LED, Switch, Pin, ADC, DAC, Timer, UART, I2C, SPI, Accel, delays."""
import _tfhal, time, machine
from machine import ADC as _ADC, Pin as _Pin, _gpio, _irq


def delay(ms):
    time.sleep(ms / 1000)


def udelay(us):
    time.sleep(us / 1e6)


def millis():
    return int(_tfhal.now() * 1000)


def micros():
    return int(_tfhal.now() * 1e6)


def elapsed_millis(start):
    return millis() - start


def elapsed_micros(start):
    return micros() - start


def freq():
    return (168000000, 168000000, 42000000, 84000000)


class LED:
    _GPIO = {1: 60, 2: 61, 3: 62, 4: 63}

    def __init__(self, n):
        self._gpio = LED._GPIO[n]
        self._on = False
        _tfhal.pinMode(self._gpio, 1)

    def on(self):
        self._on = True
        _tfhal.pwm(self._gpio, 0, 0)
        _tfhal.digitalWrite(self._gpio, 1)

    def off(self):
        self._on = False
        _tfhal.pwm(self._gpio, 0, 0)
        _tfhal.digitalWrite(self._gpio, 0)

    def toggle(self):
        self.off() if self._on else self.on()

    def intensity(self, value=None):
        if value is None:
            return 255 if self._on else 0
        _tfhal.pwm(self._gpio, 1000, max(0, min(255, value)) / 255)
        self._on = value > 0


class Switch:
    def __init__(self):
        _tfhal.pinMode(64, 2)

    def value(self):
        return not _tfhal.digitalRead(64)

    __call__ = value

    def callback(self, fn):
        if fn is None:
            _irq.pop(64, None)
            _tfhal.attachInterrupt(64, 0)
            return
        _irq[64] = (self, lambda _s: fn())
        _tfhal.attachInterrupt(64, 2)


class Pin(_Pin):
    def __init__(self, id, mode=-1, pull=None, value=None):
        super().__init__(id, mode, pull if pull is not None else -1, value)


class ADC(_ADC):
    def read(self):
        return min(4095, int(_tfhal.analogReadMv(self._gpio) * 4095 / 3300))


class DAC(machine.DAC):
    pass


class Timer:
    PWM, OC_TIMING = 1, 2

    def __init__(self, id, freq=None, prescaler=None, period=None):
        self._freq = freq
        self._timer = machine.Timer()

    def init(self, freq=None, **kw):
        self._freq = freq

    def callback(self, fn):
        if fn is None:
            self._timer.deinit()
        else:
            self._timer.init(freq=self._freq, callback=lambda _t: fn(self))

    def channel(self, ch, mode=None, pin=None, pulse_width_percent=0, **kw):
        gpio = _gpio(pin)
        _tfhal.pinMode(gpio, 1)
        return _Channel(gpio, self._freq or 1000, pulse_width_percent)

    def deinit(self):
        self._timer.deinit()


class _Channel:
    def __init__(self, gpio, freq, pct):
        self._gpio, self._freq = gpio, freq
        self.pulse_width_percent(pct)

    def pulse_width_percent(self, pct=None):
        if pct is not None:
            _tfhal.pwm(self._gpio, self._freq, max(0, min(100, pct)) / 100)


UART = machine.UART


class I2C(machine.I2C):
    MASTER, SLAVE = 0, 1

    def __init__(self, bus=1, mode=None, **kw):
        pass

    def init(self, mode=None, **kw):
        pass

    def is_ready(self, addr):
        return _tfhal.i2cWrite(1, addr, b"", True) == 0

    def send(self, data, addr):
        self.writeto(addr, bytes([data]) if isinstance(data, int) else bytes(data))

    def recv(self, n, addr):
        return self.readfrom(addr, n)

    def mem_read(self, n, addr, memaddr):
        return self.readfrom_mem(addr, memaddr, n)

    def mem_write(self, data, addr, memaddr):
        self.writeto_mem(addr, memaddr, bytes([data]) if isinstance(data, int) else bytes(data))


class SPI(machine.SPI):
    MASTER, SLAVE = 0, 1

    def __init__(self, bus=1, mode=None, baudrate=1000000, **kw):
        super().__init__(bus, baudrate)

    def send(self, data):
        self.write(bytes([data]) if isinstance(data, int) else bytes(data))

    def recv(self, n):
        return self.read(n)

    def send_recv(self, data):
        return bytes(_tfhal.spiTransfer(0, bytes(data)).to_py())


class Accel:
    """The on-board MMA7660 (I2C 0x4C): 6-bit readings, about 21 per g."""

    def __init__(self):
        _tfhal.i2cWrite(1, 0x4C, bytes([0x07, 0x01]), True)

    def _axis(self, reg):
        _tfhal.i2cWrite(1, 0x4C, bytes([reg]), False)
        v = bytes(_tfhal.i2cRead(1, 0x4C, 1, True).to_py())[0] & 0x3F
        return v - 64 if v & 0x20 else v

    def x(self):
        return self._axis(0)

    def y(self):
        return self._axis(1)

    def z(self):
        return self._axis(2)

    def tilt(self):
        _tfhal.i2cWrite(1, 0x4C, bytes([3]), False)
        return bytes(_tfhal.i2cRead(1, 0x4C, 1, True).to_py())[0]

    def filtered_xyz(self):
        return (self.x() * 4, self.y() * 4, self.z() * 4)
`,

  'utime/__init__.py': `"""MicroPython's utime: sleep_ms / sleep_us and the ticks functions."""
import _tfhal
from time import *  # noqa: F401,F403
import time as _t


def sleep_ms(ms):
    _t.sleep(ms / 1000)


def sleep_us(us):
    _t.sleep(us / 1e6)


def ticks_ms():
    return int(_tfhal.now() * 1000) & 0x3FFFFFFF


def ticks_us():
    return int(_tfhal.now() * 1e6) & 0x3FFFFFFF


ticks_cpu = ticks_us


def ticks_add(t, delta):
    return (t + delta) & 0x3FFFFFFF


def ticks_diff(a, b):
    d = (a - b) & 0x3FFFFFFF
    return d - 0x40000000 if d & 0x20000000 else d
`,

  'micropython/__init__.py': `"""micropython module stubs."""


def const(x):
    return x


def alloc_emergency_exception_buf(n):
    pass


def opt_level(level=None):
    return 0


def schedule(fn, arg):
    fn(arg)


def mem_info(verbose=None):
    print("stack: 0 out of 15360\\nGC: total: 102400, used: 2048, free: 100352")
`,

  'ustruct/__init__.py': `from struct import *  # noqa: F401,F403
`,
  'ujson/__init__.py': `from json import *  # noqa: F401,F403
`,
  'urandom/__init__.py': `from random import *  # noqa: F401,F403
`,
  'ubinascii/__init__.py': `from binascii import *  # noqa: F401,F403
`,

  'picamera2/__init__.py': `"""A subset of Picamera2 for the camera on the Pi's CSI connector (a simulated sensor seeing a chosen scene)."""
import _tfhal

_MODELS = {0x0708: "imx708", 0x0219: "imx219", 0x0477: "imx477", 0x5647: "ov5647"}
_SIZES = {"imx708": (4608, 2592), "imx219": (3280, 2464), "imx477": (4056, 3040), "ov5647": (2592, 1944)}
_RGB888, _JPEG = 5, 4


class _Frame:
    """An image (height x width x channels) when numpy isn't available: index it as frame[y][x] or frame[y, x]."""

    def __init__(self, data, w, h, ch):
        self.data, self.shape, self._ch = bytes(data), (h, w, ch), ch

    def __getitem__(self, key):
        if isinstance(key, tuple):
            y, x = key[0], key[1]
            i = (y * self.shape[1] + x) * self._ch
            return tuple(self.data[i:i + self._ch])
        w, ch = self.shape[1], self._ch
        row = self.data[key * w * ch:(key + 1) * w * ch]
        return [tuple(row[i:i + ch]) for i in range(0, len(row), ch)]

    def __len__(self):
        return self.shape[0]

    def tobytes(self):
        return self.data


def _probe():
    pid = _tfhal.cameraProbe()
    return _MODELS.get(pid) if pid >= 0 else None


class Picamera2:
    @staticmethod
    def global_camera_info():
        m = _probe()
        return [{"Model": m, "Location": 2, "Rotation": 0, "Id": "/base/soc/i2c0mux/i2c@1/" + m + "@1a", "Num": 0}] if m else []

    def __init__(self, camera_num=0):
        self.model = _probe()
        if not self.model:
            raise RuntimeError("Camera __init__ sequence did not complete: no camera on the CSI connector")
        w, h = _SIZES[self.model]
        self.camera_properties = {"Model": self.model, "PixelArraySize": (w, h), "Location": 2, "Rotation": 0}
        self.sensor_resolution = (w, h)
        self.controls = {}
        self._config = self.create_preview_configuration()
        self.started = False

    def _configuration(self, main=None, **kw):
        main = dict(main or {})
        main.setdefault("size", (640, 480))
        main.setdefault("format", "XBGR8888")
        cfg = {"main": main, "controls": dict(kw.get("controls", {}))}
        if kw.get("transform") is not None:
            cfg["transform"] = kw["transform"]
        return cfg

    def create_preview_configuration(self, main=None, **kw):
        return self._configuration(main, **kw)

    def create_still_configuration(self, main=None, **kw):
        main = dict(main or {})
        main.setdefault("size", self.sensor_resolution)
        main.setdefault("format", "BGR888")
        return self._configuration(main, **kw)

    def create_video_configuration(self, main=None, **kw):
        main = dict(main or {})
        main.setdefault("size", (1280, 720))
        return self._configuration(main, **kw)

    def configure(self, config=None):
        if isinstance(config, str):
            config = {"preview": self.create_preview_configuration, "still": self.create_still_configuration, "video": self.create_video_configuration}[config]()
        self._config = config or self.create_preview_configuration()
        self.controls.update(self._config.get("controls", {}))

    def set_controls(self, controls):
        self.controls.update(controls)

    def start(self, config=None, show_preview=False):
        if config is not None:
            self.configure(config)
        self.started = True

    def stop(self):
        self.started = False

    def close(self):
        self.started = False

    def _flags(self):
        t = self._config.get("transform")
        return (1 if getattr(t, "vflip", False) else 0) | (2 if getattr(t, "hflip", False) else 0)

    def _brightness(self):
        return max(-2, min(2, round(float(self.controls.get("Brightness", 0)) * 4)))

    def capture_array(self, name="main"):
        if not self.started:
            raise RuntimeError("Camera must be started before capture")
        w, h = self._config["main"]["size"]
        fmt = self._config["main"]["format"]
        rgb = bytes(_tfhal.cameraCapture(w, h, _RGB888, 10, self._flags(), self._brightness()).to_py())
        if len(rgb) != w * h * 3:
            raise RuntimeError("camera frame capture failed")
        # libcamera's names give the order little-endian: "RGB888" is stored B, G, R.
        if fmt in ("RGB888", "XRGB8888"):
            px = bytearray(rgb)
            px[0::3], px[2::3] = rgb[2::3], rgb[0::3]
        else:
            px = bytearray(rgb)
        ch = 3
        if fmt.startswith("X"):
            out = bytearray(w * h * 4)
            out[0::4], out[1::4], out[2::4] = px[0::3], px[1::3], px[2::3]
            out[3::4] = b"\\xff" * (w * h)
            px, ch = out, 4
        try:
            import numpy as np
            return np.frombuffer(bytes(px), dtype=np.uint8).reshape(h, w, ch)
        except ImportError:
            return _Frame(px, w, h, ch)

    def capture_file(self, name, format=None):
        if not self.started:
            self.start()
        w, h = self._config["main"]["size"]
        data = bytes(_tfhal.cameraCapture(w, h, _JPEG, 8, self._flags(), self._brightness()).to_py())
        if hasattr(name, "write"):
            name.write(data)
        else:
            with open(name, "wb") as f:
                f.write(data)
        return {"SensorTimestamp": int(_tfhal.now() * 1e9)}

    def start_and_capture_file(self, name="image.jpg", delay=1, show_preview=False):
        self.configure(self.create_still_configuration())
        self.start()
        import time
        time.sleep(delay)
        self.capture_file(name)
        self.stop()

    def capture_metadata(self):
        return {"SensorTimestamp": int(_tfhal.now() * 1e9), "ExposureTime": 10000, "AnalogueGain": 1.0, "Lux": 400.0}

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
`,

  'libcamera/__init__.py': `"""libcamera.Transform for Picamera2 configurations."""


class Transform:
    def __init__(self, hflip=0, vflip=0, transpose=0):
        self.hflip, self.vflip, self.transpose = bool(hflip), bool(vflip), bool(transpose)
`,

  'picamera/__init__.py': `"""The legacy picamera API (PiCamera.capture), on top of picamera2."""
from picamera2 import Picamera2


class PiCamera:
    def __init__(self):
        self._cam = Picamera2()
        self.resolution = (1024, 768)
        self.vflip = self.hflip = False

    def start_preview(self, **kw):
        pass

    def stop_preview(self):
        pass

    def capture(self, output, format="jpeg"):
        from libcamera import Transform
        self._cam.configure(self._cam.create_still_configuration(main={"size": tuple(self.resolution)}, transform=Transform(hflip=self.hflip, vflip=self.vflip)))
        self._cam.start()
        self._cam.capture_file(output)
        self._cam.stop()

    def close(self):
        self._cam.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
`,

  'spidev/__init__.py': `"""spidev on the simulated SPI0 bus (GPIO10 MOSI, GPIO9 MISO, GPIO11 SCLK; CE0 GPIO8, CE1 GPIO7)."""
import _tfhal


class SpiDev:
    def __init__(self, bus=None, device=None):
        self.max_speed_hz = 500000
        self.mode = 0
        self.bits_per_word = 8
        self.lsbfirst = False
        self.cshigh = False
        self.no_cs = False
        self._cs = None
        if bus is not None:
            self.open(bus, device or 0)

    def open(self, bus, device):
        self._cs = 8 if device == 0 else 7
        _tfhal.digitalWrite(self._cs, 1)
        _tfhal.pinMode(self._cs, 1)

    def close(self):
        pass

    def xfer2(self, data, speed_hz=0, delay_usecs=0, bits_per_word=0):
        _tfhal.spiBegin(speed_hz or self.max_speed_hz)
        if not self.no_cs:
            _tfhal.digitalWrite(self._cs, 1 if self.cshigh else 0)
        buf = bytearray(d & 0xFF for d in data)
        out = _tfhal.spiTransfer(0, bytes(buf)).to_py()
        if not self.no_cs:
            _tfhal.digitalWrite(self._cs, 0 if self.cshigh else 1)
        if delay_usecs:
            _tfhal.sleepUs(delay_usecs)
        return list(out)

    xfer = xfer2
    xfer3 = xfer2

    def writebytes(self, data):
        self.xfer2(data)

    writebytes2 = writebytes

    def readbytes(self, n):
        return self.xfer2([0] * n)
`,

  'serial/__init__.py': `"""A subset of pyserial: the Pi's UART (GPIO14 TXD, GPIO15 RXD) at /dev/serial0 or /dev/ttyS0/ttyAMA0."""
import _tfhal

PARITY_NONE = "N"
STOPBITS_ONE = 1
EIGHTBITS = 8


class SerialException(IOError):
    pass


class Serial:
    def __init__(self, port=None, baudrate=9600, bytesize=8, parity="N", stopbits=1, timeout=None, **kwargs):
        self.port = port
        self.baudrate = baudrate
        self.timeout = timeout
        self.is_open = port is not None
        self._port = 1

    def open(self):
        self.is_open = True

    def close(self):
        self.is_open = False

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    @property
    def in_waiting(self):
        _tfhal.sleepUs(10)
        return _tfhal.serialAvailable(self._port)

    def inWaiting(self):
        return self.in_waiting

    def write(self, data):
        if isinstance(data, str):
            raise TypeError("unicode strings are not supported, please encode to bytes")
        data = bytes(data)
        _tfhal.serialWrite(self._port, data)
        # Time on the wire.
        _tfhal.sleepUs(len(data) * 10e6 / self.baudrate)
        return len(data)

    def read(self, size=1):
        out = bytearray()
        start = _tfhal.now()
        while len(out) < size:
            b = _tfhal.serialRead(self._port, False)
            if b >= 0:
                out.append(b)
                continue
            if self.timeout is not None and _tfhal.now() - start >= self.timeout:
                break
            _tfhal.sleepUs(500)
        return bytes(out)

    def readline(self, size=-1):
        out = bytearray()
        start = _tfhal.now()
        while size < 0 or len(out) < size:
            b = _tfhal.serialRead(self._port, False)
            if b >= 0:
                out.append(b)
                if b == 10:
                    break
                continue
            if self.timeout is not None and _tfhal.now() - start >= self.timeout:
                break
            _tfhal.sleepUs(500)
        return bytes(out)

    def readlines(self):
        lines = []
        while True:
            line = self.readline()
            if not line:
                return lines
            lines.append(line)

    def flush(self):
        pass

    def reset_input_buffer(self):
        while _tfhal.serialRead(self._port, False) >= 0:
            pass

    flushInput = reset_input_buffer

    def reset_output_buffer(self):
        pass
`,

  // Jetson.GPIO and OPi.GPIO keep the RPi.GPIO API on the same 40-pin header (BOARD and BCM numbering).
  'Jetson/__init__.py': '',
  'Jetson/GPIO.py': `"""Jetson.GPIO on the Tinker Fox simulator (the RPi.GPIO API on the 40-pin header)."""
from RPi.GPIO import *  # noqa: F401,F403
from RPi.GPIO import _dispatch  # noqa: F401
JETSON_INFO = {"P1_REVISION": 1, "RAM": "4096M", "REVISION": "Unknown", "TYPE": "Jetson Nano", "MANUFACTURER": "NVIDIA", "PROCESSOR": "ARM A57"}
model = "JETSON_NANO"
`,
  'OPi/__init__.py': '',
  'OPi/GPIO.py': `"""OPi.GPIO on the Tinker Fox simulator (the RPi.GPIO API on the 40-pin header)."""
from RPi.GPIO import *  # noqa: F401,F403
from RPi.GPIO import _dispatch  # noqa: F401
SUNXI = 12
`,
  // Adafruit_BBIO names BeagleBone pins "P8_10", "P9_12"…; the board maps them onto simulator GPIOs.
  'Adafruit_BBIO/__init__.py': '',
  'Adafruit_BBIO/GPIO.py': `"""Adafruit_BBIO.GPIO on the Tinker Fox simulator (BeagleBone header names)."""
import RPi.GPIO as _g

HIGH = 1
LOW = 0
OUT = 0
IN = 1
PUD_OFF = _g.PUD_OFF
PUD_DOWN = _g.PUD_DOWN
PUD_UP = _g.PUD_UP
RISING = _g.RISING
FALLING = _g.FALLING
BOTH = _g.BOTH

PINS = {"P8_7": 4, "P8_8": 5, "P8_9": 6, "P8_10": 7, "P8_11": 12, "P8_12": 13, "P8_13": 16, "P8_14": 17, "P8_15": 18,
        "P8_16": 19, "P8_17": 20, "P8_18": 21, "P8_19": 22, "P8_26": 23, "P9_12": 24, "P9_15": 25, "P9_23": 26, "P9_27": 27}
_g.setwarnings(False)
_g.setmode(_g.BCM)


def _n(pin):
    key = str(pin).upper()
    if key in PINS:
        return PINS[key]
    raise ValueError("Invalid or unsupported BeagleBone pin: %s" % pin)


def setup(pin, direction, pull_up_down=PUD_OFF, initial=0, delay=0):
    if direction == OUT:
        _g.setup(_n(pin), direction, initial=initial)
    else:
        _g.setup(_n(pin), direction, pull_up_down=pull_up_down)


def output(pin, value):
    _g.output(_n(pin), value)


def input(pin):
    return _g.input(_n(pin))


def cleanup():
    _g.cleanup()


def add_event_detect(pin, edge, callback=None, bouncetime=None):
    name = str(pin).upper()
    _g.add_event_detect(_n(pin), edge, callback=(lambda _ch: callback(name)) if callback else None, bouncetime=bouncetime)


def remove_event_detect(pin):
    _g.remove_event_detect(_n(pin))


def event_detected(pin):
    return _g.event_detected(_n(pin))


def wait_for_edge(pin, edge, timeout=None):
    return _g.wait_for_edge(_n(pin), edge, timeout=timeout)
`,
};

/** Runs before the user's program: simulated time for the time module, interrupt hooks. */
export const PY_PRELUDE = `
import sys, time, _tfhal

_epoch = 1767225600.0  # 2026-01-01 00:00 UTC

import builtins
builtins._tf_timers = []  # [due, period (0 = one-shot), callback] — MicroPython timers


def _sleep(seconds):
    if seconds < 0:
        raise ValueError("sleep length must be non-negative")
    end = _tfhal.now() + seconds
    while True:
        timers = builtins._tf_timers
        due = min(timers, key=lambda t: t[0]) if timers else None
        if due is None or due[0] > end:
            rest = end - _tfhal.now()
            if rest > 0:
                _tfhal.sleepUs(rest * 1e6)
            return
        wait = due[0] - _tfhal.now()
        if wait > 0:
            _tfhal.sleepUs(wait * 1e6)
        if due[1] > 0:
            due[0] += due[1]
        else:
            timers.remove(due)
        due[2]()

time.sleep = _sleep
# MicroPython boards: time also has the utime functions (sleep_ms, ticks_ms…).
import _tfboard
if _tfboard.name in ("pico", "picow", "pyboard"):
    import utime as _ut
    for _f in ("sleep_ms", "sleep_us", "ticks_ms", "ticks_us", "ticks_cpu", "ticks_add", "ticks_diff"):
        setattr(time, _f, getattr(_ut, _f))
    # MicroPython's socket, ssl and requests modules (over the simulator's network) under their usual names.
    import usocket, ussl, urequests
    sys.modules["socket"] = usocket
    sys.modules["ssl"] = ussl
    sys.modules["requests"] = urequests
else:
    # The Pi: requests (Pyodide has none) over the simulator's network; paho.mqtt is importable too.
    try:
        import requests  # noqa: F401
    except ImportError:
        import urequests
        sys.modules["requests"] = urequests
time.monotonic = lambda: _tfhal.now()
time.perf_counter = lambda: _tfhal.now()
time.monotonic_ns = lambda: int(_tfhal.now() * 1e9)
time.perf_counter_ns = lambda: int(_tfhal.now() * 1e9)
time.time = lambda: _epoch + _tfhal.now()
time.time_ns = lambda: int((_epoch + _tfhal.now()) * 1e9)

import signal
def _pause():
    while True:
        _tfhal.sleepUs(1e9)
signal.pause = _pause

def _tf_dispatch(pin):
    if "RPi.GPIO" in sys.modules:
        sys.modules["RPi.GPIO"]._dispatch(pin)
    if "gpiozero" in sys.modules:
        sys.modules["gpiozero"]._dispatch(pin)
    if "machine" in sys.modules:
        sys.modules["machine"]._dispatch(pin)
`;
