#include "WiFiServer.h"
#include "tf_hal.h"

static int nextListener = 0;

void WiFiServer::begin(uint16_t port) {
  if (listener_ >= 0) return;
  if (nextListener >= TF_MAX_LISTENERS) return;
  port_ = port;
  listener_ = nextListener++;
  tf_net_listen(listener_, port_);
}

bool WiFiServer::hasClient() {
  if (listener_ < 0) return false;
  if (pending_ < 0) pending_ = tf_net_accept(listener_);
  if (pending_ < 0) tf_sleep_us(10);
  return pending_ >= 0;
}

WiFiClient WiFiServer::accept() {
  if (!hasClient()) return WiFiClient();
  WiFiClient client(pending_);
  pending_ = -1;
  return client;
}
