#include "HTTPClient.h"

static String base64(const String &in) {
  static const char ABC[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  String out;
  const uint8_t *d = (const uint8_t *)in.c_str();
  size_t n = in.length();
  for (size_t i = 0; i < n; i += 3) {
    uint32_t v = (uint32_t)d[i] << 16 | (i + 1 < n ? (uint32_t)d[i + 1] << 8 : 0) | (i + 2 < n ? d[i + 2] : 0);
    out += ABC[(v >> 18) & 63];
    out += ABC[(v >> 12) & 63];
    out += i + 1 < n ? ABC[(v >> 6) & 63] : '=';
    out += i + 2 < n ? ABC[v & 63] : '=';
  }
  return out;
}

bool HTTPClient::parseUrl(const String &url) {
  String u = url;
  int scheme = u.indexOf("://");
  if (scheme < 0) return false;
  String proto = u.substring(0, scheme);
  proto.toLowerCase();
  https_ = proto == "https";
  if (!https_ && proto != "http") return false;
  u = u.substring(scheme + 3);
  int slash = u.indexOf('/');
  String hostPort = slash < 0 ? u : u.substring(0, slash);
  uri_ = slash < 0 ? String("/") : u.substring(slash);
  int at = hostPort.indexOf('@');
  if (at >= 0) {
    auth_ = base64(hostPort.substring(0, at));
    hostPort = hostPort.substring(at + 1);
  }
  int colon = hostPort.indexOf(':');
  if (colon >= 0) {
    host_ = hostPort.substring(0, colon);
    port_ = (uint16_t)hostPort.substring(colon + 1).toInt();
  } else {
    host_ = hostPort;
    port_ = https_ ? 443 : 80;
  }
  return host_.length() > 0;
}

bool HTTPClient::begin(const String &url) {
  end();
  external_ = false;
  if (!parseUrl(url)) return false;
  client_ = https_ ? &secure_ : &plain_;
  return true;
}

bool HTTPClient::begin(WiFiClient &client, const String &url) {
  end();
  if (!parseUrl(url)) return false;
  client_ = &client;
  external_ = true;
  return true;
}

bool HTTPClient::begin(const String &host, uint16_t port, const String &uri, bool https) {
  end();
  external_ = false;
  host_ = host;
  port_ = port;
  uri_ = uri;
  https_ = https;
  client_ = https_ ? &secure_ : &plain_;
  return true;
}

bool HTTPClient::begin(WiFiClient &client, const String &host, uint16_t port, const String &uri, bool https) {
  begin(host, port, uri, https);
  client_ = &client;
  external_ = true;
  return true;
}

void HTTPClient::end() {
  if (client_) client_->stop();
  client_ = nullptr;
  headers_ = "";
  body_ = "";
  size_ = -1;
}

void HTTPClient::setAuthorization(const char *user, const char *password) { auth_ = base64(String(user) + ":" + password); }
void HTTPClient::setAuthorization(const char *b64) { auth_ = b64; }

void HTTPClient::addHeader(const String &name, const String &value, bool first, bool) {
  String line = name + ": " + value + "\r\n";
  headers_ = first ? line + headers_ : headers_ + line;
}

void HTTPClient::collectHeaders(const char *keys[], const size_t count) {
  collectedCount_ = count < MAX_COLLECTED ? count : MAX_COLLECTED;
  for (size_t i = 0; i < collectedCount_; i++) {
    collectedNames_[i] = keys[i];
    collectedValues_[i] = "";
  }
}

String HTTPClient::header(const char *name) {
  for (size_t i = 0; i < collectedCount_; i++)
    if (collectedNames_[i].equalsIgnoreCase(name)) return collectedValues_[i];
  return String();
}
String HTTPClient::header(size_t i) { return i < collectedCount_ ? collectedValues_[i] : String(); }
String HTTPClient::headerName(size_t i) { return i < collectedCount_ ? collectedNames_[i] : String(); }
bool HTTPClient::hasHeader(const char *name) { return header(name).length() > 0; }

int HTTPClient::GET() { return sendRequest("GET"); }

int HTTPClient::sendRequest(const char *method, const uint8_t *payload, size_t size) {
  int code = requestOnce(method, payload, size);
  for (uint16_t hops = 0; hops < redirectLimit_ && follow_ != HTTPC_DISABLE_FOLLOW_REDIRECTS && location_.length() &&
                          (code == 301 || code == 302 || code == 303 || code == 307 || code == 308);
       hops++) {
    String next = location_;
    if (next.startsWith("/")) next = String(https_ ? "https://" : "http://") + host_ + ":" + port_ + next;
    if (!parseUrl(next)) break;
    if (!external_) client_ = https_ ? &secure_ : &plain_;
    bool keepMethod = code == 307 || code == 308 || follow_ == HTTPC_FORCE_FOLLOW_REDIRECTS;
    code = keepMethod ? requestOnce(method, payload, size) : requestOnce("GET", nullptr, 0);
  }
  return code;
}

bool HTTPClient::readLine(String &line) {
  line = "";
  unsigned long start = millis();
  while (millis() - start < timeoutMs_) {
    int c = client_->read();
    if (c < 0) {
      if (!client_->connected()) return line.length() > 0;
      delay(1);
      continue;
    }
    if (c == '\n') return true;
    if (c != '\r') line += (char)c;
  }
  return false;
}

int HTTPClient::requestOnce(const char *method, const uint8_t *payload, size_t size) {
  if (!client_) return HTTPC_ERROR_NOT_CONNECTED;
  body_ = "";
  location_ = "";
  size_ = -1;
  for (size_t i = 0; i < collectedCount_; i++) collectedValues_[i] = "";
  client_->setConnectionTimeout(timeoutMs_);
  if (!client_->connect(host_.c_str(), port_)) return HTTPC_ERROR_CONNECTION_REFUSED;

  String req = String(method) + " " + uri_ + " HTTP/1.1\r\nHost: " + host_;
  if ((https_ && port_ != 443) || (!https_ && port_ != 80)) req += ":" + String(port_);
  req += "\r\nUser-Agent: " + userAgent_ + "\r\nConnection: close\r\nAccept-Encoding: identity;q=1,chunked;q=0.1,*;q=0\r\n";
  if (auth_.length()) req += "Authorization: Basic " + auth_ + "\r\n";
  if (payload && size) req += "Content-Length: " + String((unsigned long)size) + "\r\n";
  else if (!strcmp(method, "POST") || !strcmp(method, "PUT") || !strcmp(method, "PATCH")) req += "Content-Length: 0\r\n";
  req += headers_ + "\r\n";
  if (client_->write((const uint8_t *)req.c_str(), req.length()) != req.length()) return HTTPC_ERROR_SEND_HEADER_FAILED;
  if (payload && size && client_->write(payload, size) != size) return HTTPC_ERROR_SEND_PAYLOAD_FAILED;

  String line;
  if (!readLine(line)) return HTTPC_ERROR_READ_TIMEOUT;
  if (!line.startsWith("HTTP/")) return HTTPC_ERROR_NO_HTTP_SERVER;
  int code = line.substring(line.indexOf(' ') + 1).toInt();
  bool chunked = false;
  while (readLine(line) && line.length()) {
    int colon = line.indexOf(':');
    if (colon < 0) continue;
    String name = line.substring(0, colon);
    String value = line.substring(colon + 1);
    value.trim();
    if (name.equalsIgnoreCase("Content-Length")) size_ = value.toInt();
    else if (name.equalsIgnoreCase("Transfer-Encoding") && value.equalsIgnoreCase("chunked")) chunked = true;
    else if (name.equalsIgnoreCase("Location")) location_ = value;
    for (size_t i = 0; i < collectedCount_; i++)
      if (collectedNames_[i].equalsIgnoreCase(name)) collectedValues_[i] = value;
  }

  // Read the whole body now (Connection: close), so getString() works after the request.
  unsigned long start = millis();
  auto readBytes = [&](long n) {
    while ((n < 0 || n > 0) && millis() - start < timeoutMs_) {
      int c = client_->read();
      if (c < 0) {
        if (!client_->connected()) break;
        delay(1);
        continue;
      }
      body_ += (char)c;
      if (n > 0) n--;
    }
  };
  if (chunked) {
    for (;;) {
      if (!readLine(line)) break;
      long n = strtol(line.c_str(), nullptr, 16);
      if (n <= 0) break;
      readBytes(n);
      readLine(line);  // the CRLF after the chunk
    }
    size_ = body_.length();
  } else {
    readBytes(size_ >= 0 ? size_ : -1);
    if (size_ < 0) size_ = body_.length();
  }
  client_->stop();
  return code;
}

int HTTPClient::writeToStream(Stream *stream) {
  if (!stream) return HTTPC_ERROR_NO_STREAM;
  return (int)stream->write((const uint8_t *)body_.c_str(), body_.length());
}

String HTTPClient::errorToString(int error) {
  switch (error) {
    case HTTPC_ERROR_CONNECTION_REFUSED: return "connection refused";
    case HTTPC_ERROR_SEND_HEADER_FAILED: return "send header failed";
    case HTTPC_ERROR_SEND_PAYLOAD_FAILED: return "send payload failed";
    case HTTPC_ERROR_NOT_CONNECTED: return "not connected";
    case HTTPC_ERROR_CONNECTION_LOST: return "connection lost";
    case HTTPC_ERROR_NO_STREAM: return "no stream";
    case HTTPC_ERROR_NO_HTTP_SERVER: return "no HTTP server";
    case HTTPC_ERROR_TOO_LESS_RAM: return "too less ram";
    case HTTPC_ERROR_ENCODING: return "Transfer-Encoding not supported";
    case HTTPC_ERROR_STREAM_WRITE: return "Stream write error";
    case HTTPC_ERROR_READ_TIMEOUT: return "read Timeout";
    default: return String();
  }
}
