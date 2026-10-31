// WiFiUDP over the simulator's network: one HAL socket (0–7) bound to a local port. Each received datagram sits in
// the socket's buffer framed as [length, source IPv4, source port] (see tf_hal.h); parsePacket() takes the next.
#pragma once
#include <string.h>
#include "Arduino.h"
#include "Udp.h"
#include "tf_hal.h"

class WiFiUDP : public arduino::UDP {
 public:
  WiFiUDP() = default;
  WiFiUDP(const WiFiUDP &) = delete;
  WiFiUDP &operator=(const WiFiUDP &) = delete;
  ~WiFiUDP() { stop(); }

  uint8_t begin(uint16_t port) override { return open(port); }
  uint8_t begin(IPAddress, uint16_t port) { return open(port); }
  uint8_t beginMulticast(IPAddress, uint16_t port) override { return open(port); }
  void stop() override {
    if (sock_ >= 0) tf_net_close(sock_);
    sock_ = -1;
    left_ = 0;
  }

  int beginPacket(IPAddress ip, uint16_t port) override { return beginPacket(ip.toString().c_str(), port); }
  int beginPacket(const char *host, uint16_t port) override {
    if (sock_ < 0 && !open(0)) return 0;
    strncpy(host_, host, sizeof host_ - 1);
    host_[sizeof host_ - 1] = 0;
    port_ = port;
    out_ = 0;
    return 1;
  }
  int endPacket() override {
    if (sock_ < 0) return 0;
    int sent = tf_net_sendto(sock_, host_, (int)strlen(host_), port_, out_buf_, (int)out_);
    out_ = 0;
    return sent >= 0 ? 1 : 0;
  }
  size_t write(uint8_t b) override { return write(&b, 1); }
  size_t write(const uint8_t *buf, size_t size) override {
    size_t n = size < sizeof out_buf_ - out_ ? size : sizeof out_buf_ - out_;
    memcpy(out_buf_ + out_, buf, n);
    out_ += n;
    return n;
  }
  using Print::write;

  int parsePacket() override {
    if (sock_ < 0) return 0;
    // Whatever is left of the previous datagram is discarded.
    while (left_ > 0) {
      uint8_t skip[64];
      int n = tf_net_read(sock_, skip, left_ < 64 ? left_ : 64, 0);
      if (n <= 0) break;
      left_ -= n;
    }
    left_ = 0;
    if (tf_net_available(sock_) < 8) {
      tf_sleep_us(10);  // polling loops let simulated time pass
      return 0;
    }
    uint8_t h[8];
    tf_net_read(sock_, h, 8, 0);
    left_ = (h[0] << 8) | h[1];
    remote_ip_ = IPAddress(h[2], h[3], h[4], h[5]);
    remote_port_ = (uint16_t)((h[6] << 8) | h[7]);
    return left_;
  }
  int available() override { return left_; }
  int read() override {
    uint8_t b;
    return read(&b, 1) == 1 ? b : -1;
  }
  int read(unsigned char *buf, size_t len) override {
    if (sock_ < 0 || left_ <= 0) return 0;
    int n = tf_net_read(sock_, buf, (int)len < left_ ? (int)len : left_, 0);
    left_ -= n;
    return n;
  }
  int read(char *buf, size_t len) override { return read((unsigned char *)buf, len); }
  int peek() override {
    uint8_t b;
    return left_ > 0 && tf_net_read(sock_, &b, 1, 1) == 1 ? b : -1;
  }
  void flush() override {}
  IPAddress remoteIP() override { return remote_ip_; }
  uint16_t remotePort() override { return remote_port_; }

 private:
  uint8_t open(uint16_t port) {
    stop();
    // Take a free socket from the top, away from the ones WiFiClient picks first.
    for (int s = TF_MAX_CLIENT_SOCKETS - 1; s >= 0; s--)
      if (tf_net_state(s) == TF_SOCK_FREE) {
        sock_ = s;
        break;
      }
    if (sock_ < 0) return 0;
    tf_net_udp(sock_, port);
    unsigned long start = millis();
    while (tf_net_state(sock_) == TF_SOCK_CONNECTING && millis() - start < 2000) delay(1);
    if (tf_net_state(sock_) != TF_SOCK_OPEN) {
      stop();
      return 0;
    }
    return 1;
  }

  int sock_ = -1;
  int left_ = 0;
  char host_[64] = {0};
  uint16_t port_ = 0;
  uint8_t out_buf_[1472];
  size_t out_ = 0;
  IPAddress remote_ip_;
  uint16_t remote_port_ = 0;
};
