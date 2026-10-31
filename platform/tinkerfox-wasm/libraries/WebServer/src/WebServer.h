// HTTP server with Arduino-ESP32's WebServer API, on top of WiFiServer. One request per
// connection (responses close the connection). Reach it from a browser at the address the
// simulator prints in the Serial Monitor.
#pragma once
#include <functional>
#include "Arduino.h"
#include "WiFi.h"

typedef enum { HTTP_ANY = 0, HTTP_GET = 1, HTTP_HEAD = 2, HTTP_POST = 3, HTTP_PUT = 4, HTTP_PATCH = 5, HTTP_DELETE = 6, HTTP_OPTIONS = 7 } HTTPMethod;
#define CONTENT_LENGTH_UNKNOWN ((size_t)-1)
#define CONTENT_LENGTH_NOT_SET ((size_t)-2)

class WebServer {
 public:
  typedef std::function<void(void)> THandlerFunction;

  explicit WebServer(int port = 80) : server_(port) {}
  void begin() { server_.begin(); }
  void begin(uint16_t port) { server_.begin(port); }
  void close() { server_.close(); }
  void stop() { server_.stop(); }
  void handleClient();

  void on(const String &uri, THandlerFunction handler) { on(uri, HTTP_ANY, handler); }
  void on(const String &uri, HTTPMethod method, THandlerFunction handler);
  void on(const String &uri, HTTPMethod method, THandlerFunction handler, THandlerFunction) { on(uri, method, handler); }
  void onNotFound(THandlerFunction handler) { notFound_ = handler; }
  void onFileUpload(THandlerFunction) {}
  void serveStatic(const char *, void *, const char *, const char * = nullptr) {}
  void enableCORS(bool on = true) { cors_ = on; }
  void enableCrossOrigin(bool on = true) { cors_ = on; }

  String uri() { return uri_; }
  HTTPMethod method() { return method_; }
  WiFiClient client() { return client_; }
  String arg(const String &name);
  String arg(int i) { return i >= 0 && i < argCount_ ? argValues_[i] : String(); }
  String argName(int i) { return i >= 0 && i < argCount_ ? argNames_[i] : String(); }
  int args() { return argCount_; }
  bool hasArg(const String &name);
  void collectHeaders(const char *headerKeys[], const size_t count);
  String header(const String &name);
  String header(int i) { return i >= 0 && i < headerCount_ ? headerValues_[i] : String(); }
  String headerName(int i) { return i >= 0 && i < headerCount_ ? headerNames_[i] : String(); }
  int headers() { return headerCount_; }
  bool hasHeader(const String &name) { return header(name).length() > 0; }
  String hostHeader() { return header("Host"); }
  bool authenticate(const char *, const char *) { return true; }
  void requestAuthentication() { send(401, "text/plain", "Unauthorized"); }

  void send(int code, const char *contentType = nullptr, const String &content = String());
  void send(int code, const String &contentType, const String &content) { send(code, contentType.c_str(), content); }
  void send(int code, const char *contentType, const char *content) { send(code, contentType, String(content)); }
  void send(int code, const char *contentType, const uint8_t *content, size_t len);
  void send_P(int code, PGM_P contentType, PGM_P content) { send(code, contentType, String(content)); }
  void send_P(int code, PGM_P contentType, PGM_P content, size_t len) { send(code, contentType, (const uint8_t *)content, len); }
  void sendHeader(const String &name, const String &value, bool first = false);
  void setContentLength(size_t length) { contentLength_ = length; }
  void sendContent(const String &content) { sendContent(content.c_str(), content.length()); }
  void sendContent(const char *content, size_t size);
  void sendContent_P(PGM_P content) { sendContent(content, strlen(content)); }
  void sendContent_P(PGM_P content, size_t size) { sendContent(content, size); }
  template <typename T>
  size_t streamFile(T &file, const String &contentType, int code = 200) {
    setContentLength(file.size());
    send(code, contentType.c_str(), String());
    uint8_t buf[256];
    size_t total = 0;
    while (file.available()) {
      int n = file.read(buf, sizeof buf);
      if (n <= 0) break;
      client_.write(buf, n);
      total += n;
    }
    return total;
  }

  static String urlDecode(const String &text);

 private:
  struct Route {
    String uri;
    HTTPMethod method;
    THandlerFunction handler;
  };
  void parseArgs(const String &query);
  void addArg(const String &name, const String &value);
  void writeHead(int code, const char *contentType, size_t length);
  void finish();

  WiFiServer server_;
  WiFiClient client_;
  static const int MAX_ROUTES = 24;
  Route routes_[MAX_ROUTES];
  int routeCount_ = 0;
  THandlerFunction notFound_;
  String uri_;
  HTTPMethod method_ = HTTP_GET;
  static const int MAX_ARGS = 24;
  String argNames_[MAX_ARGS];
  String argValues_[MAX_ARGS];
  int argCount_ = 0;
  static const int MAX_HEADERS = 12;
  String headerNames_[MAX_HEADERS];
  String headerValues_[MAX_HEADERS];
  int headerCount_ = 0;
  String extraHeaders_;
  size_t contentLength_ = CONTENT_LENGTH_NOT_SET;
  bool headSent_ = false;
  bool chunked_ = false;
  bool cors_ = false;
};
