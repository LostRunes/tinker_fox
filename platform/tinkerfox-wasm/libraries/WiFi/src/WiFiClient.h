// TCP client. Copies share one socket (as in Arduino-ESP32); the last copy to go away closes it.
#pragma once
#include "Arduino.h"
#include "Client.h"
#include "IPAddress.h"

class WiFiClient : public arduino::Client {
 public:
  WiFiClient() {}
  /** Wraps a socket accepted by a WiFiServer. */
  explicit WiFiClient(int sock);
  WiFiClient(const WiFiClient &other);
  WiFiClient &operator=(const WiFiClient &other);
  ~WiFiClient();

  int connect(IPAddress ip, uint16_t port) override;
  int connect(const char *host, uint16_t port) override;
  int connect(IPAddress ip, uint16_t port, int32_t timeoutMs);
  int connect(const char *host, uint16_t port, int32_t timeoutMs);
  size_t write(uint8_t b) override { return write(&b, 1); }
  size_t write(const uint8_t *buf, size_t size) override;
  size_t write_P(PGM_P buf, size_t size) { return write((const uint8_t *)buf, size); }
  size_t write(Stream &stream);
  using Print::write;
  int available() override;
  int read() override;
  int read(uint8_t *buf, size_t size) override;
  int read(char *buf, size_t size) { return read((uint8_t *)buf, size); }
  int peek() override;
  void flush() override {}
  void stop() override;
  uint8_t connected() override;
  operator bool() override { return connected(); }
  bool operator==(const WiFiClient &other) const { return slot_ == other.slot_; }
  bool operator!=(const WiFiClient &other) const { return slot_ != other.slot_; }

  void setTimeout(uint32_t seconds) { timeoutMs_ = seconds * 1000; }
  void setConnectionTimeout(uint32_t ms) { timeoutMs_ = ms; }
  int setNoDelay(bool) { return 0; }
  int fd() const;
  IPAddress remoteIP() { return IPAddress(127, 0, 0, 1); }
  uint16_t remotePort() { return 0; }
  IPAddress localIP() { return IPAddress(192, 168, 1, 50); }
  uint16_t localPort() { return 0; }

 protected:
  /** Opens a connection, with TLS if `tls`. */
  int open(const char *host, uint16_t port, bool tls, int32_t timeoutMs);
  /** Index into the shared socket table (or -1). */
  int slot_ = -1;
  uint32_t timeoutMs_ = 3000;

 private:
  void release();
};
