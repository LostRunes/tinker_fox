// Adafruit Blinka on the Raspberry Pi: CircuitPython's hardware API (board, digitalio, busio, pwmio,
// microcontroller) and adafruit_bus_device, over the same HAL as RPi.GPIO / smbus2 / spidev. CircuitPython
// drivers written against these (adafruit_* libraries) run unchanged when their source is pasted in.
export const PY_BLINKA: Record<string, string> = {
  'microcontroller/__init__.py': `"""CircuitPython's microcontroller module on the Pi: pins are BCM GPIO numbers."""


class Pin:
    def __init__(self, gpio):
        self.id = gpio

    def __repr__(self):
        return "board.D%d" % self.id

    def __eq__(self, other):
        return isinstance(other, Pin) and other.id == self.id

    def __hash__(self):
        return self.id


class _Pins:
    pass


pin = _Pins()
for _n in range(28):
    setattr(pin, "GPIO%d" % _n, Pin(_n))


def delay_us(us):
    import _tfhal
    _tfhal.sleepUs(us)
`,

  'board/__init__.py': `"""Blinka's board module for the Raspberry Pi 40-pin header (BCM numbering)."""
from microcontroller import pin as _pin

board_id = "RASPBERRY_PI_4B"

for _n in range(28):
    globals()["D%d" % _n] = getattr(_pin, "GPIO%d" % _n)

SDA = D2
SCL = D3
CE1 = D7
CE0 = D8
MISO = D9
MOSI = D10
SCLK = D11
SCK = D11
TXD = D14
RXD = D15
TX = D14
RX = D15
MISO_1 = D19
MOSI_1 = D20
SCLK_1 = D21

_i2c = None
_spi = None


def I2C():
    """The header's I2C bus (GPIO2 SDA, GPIO3 SCL)."""
    global _i2c
    if _i2c is None:
        import busio
        _i2c = busio.I2C(SCL, SDA)
    return _i2c


def SPI():
    """The header's SPI0 bus (GPIO11 SCLK, GPIO10 MOSI, GPIO9 MISO)."""
    global _spi
    if _spi is None:
        import busio
        _spi = busio.SPI(SCLK, MOSI, MISO)
    return _spi
`,

  'digitalio/__init__.py': `"""CircuitPython digitalio on the simulator."""
import _tfhal


class Direction:
    INPUT = "INPUT"
    OUTPUT = "OUTPUT"


class Pull:
    UP = "UP"
    DOWN = "DOWN"


class DriveMode:
    PUSH_PULL = "PUSH_PULL"
    OPEN_DRAIN = "OPEN_DRAIN"


class DigitalInOut:
    def __init__(self, pin):
        self._pin = pin.id
        self._direction = Direction.INPUT
        self._pull = None
        self._drive_mode = DriveMode.PUSH_PULL
        self._value = False
        _tfhal.pinMode(self._pin, 0)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.deinit()

    def deinit(self):
        _tfhal.pinMode(self._pin, 0)

    def switch_to_output(self, value=False, drive_mode=DriveMode.PUSH_PULL):
        self._direction = Direction.OUTPUT
        self._drive_mode = drive_mode
        self._value = bool(value)
        _tfhal.digitalWrite(self._pin, 1 if value else 0)
        _tfhal.pinMode(self._pin, 4 if drive_mode == DriveMode.OPEN_DRAIN else 1)

    def switch_to_input(self, pull=None):
        self._direction = Direction.INPUT
        self.pull = pull

    @property
    def direction(self):
        return self._direction

    @direction.setter
    def direction(self, value):
        if value == Direction.OUTPUT:
            self.switch_to_output(self._value, self._drive_mode)
        elif value == Direction.INPUT:
            self.switch_to_input(self._pull)
        else:
            raise ValueError("Invalid direction")

    @property
    def value(self):
        if self._direction == Direction.OUTPUT:
            return self._value
        return bool(_tfhal.digitalRead(self._pin))

    @value.setter
    def value(self, v):
        if self._direction != Direction.OUTPUT:
            raise AttributeError("Cannot set value when direction is input.")
        self._value = bool(v)
        _tfhal.digitalWrite(self._pin, 1 if v else 0)

    @property
    def pull(self):
        return self._pull

    @pull.setter
    def pull(self, pull):
        if self._direction == Direction.OUTPUT:
            raise AttributeError("Pull not used when direction is output.")
        self._pull = pull
        _tfhal.pinMode(self._pin, 2 if pull == Pull.UP else 3 if pull == Pull.DOWN else 0)

    @property
    def drive_mode(self):
        return self._drive_mode

    @drive_mode.setter
    def drive_mode(self, mode):
        self.switch_to_output(self._value, mode)
`,

  'busio/__init__.py': `"""CircuitPython busio on the simulator: the Pi's I2C1, SPI0 and UART."""
import _tfhal


class _Lockable:
    _locked = False

    def try_lock(self):
        if self._locked:
            return False
        self._locked = True
        return True

    def unlock(self):
        self._locked = False

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.deinit()

    def deinit(self):
        pass


def _span(buf, start, end):
    return start, len(buf) if end is None else end


class I2C(_Lockable):
    def __init__(self, scl, sda, *, frequency=100000, timeout=255):
        self.frequency = frequency

    def scan(self):
        return [a for a in range(0x08, 0x78) if not _tfhal.i2cWrite(1, a, b"", True)]

    def writeto(self, address, buffer, *, start=0, end=None, stop=True):
        start, end = _span(buffer, start, end)
        if _tfhal.i2cWrite(1, address, bytes(buffer[start:end]), stop):
            raise OSError(19, "No such device")

    def readfrom_into(self, address, buffer, *, start=0, end=None, stop=True):
        start, end = _span(buffer, start, end)
        n = end - start
        data = bytes(_tfhal.i2cRead(1, address, n, stop).to_py())
        if len(data) < n:
            raise OSError(19, "No such device")
        buffer[start:end] = data

    def writeto_then_readfrom(self, address, buffer_out, buffer_in, *, out_start=0, out_end=None, in_start=0, in_end=None, stop=False):
        out_start, out_end = _span(buffer_out, out_start, out_end)
        if _tfhal.i2cWrite(1, address, bytes(buffer_out[out_start:out_end]), False):
            raise OSError(19, "No such device")
        self.readfrom_into(address, buffer_in, start=in_start, end=in_end)


class SPI(_Lockable):
    def __init__(self, clock, MOSI=None, MISO=None):
        self.frequency = 1000000
        self.polarity = 0
        self.phase = 0
        self.bits = 8

    def configure(self, *, baudrate=100000, polarity=0, phase=0, bits=8):
        self.frequency = baudrate
        self.polarity = polarity
        self.phase = phase
        self.bits = bits

    def _transfer(self, out):
        _tfhal.spiBegin(self.frequency)
        return bytes(_tfhal.spiTransfer(0, bytes(out)).to_py())

    def write(self, buffer, *, start=0, end=None):
        start, end = _span(buffer, start, end)
        self._transfer(buffer[start:end])

    def readinto(self, buffer, *, start=0, end=None, write_value=0):
        start, end = _span(buffer, start, end)
        buffer[start:end] = self._transfer(bytes([write_value]) * (end - start))

    def write_readinto(self, buffer_out, buffer_in, *, out_start=0, out_end=None, in_start=0, in_end=None):
        out_start, out_end = _span(buffer_out, out_start, out_end)
        in_start, in_end = _span(buffer_in, in_start, in_end)
        got = self._transfer(buffer_out[out_start:out_end])
        buffer_in[in_start:in_end] = got[: in_end - in_start]


class UART(_Lockable):
    class Parity:
        ODD = "ODD"
        EVEN = "EVEN"

    def __init__(self, tx=None, rx=None, *, baudrate=9600, bits=8, parity=None, stop=1, timeout=1, receiver_buffer_size=64):
        self.baudrate = baudrate
        self.timeout = timeout
        self._port = 1

    @property
    def in_waiting(self):
        return _tfhal.serialAvailable(self._port)

    def read(self, nbytes=None):
        out = bytearray()
        waited = 0.0
        while nbytes is None or len(out) < nbytes:
            b = _tfhal.serialRead(self._port, False)
            if b < 0:
                if out and nbytes is None or waited >= self.timeout:
                    break
                _tfhal.sleepUs(1000)
                waited += 0.001
                continue
            out.append(b)
        return bytes(out) if out else None

    def readinto(self, buf):
        data = self.read(len(buf))
        if not data:
            return None
        buf[: len(data)] = data
        return len(data)

    def readline(self):
        out = bytearray()
        waited = 0.0
        while True:
            b = _tfhal.serialRead(self._port, False)
            if b < 0:
                if waited >= self.timeout:
                    break
                _tfhal.sleepUs(1000)
                waited += 0.001
                continue
            out.append(b)
            if b == 10:
                break
        return bytes(out) if out else None

    def write(self, buf):
        _tfhal.serialWrite(self._port, bytes(buf))
        return len(buf)

    def reset_input_buffer(self):
        while _tfhal.serialRead(self._port, False) >= 0:
            pass
`,

  'pwmio/__init__.py': `"""CircuitPython pwmio on the simulator (duty_cycle is 16-bit)."""
import _tfhal


class PWMOut:
    def __init__(self, pin, *, duty_cycle=0, frequency=500, variable_frequency=False):
        self._pin = pin.id
        self._duty = int(duty_cycle)
        self._freq = int(frequency)
        self.variable_frequency = variable_frequency
        self._apply()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.deinit()

    def deinit(self):
        _tfhal.pwm(self._pin, 0, 0)

    def _apply(self):
        _tfhal.pwm(self._pin, self._freq, self._duty / 65535.0)

    @property
    def duty_cycle(self):
        return self._duty

    @duty_cycle.setter
    def duty_cycle(self, value):
        if not 0 <= value <= 65535:
            raise ValueError("Out of range")
        self._duty = int(value)
        self._apply()

    @property
    def frequency(self):
        return self._freq

    @frequency.setter
    def frequency(self, value):
        self._freq = int(value)
        self._apply()
`,

  'adafruit_bus_device/__init__.py': `"""adafruit_bus_device: I2CDevice and SPIDevice, as the CircuitPython drivers use them."""
`,

  'adafruit_bus_device/i2c_device.py': `"""adafruit_bus_device.i2c_device on the simulator."""


class I2CDevice:
    def __init__(self, i2c, device_address, probe=True):
        self.i2c = i2c
        self.device_address = device_address
        if probe:
            try:
                i2c.writeto(device_address, b"")
            except OSError:
                raise ValueError("No I2C device at address: 0x%x" % device_address)

    def readinto(self, buf, *, start=0, end=None):
        self.i2c.readfrom_into(self.device_address, buf, start=start, end=end)

    def write(self, buf, *, start=0, end=None):
        self.i2c.writeto(self.device_address, buf, start=start, end=end)

    def write_then_readinto(self, out_buffer, in_buffer, *, out_start=0, out_end=None, in_start=0, in_end=None):
        self.i2c.writeto_then_readfrom(self.device_address, out_buffer, in_buffer, out_start=out_start, out_end=out_end, in_start=in_start, in_end=in_end)

    def __enter__(self):
        self.i2c.try_lock()
        return self

    def __exit__(self, *args):
        self.i2c.unlock()
        return False
`,

  'adafruit_bus_device/spi_device.py': `"""adafruit_bus_device.spi_device on the simulator."""


class SPIDevice:
    def __init__(self, spi, chip_select=None, *, cs_active_value=False, baudrate=100000, polarity=0, phase=0, extra_clocks=0):
        self.spi = spi
        self.chip_select = chip_select
        self.cs_active_value = cs_active_value
        self.baudrate = baudrate
        self.polarity = polarity
        self.phase = phase
        self.extra_clocks = extra_clocks
        if chip_select is not None:
            chip_select.switch_to_output(value=not cs_active_value)

    def __enter__(self):
        self.spi.try_lock()
        self.spi.configure(baudrate=self.baudrate, polarity=self.polarity, phase=self.phase)
        if self.chip_select is not None:
            self.chip_select.value = self.cs_active_value
        return self.spi

    def __exit__(self, *args):
        if self.chip_select is not None:
            self.chip_select.value = not self.cs_active_value
        self.spi.unlock()
        return False
`,
};
