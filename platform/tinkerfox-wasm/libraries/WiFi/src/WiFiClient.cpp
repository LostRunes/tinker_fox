#include "WiFiClient.h"
#include "tf_hal.h"

// Socket table: one entry per HAL socket (0–7 outbound, 8–15 accepted), with a reference count
// shared by every WiFiClient copy.
static int refs[16];

/** Takes a free outbound socket number, or -1. */
static int takeOutbound() {
  for (int s = 0; s < TF_MAX_CLIENT_SOCKETS; s++)
    if (!refs[s] && tf_net_state(s) == TF_SOCK_FREE) {
      refs[s] = 1;
      return s;
    }
  return -1;
}

WiFiClient::WiFiClient(int sock) {
  if (sock >= 0 && sock < 16) {
    slot_ = sock;
    refs[sock]++;
  }
}

WiFiClient::WiFiClient(const WiFiClient &other) : arduino::Client(), slot_(other.slot_), timeoutMs_(other.timeoutMs_) {
  if (slot_ >= 0) refs[slot_]++;
}

WiFiClient &WiFiClient::operator=(const WiFiClient &other) {
  if (this == &other) return *this;
  release();
  slot_ = other.slot_;
  timeoutMs_ = other.timeoutMs_;
  if (slot_ >= 0) refs[slot_]++;
  return *this;
}

WiFiClient::~WiFiClient() { release(); }

void WiFiClient::release() {
  if (slot_ < 0) return;
  if (--refs[slot_] <= 0) {
    refs[slot_] = 0;
    tf_net_close(slot_);
  }
  slot_ = -1;
}

int WiFiClient::fd() const { return slot_; }

int WiFiClient::open(const char *host, uint16_t port, bool tls, int32_t timeoutMs) {
  release();
  int sock = takeOutbound();
  if (sock < 0) return 0;
  slot_ = sock;
  tf_net_connect(sock, host, (int)strlen(host), port, tls);
  // Wait for the real connection, letting simulated time pass meanwhile.
  unsigned long start = millis();
  for (;;) {
    int state = tf_net_state(sock);
    if (state == TF_SOCK_OPEN) return 1;
    if (state == TF_SOCK_FAILED || state == TF_SOCK_CLOSED || (long)(millis() - start) > timeoutMs) break;
    delay(1);
  }
  release();
  return 0;
}

int WiFiClient::connect(const char *host, uint16_t port) { return open(host, port, false, timeoutMs_); }
int WiFiClient::connect(const char *host, uint16_t port, int32_t timeoutMs) { return open(host, port, false, timeoutMs); }
int WiFiClient::connect(IPAddress ip, uint16_t port) { return connect(ip.toString().c_str(), port); }
int WiFiClient::connect(IPAddress ip, uint16_t port, int32_t timeoutMs) { return open(ip.toString().c_str(), port, false, timeoutMs); }

size_t WiFiClient::write(const uint8_t *buf, size_t size) {
  if (slot_ < 0 || !size) return 0;
  return (size_t)tf_net_send(slot_, buf, (int)size);
}

size_t WiFiClient::write(Stream &stream) {
  uint8_t buf[256];
  size_t total = 0;
  while (stream.available()) {
    size_t n = stream.readBytes(buf, sizeof buf);
    if (!n) break;
    total += write(buf, n);
  }
  return total;
}

int WiFiClient::available() {
  if (slot_ < 0) return 0;
  int n = tf_net_available(slot_);
  // Polling loops should let time (and the network) move on.
  if (!n) tf_sleep_us(10);
  return n;
}

int WiFiClient::read() {
  uint8_t b;
  return read(&b, 1) == 1 ? b : -1;
}

int WiFiClient::read(uint8_t *buf, size_t size) {
  if (slot_ < 0) return -1;
  int n = tf_net_read(slot_, buf, (int)size, 0);
  return n > 0 ? n : -1;
}

int WiFiClient::peek() {
  uint8_t b;
  if (slot_ < 0 || tf_net_read(slot_, &b, 1, 1) != 1) return -1;
  return b;
}

void WiFiClient::stop() { release(); }

uint8_t WiFiClient::connected() {
  if (slot_ < 0) return 0;
  int state = tf_net_state(slot_);
  return state == TF_SOCK_OPEN || (state == TF_SOCK_CLOSED && tf_net_available(slot_) > 0);
}
