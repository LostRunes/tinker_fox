// MicroPython networking for the Pico W (and other MicroPython boards): network.WLAN joins the simulator's
// virtual access point, and socket / ssl / requests / umqtt.simple run over the same network worker as the
// ESP32 core (real TCP, TLS done by the simulator, UDP, servers forwarded to this computer).
export const PY_NETWORK: Record<string, string> = {
  'network/__init__.py': `"""MicroPython's network module: a WLAN interface on the simulator's virtual access point."""
import _tfhal

STA_IF = 0
AP_IF = 1
STAT_IDLE = 0
STAT_CONNECTING = 1
STAT_WRONG_PASSWORD = -3
STAT_NO_AP_FOUND = -2
STAT_CONNECT_FAIL = -1
STAT_GOT_IP = 3
AUTH_OPEN = 0
AUTH_WPA2_PSK = 3

_hostname = "PicoW"


def hostname(name=None):
    global _hostname
    if name is None:
        return _hostname
    _hostname = name


def country(code=None):
    return "XX" if code is None else None


class WLAN:
    # Joining takes about a second, as on the real chip; any network name and password work.
    def __init__(self, interface=STA_IF):
        self._if = interface
        self._active = False
        self._connect_at = None
        self._ssid = None

    def active(self, on=None):
        if on is None:
            return self._active
        self._active = bool(on)
        if not on:
            self._connect_at = None

    def connect(self, ssid=None, key=None, **kwargs):
        self._active = True
        self._ssid = ssid
        self._connect_at = _tfhal.now() + 1.0

    def disconnect(self):
        self._connect_at = None

    def isconnected(self):
        if self._if == AP_IF:
            return self._active
        return self._connect_at is not None and _tfhal.now() >= self._connect_at

    def status(self, param=None):
        if param == "rssi":
            return -45
        if self.isconnected():
            return STAT_GOT_IP
        return STAT_CONNECTING if self._connect_at is not None else STAT_IDLE

    def ifconfig(self, config=None):
        if self._if == AP_IF:
            return ("192.168.4.1", "255.255.255.0", "192.168.4.1", "8.8.8.8")
        if not self.isconnected():
            return ("0.0.0.0", "0.0.0.0", "0.0.0.0", "0.0.0.0")
        return ("192.168.1.60", "255.255.255.0", "192.168.1.1", "8.8.8.8")

    def ipconfig(self, key):
        addr, mask, gw, dns = self.ifconfig()
        return {"addr4": (addr, mask), "gw4": gw, "dhcp4": True}.get(key)

    def config(self, *args, **kwargs):
        if not args:
            return None
        key = args[0]
        if key == "mac":
            return bytes([0x28, 0xCD, 0xC1, 0x0F, 0x12, 0x34])
        if key in ("ssid", "essid"):
            return self._ssid or "TinkerFox-WiFi"
        if key == "channel":
            return 6
        if key == "hostname":
            return _hostname
        return None

    def scan(self):
        return [(b"TinkerFox-WiFi", bytes([2, 0, 0, 0, 0, 1]), 6, -45, AUTH_WPA2_PSK, False)]
`,

  'usocket/__init__.py': `"""MicroPython's socket module on the simulator's network: TCP clients and servers, UDP; TLS via ssl."""
import _tfhal

AF_INET = 2
AF_INET6 = 10
SOCK_STREAM = 1
SOCK_DGRAM = 2
SOCK_RAW = 3
SOL_SOCKET = 1
SO_REUSEADDR = 4
IPPROTO_IP = 0
IPPROTO_TCP = 6
IPPROTO_UDP = 17

_FREE, _CONNECTING, _OPEN, _CLOSED, _FAILED = 0, 1, 2, 3, 4
_NL = bytes([10])
_taken = set()
_listeners = set()


def _take():
    for s in range(7, -1, -1):
        if s not in _taken and _tfhal.netState(s) == _FREE:
            _taken.add(s)
            return s
    raise OSError(23, "ENFILE")


def _wait(ready, timeout):
    # Lets simulated time pass while waiting, as a real network wait does.
    waited = 0.0
    while not ready():
        if timeout is not None and waited >= timeout:
            return False
        _tfhal.sleepUs(1000)
        waited += 0.001
    return True


def getaddrinfo(host, port, af=0, type=0, proto=0, flags=0):
    return [(AF_INET, type or SOCK_STREAM, proto, "", (host, port))]


def inet_ntop(af, packed):
    return ".".join(str(b) for b in packed)


def inet_pton(af, text):
    return bytes(int(p) for p in text.split("."))


class socket:
    def __init__(self, af=AF_INET, type=SOCK_STREAM, proto=0, fileno=None):
        self.type = type
        self._s = -1 if fileno is None else fileno
        if fileno is not None:
            _taken.add(fileno)
        self._timeout = None
        self._listener = -1
        self._port = 0
        self._peer = None

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def settimeout(self, t):
        self._timeout = t

    def setblocking(self, flag):
        self._timeout = None if flag else 0

    def setsockopt(self, *args):
        pass

    def fileno(self):
        return self._s

    def _open(self, host, port, tls):
        if self._s < 0:
            self._s = _take()
        _tfhal.netConnect(self._s, host, port, tls)
        limit = 30 if self._timeout is None else max(self._timeout, 5)
        _wait(lambda: _tfhal.netState(self._s) != _CONNECTING, limit)
        if _tfhal.netState(self._s) != _OPEN:
            self.close()
            raise OSError(113, "ECONNABORTED")
        self._peer = (host, port)

    def connect(self, address):
        host, port = address[0], address[1]
        if self.type == SOCK_DGRAM:
            self._peer = (host, port)
            return
        self._open(host, port, False)

    def send(self, data):
        if self.type == SOCK_DGRAM:
            return self.sendto(data, self._peer)
        data = data.encode() if isinstance(data, str) else bytes(data)
        if self._s < 0 or _tfhal.netState(self._s) != _OPEN:
            raise OSError(128, "ENOTCONN")
        return _tfhal.netSend(self._s, data)

    def sendall(self, data):
        self.send(data)

    def write(self, data):
        return self.send(data)

    def recv(self, n):
        if self.type == SOCK_DGRAM:
            return self.recvfrom(n)[0]
        if self._s < 0:
            raise OSError(9, "EBADF")
        t = self._timeout
        done = lambda: _tfhal.netAvailable(self._s) > 0 or _tfhal.netState(self._s) != _OPEN
        if not _wait(done, 30 if t is None else t) and t is not None:
            raise OSError(110, "ETIMEDOUT")
        return bytes(_tfhal.netRead(self._s, n, False).to_py())

    def read(self, n=-1):
        out = b""
        while n is None or n < 0 or len(out) < n:
            chunk = self.recv(4096 if n is None or n < 0 else n - len(out))
            if not chunk:
                break
            out += chunk
        return out

    def readinto(self, buf, nbytes=None):
        data = self.read(len(buf) if nbytes is None else nbytes)
        buf[: len(data)] = data
        return len(data)

    def readline(self):
        out = b""
        while not out.endswith(_NL):
            chunk = self.recv(1)
            if not chunk:
                break
            out += chunk
        return out

    def makefile(self, mode="rb", buffering=0):
        return self

    def close(self):
        if self._s >= 0:
            _tfhal.netClose(self._s)
            _taken.discard(self._s)
            self._s = -1
        if self._listener >= 0:
            _listeners.discard(self._listener)
            self._listener = -1

    def bind(self, address):
        self._port = address[1]
        if self.type == SOCK_DGRAM:
            self._udp()

    def listen(self, backlog=1):
        for listener in range(4):
            if listener not in _listeners:
                _listeners.add(listener)
                self._listener = listener
                break
        else:
            raise OSError(23, "ENFILE")
        _tfhal.netListen(self._listener, self._port or 80)

    def accept(self):
        got = []

        def ready():
            s = _tfhal.netAccept(self._listener)
            if s >= 0:
                got.append(s)
            return bool(got)

        if not _wait(ready, self._timeout):
            raise OSError(110, "ETIMEDOUT")
        return socket(AF_INET, SOCK_STREAM, 0, got[0]), ("192.168.1.50", 50000)

    def _udp(self):
        if self._s < 0:
            self._s = _take()
            _tfhal.netUdp(self._s, self._port)
            _wait(lambda: _tfhal.netState(self._s) != _CONNECTING, 5)

    def sendto(self, data, address):
        self._udp()
        data = data.encode() if isinstance(data, str) else bytes(data)
        _tfhal.netSendTo(self._s, address[0], address[1], data)
        return len(data)

    def recvfrom(self, n):
        self._udp()
        t = self._timeout
        if not _wait(lambda: _tfhal.netAvailable(self._s) >= 8, 30 if t is None else t):
            raise OSError(110, "ETIMEDOUT")
        head = bytes(_tfhal.netRead(self._s, 8, False).to_py())
        size = (head[0] << 8) | head[1]
        data = bytes(_tfhal.netRead(self._s, size, False).to_py())
        return data[:n], ("%d.%d.%d.%d" % tuple(head[2:6]), (head[6] << 8) | head[7])
`,

  'ussl/__init__.py': `"""MicroPython's ssl module: TLS is done by the simulator, so wrapping reopens the connection with TLS."""
import usocket

CERT_NONE = 0
CERT_OPTIONAL = 1
CERT_REQUIRED = 2
PROTOCOL_TLS_CLIENT = 16
PROTOCOL_TLS_SERVER = 17


def wrap_socket(sock, server_side=False, key=None, cert=None, cert_reqs=CERT_NONE, cadata=None, server_hostname=None, do_handshake=True):
    host, port = sock._peer
    timeout = sock._timeout
    sock.close()
    s = usocket.socket()
    s._timeout = timeout
    s._open(server_hostname or host, port, True)
    return s


class SSLContext:
    def __init__(self, protocol=PROTOCOL_TLS_CLIENT):
        self.verify_mode = CERT_NONE

    def wrap_socket(self, sock, server_side=False, do_handshake_on_connect=True, server_hostname=None):
        return wrap_socket(sock, server_hostname=server_hostname)

    def load_cert_chain(self, certfile, keyfile=None):
        pass

    def load_verify_locations(self, cafile=None, cadata=None):
        pass
`,

  'urequests/__init__.py': `"""MicroPython's requests / urequests: HTTP and HTTPS over the simulator's network."""
import usocket
import ujson

_CRLF = chr(13) + chr(10)


class RequestException(OSError):
    pass


class HTTPError(RequestException):
    pass


class ConnectionError(RequestException):
    pass


class Timeout(RequestException):
    pass


class exceptions:
    RequestException = RequestException
    HTTPError = HTTPError
    ConnectionError = ConnectionError
    Timeout = Timeout


def _quote(s):
    safe = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.~"
    return "".join(c if c in safe else "".join("%%%02X" % b for b in c.encode()) for c in str(s))


class Response:
    def __init__(self, status_code, reason, headers, content):
        self.status_code = status_code
        self.reason = reason
        self.headers = headers
        self.content = content
        self.encoding = "utf-8"
        self.url = ""

    @property
    def ok(self):
        return self.status_code < 400

    def raise_for_status(self):
        if self.status_code >= 400:
            raise HTTPError("%d %s for url: %s" % (self.status_code, self.reason, self.url))

    @property
    def text(self):
        return self.content.decode(self.encoding)

    def json(self):
        return ujson.loads(self.content)

    def close(self):
        pass


def _dechunk(body):
    out = b""
    while body:
        line, _, rest = body.partition(_CRLF.encode())
        size = int(line.split(b";")[0].strip() or b"0", 16)
        if size == 0:
            break
        out += rest[:size]
        body = rest[size + 2:]
    return out


def request(method, url, data=None, json=None, headers=None, stream=None, auth=None, timeout=None, parse_headers=True, params=None):
    if params:
        query = "&".join("%s=%s" % (_quote(k), _quote(v)) for k, v in params.items())
        url += ("&" if "?" in url else "?") + query
    full_url = url
    proto, _, rest = url.partition("://")
    if not rest:
        raise ValueError("Unsupported URL: " + url)
    hostport, slash, path = rest.partition("/")
    host, _, port = hostport.partition(":")
    tls = proto == "https"
    port = int(port) if port else (443 if tls else 80)
    headers = dict(headers or {})
    if json is not None:
        data = ujson.dumps(json)
        headers.setdefault("Content-Type", "application/json")
    if isinstance(data, str):
        data = data.encode()
    s = usocket.socket()
    s.settimeout(timeout)
    try:
        s._open(host, port, tls)
    except OSError as e:
        raise ConnectionError("can't connect to %s:%d (%s)" % (host, port, e))
    try:
        lines = ["%s /%s HTTP/1.0" % (method, path), "Host: %s" % host, "Connection: close"]
        if data:
            lines.append("Content-Length: %d" % len(data))
        for k, v in headers.items():
            lines.append("%s: %s" % (k, v))
        s.send((_CRLF.join(lines) + _CRLF + _CRLF).encode())
        if data:
            s.send(data)
        raw = s.read()
    finally:
        s.close()
    head, _, body = raw.partition((_CRLF + _CRLF).encode())
    head_lines = head.decode().split(_CRLF)
    status = head_lines[0].split(" ", 2)
    resp_headers = {}
    for line in head_lines[1:]:
        k, _, v = line.partition(":")
        resp_headers[k.strip()] = v.strip()
    if resp_headers.get("Transfer-Encoding", resp_headers.get("transfer-encoding", "")).lower() == "chunked":
        body = _dechunk(body)
    resp = Response(int(status[1]), status[2] if len(status) > 2 else "", resp_headers, body)
    resp.url = full_url
    return resp


def get(url, **kw):
    return request("GET", url, **kw)


def post(url, **kw):
    return request("POST", url, **kw)


def put(url, **kw):
    return request("PUT", url, **kw)


def patch(url, **kw):
    return request("PATCH", url, **kw)


def delete(url, **kw):
    return request("DELETE", url, **kw)


def head(url, **kw):
    return request("HEAD", url, **kw)
`,

  'umqtt/__init__.py': `"""MicroPython's umqtt."""
`,

  'umqtt/simple.py': `"""umqtt.simple: an MQTT 3.1.1 client over the simulator's network (QoS 0 and 1)."""
import usocket
import ustruct


class MQTTException(Exception):
    pass


class MQTTClient:
    def __init__(self, client_id, server, port=0, user=None, password=None, keepalive=0, ssl=False, ssl_params=None):
        self.client_id = client_id.encode() if isinstance(client_id, str) else client_id
        self.server = server
        self.port = port or (8883 if ssl else 1883)
        self.user = user
        self.pswd = password
        self.keepalive = keepalive
        self.ssl = ssl
        self.sock = None
        self.pid = 0
        self.cb = None
        self.lw_topic = None
        self.lw_msg = None
        self.lw_qos = 0
        self.lw_retain = False

    @staticmethod
    def _b(x):
        return x.encode() if isinstance(x, str) else bytes(x)

    def _send_str(self, s):
        s = self._b(s)
        self.sock.write(ustruct.pack("!H", len(s)))
        self.sock.write(s)

    def _recv_len(self):
        n = 0
        shift = 0
        while True:
            b = self.sock.read(1)[0]
            n |= (b & 0x7F) << shift
            if not b & 0x80:
                return n
            shift += 7

    def _write_len(self, pkt, i, size):
        while size > 0x7F:
            pkt[i] = (size & 0x7F) | 0x80
            size >>= 7
            i += 1
        pkt[i] = size
        return i + 1

    def set_callback(self, f):
        self.cb = f

    def set_last_will(self, topic, msg, retain=False, qos=0):
        self.lw_topic = self._b(topic)
        self.lw_msg = self._b(msg)
        self.lw_qos = qos
        self.lw_retain = retain

    def connect(self, clean_session=True, timeout=None):
        self.sock = usocket.socket()
        self.sock.settimeout(timeout)
        self.sock._open(self.server, self.port, self.ssl)
        premsg = bytearray([0x10, 0, 0, 0, 0, 0])
        msg = bytearray([0, 4]) + b"MQTT" + bytearray([4, 2, 0, 0])
        size = 10 + 2 + len(self.client_id)
        msg[7] = 2 if clean_session else 0
        msg[8] = (self.keepalive >> 8) & 0xFF
        msg[9] = self.keepalive & 0xFF
        if self.user is not None:
            size += 2 + len(self._b(self.user)) + 2 + len(self._b(self.pswd or b""))
            msg[7] |= 0xC0
        if self.lw_topic:
            size += 2 + len(self.lw_topic) + 2 + len(self.lw_msg)
            msg[7] |= 0x4 | (self.lw_qos & 0x1) << 3 | (self.lw_qos & 0x2) << 3
            msg[7] |= self.lw_retain << 5
        i = self._write_len(premsg, 1, size)
        self.sock.write(premsg[:i])
        self.sock.write(msg)
        self._send_str(self.client_id)
        if self.lw_topic:
            self._send_str(self.lw_topic)
            self._send_str(self.lw_msg)
        if self.user is not None:
            self._send_str(self.user)
            self._send_str(self.pswd or b"")
        resp = self.sock.read(4)
        if len(resp) < 4 or resp[0] != 0x20 or resp[1] != 0x02:
            raise MQTTException("bad CONNACK")
        if resp[3] != 0:
            raise MQTTException(resp[3])
        return resp[2] & 1

    def disconnect(self):
        self.sock.write(bytes([0xE0, 0]))
        self.sock.close()

    def ping(self):
        self.sock.write(bytes([0xC0, 0]))

    def publish(self, topic, msg, retain=False, qos=0):
        topic = self._b(topic)
        msg = self._b(msg)
        pkt = bytearray([0x30 | qos << 1 | retain, 0, 0, 0, 0])
        size = 2 + len(topic) + len(msg)
        if qos > 0:
            size += 2
        i = self._write_len(pkt, 1, size)
        self.sock.write(pkt[:i])
        self._send_str(topic)
        if qos > 0:
            self.pid += 1
            self.sock.write(ustruct.pack("!H", self.pid))
        self.sock.write(msg)
        if qos == 1:
            while True:
                op = self.wait_msg()
                if op == 0x40:
                    self.sock.read(3)
                    return

    def subscribe(self, topic, qos=0):
        topic = self._b(topic)
        self.pid += 1
        pkt = bytearray([0x82, 0, 0, 0, 0])
        i = self._write_len(pkt, 1, 2 + 2 + len(topic) + 1)
        self.sock.write(pkt[:i])
        self.sock.write(ustruct.pack("!H", self.pid))
        self._send_str(topic)
        self.sock.write(bytes([qos]))
        while True:
            op = self.wait_msg()
            if op == 0x90:
                resp = self.sock.read(4)
                if resp[3] == 0x80:
                    raise MQTTException(resp[3])
                return

    def wait_msg(self):
        res = self.sock.read(1)
        if not res:
            return None
        op = res[0]
        if op == 0xD0:  # PINGRESP
            self.sock.read(1)
            return None
        if op & 0xF0 != 0x30:
            return op
        size = self._recv_len()
        topic_len = ustruct.unpack("!H", self.sock.read(2))[0]
        topic = self.sock.read(topic_len)
        size -= topic_len + 2
        if op & 6:
            pid = ustruct.unpack("!H", self.sock.read(2))[0]
            size -= 2
        msg = self.sock.read(size)
        if self.cb:
            self.cb(topic, msg)
        if op & 6 == 2:
            self.sock.write(bytes([0x40, 0x02]) + ustruct.pack("!H", pid))
        return op

    def check_msg(self):
        # Non-blocking: only read when something has arrived.
        import _tfhal
        if self.sock._s >= 0 and _tfhal.netAvailable(self.sock._s) == 0:
            _tfhal.sleepUs(100)
            return None
        return self.wait_msg()
`,

  'rp2/__init__.py': `"""The rp2 module (Pico): country() for Wi-Fi; PIO state machines aren't simulated."""


def country(code=None):
    return "XX" if code is None else None


class StateMachine:
    def __init__(self, *args, **kwargs):
        raise NotImplementedError("PIO state machines aren't simulated")
`,
};
