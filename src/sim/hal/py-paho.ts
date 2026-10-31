// paho-mqtt on the Raspberry Pi (and other Python boards): a Client over the simulator's network, built on
// umqtt.simple (py-network.ts). loop_start() has no thread here; the client is serviced whenever the program
// sleeps (time.sleep runs the timers).
export const PY_PAHO: Record<string, string> = {
  'paho/__init__.py': `"""Eclipse Paho."""
`,

  'paho/mqtt/__init__.py': `"""Eclipse Paho MQTT."""
`,

  'paho/mqtt/client.py': `"""A paho-mqtt Client on the simulator's network (MQTT 3.1.1, QoS 0/1, v1 and v2 callback APIs)."""
import builtins
import _tfhal
from umqtt.simple import MQTTClient as _Umqtt

MQTTv31 = 3
MQTTv311 = 4
MQTT_ERR_SUCCESS = 0
MQTT_ERR_NO_CONN = 4
CONNACK_ACCEPTED = 0


class CallbackAPIVersion:
    VERSION1 = 1
    VERSION2 = 2


class MQTTMessage:
    def __init__(self, topic, payload, qos=0, retain=False):
        self.topic = topic
        self.payload = payload
        self.qos = qos
        self.retain = retain
        self.mid = 0


class MQTTMessageInfo:
    def __init__(self, mid, rc=MQTT_ERR_SUCCESS):
        self.mid = mid
        self.rc = rc

    def wait_for_publish(self, timeout=None):
        pass

    def is_published(self):
        return True

    def __iter__(self):
        return iter((self.rc, self.mid))


class Client:
    def __init__(self, *args, client_id="", clean_session=None, userdata=None, protocol=MQTTv311, transport="tcp", **kwargs):
        args = list(args)
        self._v2 = False
        if args and args[0] in (CallbackAPIVersion.VERSION1, CallbackAPIVersion.VERSION2):
            self._v2 = args.pop(0) == CallbackAPIVersion.VERSION2
        if "callback_api_version" in kwargs:
            self._v2 = kwargs.pop("callback_api_version") == CallbackAPIVersion.VERSION2
        if args:
            client_id = args.pop(0)
        self._client_id = client_id or "tinkerfox-pi"
        self._userdata = userdata
        self._user = None
        self._password = None
        self._tls = False
        self._mqtt = None
        self._mid = 0
        self._timer = None
        self.on_connect = None
        self.on_disconnect = None
        self.on_message = None
        self.on_publish = None
        self.on_subscribe = None
        self._topic_callbacks = {}

    def username_pw_set(self, username, password=None):
        self._user = username
        self._password = password

    def tls_set(self, *args, **kwargs):
        self._tls = True

    def tls_insecure_set(self, value):
        pass

    def user_data_set(self, userdata):
        self._userdata = userdata

    def message_callback_add(self, sub, callback):
        self._topic_callbacks[sub] = callback

    def is_connected(self):
        return self._mqtt is not None

    def connect(self, host, port=1883, keepalive=60, bind_address="", **kwargs):
        self._mqtt = _Umqtt(self._client_id, host, port, self._user, self._password, keepalive, ssl=self._tls)
        self._mqtt.set_callback(self._deliver)
        self._mqtt.connect()
        if self.on_connect:
            if self._v2:
                self.on_connect(self, self._userdata, {}, 0, None)
            else:
                self.on_connect(self, self._userdata, {}, 0)
        return MQTT_ERR_SUCCESS

    def reconnect(self):
        return MQTT_ERR_SUCCESS

    def disconnect(self, *args, **kwargs):
        if self._mqtt:
            self._mqtt.disconnect()
            self._mqtt = None
            if self.on_disconnect:
                if self._v2:
                    self.on_disconnect(self, self._userdata, {}, 0, None)
                else:
                    self.on_disconnect(self, self._userdata, 0)
        return MQTT_ERR_SUCCESS

    def _deliver(self, topic, payload):
        msg = MQTTMessage(topic.decode(), bytes(payload))
        cb = self._topic_callbacks.get(msg.topic) or self.on_message
        if cb:
            cb(self, self._userdata, msg)

    def publish(self, topic, payload=None, qos=0, retain=False, properties=None):
        if not self._mqtt:
            return MQTTMessageInfo(0, MQTT_ERR_NO_CONN)
        if payload is None:
            payload = b""
        elif isinstance(payload, (int, float)):
            payload = str(payload)
        self._mqtt.publish(topic, payload, retain, min(qos, 1))
        self._mid += 1
        if self.on_publish:
            if self._v2:
                self.on_publish(self, self._userdata, self._mid, 0, None)
            else:
                self.on_publish(self, self._userdata, self._mid)
        return MQTTMessageInfo(self._mid)

    def subscribe(self, topic, qos=0, **kwargs):
        if not self._mqtt:
            return (MQTT_ERR_NO_CONN, None)
        topics = topic if isinstance(topic, list) else [(topic, qos)]
        for t, q in topics:
            self._mqtt.subscribe(t, min(q, 1))
        self._mid += 1
        if self.on_subscribe:
            if self._v2:
                self.on_subscribe(self, self._userdata, self._mid, [0] * len(topics), None)
            else:
                self.on_subscribe(self, self._userdata, self._mid, tuple(q for _, q in topics))
        return (MQTT_ERR_SUCCESS, self._mid)

    def unsubscribe(self, topic, **kwargs):
        return (MQTT_ERR_SUCCESS, self._mid)

    def loop(self, timeout=1.0, max_packets=1):
        # Handles what has arrived, waiting up to timeout seconds for something to come in.
        if not self._mqtt:
            return MQTT_ERR_NO_CONN
        end = _tfhal.now() + timeout
        while self._mqtt:
            if self._mqtt.check_msg() is None and _tfhal.now() >= end:
                break
        return MQTT_ERR_SUCCESS

    def loop_forever(self, timeout=1.0, retry_first_connection=False):
        while self._mqtt:
            self.loop(timeout)

    def loop_start(self):
        if self._timer is None:
            self._timer = [_tfhal.now() + 0.01, 0.01, lambda: self._mqtt and self.loop(0)]
            builtins._tf_timers.append(self._timer)
        return MQTT_ERR_SUCCESS

    def loop_stop(self, force=False):
        if self._timer is not None and self._timer in builtins._tf_timers:
            builtins._tf_timers.remove(self._timer)
        self._timer = None
        return MQTT_ERR_SUCCESS
`,

  'paho/mqtt/publish.py': `"""paho.mqtt.publish: one-shot publishing."""
from paho.mqtt.client import Client


def _client(client_id, auth, tls):
    c = Client(client_id=client_id)
    if auth:
        c.username_pw_set(auth.get("username"), auth.get("password"))
    if tls:
        c.tls_set()
    return c


def single(topic, payload=None, qos=0, retain=False, hostname="localhost", port=1883, client_id="", keepalive=60, auth=None, tls=None, **kwargs):
    c = _client(client_id, auth, tls)
    c.connect(hostname, port, keepalive)
    c.publish(topic, payload, qos, retain)
    c.disconnect()


def multiple(msgs, hostname="localhost", port=1883, client_id="", keepalive=60, auth=None, tls=None, **kwargs):
    c = _client(client_id, auth, tls)
    c.connect(hostname, port, keepalive)
    for m in msgs:
        if isinstance(m, dict):
            c.publish(m["topic"], m.get("payload"), m.get("qos", 0), m.get("retain", False))
        else:
            c.publish(*m)
    c.disconnect()
`,
};
