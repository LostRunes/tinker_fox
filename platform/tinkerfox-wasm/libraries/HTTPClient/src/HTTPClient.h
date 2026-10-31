// HTTP(S) client with Arduino-ESP32's HTTPClient API, over WiFiClient / WiFiClientSecure.
#pragma once
#include "Arduino.h"
#include "WiFiClient.h"
#include "WiFiClientSecure.h"

#define HTTPC_ERROR_CONNECTION_REFUSED (-1)
#define HTTPC_ERROR_SEND_HEADER_FAILED (-2)
#define HTTPC_ERROR_SEND_PAYLOAD_FAILED (-3)
#define HTTPC_ERROR_NOT_CONNECTED (-4)
#define HTTPC_ERROR_CONNECTION_LOST (-5)
#define HTTPC_ERROR_NO_STREAM (-6)
#define HTTPC_ERROR_NO_HTTP_SERVER (-7)
#define HTTPC_ERROR_TOO_LESS_RAM (-8)
#define HTTPC_ERROR_ENCODING (-9)
#define HTTPC_ERROR_STREAM_WRITE (-10)
#define HTTPC_ERROR_READ_TIMEOUT (-11)

typedef enum {
  HTTP_CODE_CONTINUE = 100,
  HTTP_CODE_OK = 200,
  HTTP_CODE_CREATED = 201,
  HTTP_CODE_ACCEPTED = 202,
  HTTP_CODE_NO_CONTENT = 204,
  HTTP_CODE_MOVED_PERMANENTLY = 301,
  HTTP_CODE_FOUND = 302,
  HTTP_CODE_SEE_OTHER = 303,
  HTTP_CODE_NOT_MODIFIED = 304,
  HTTP_CODE_TEMPORARY_REDIRECT = 307,
  HTTP_CODE_PERMANENT_REDIRECT = 308,
  HTTP_CODE_BAD_REQUEST = 400,
  HTTP_CODE_UNAUTHORIZED = 401,
  HTTP_CODE_FORBIDDEN = 403,
  HTTP_CODE_NOT_FOUND = 404,
  HTTP_CODE_INTERNAL_SERVER_ERROR = 500,
} t_http_codes;

typedef enum { HTTPC_DISABLE_FOLLOW_REDIRECTS, HTTPC_STRICT_FOLLOW_REDIRECTS, HTTPC_FORCE_FOLLOW_REDIRECTS } followRedirects_t;

class HTTPClient {
 public:
  HTTPClient() {}
  ~HTTPClient() { end(); }

  bool begin(const String &url);
  bool begin(const String &url, const char *caCert) {
    (void)caCert;
    return begin(url);
  }
  bool begin(WiFiClient &client, const String &url);
  bool begin(const String &host, uint16_t port, const String &uri = "/", bool https = false);
  bool begin(WiFiClient &client, const String &host, uint16_t port, const String &uri = "/", bool https = false);
  void end();

  void setTimeout(uint16_t ms) { timeoutMs_ = ms; }
  void setConnectTimeout(int32_t ms) { timeoutMs_ = ms; }
  void setReuse(bool) {}
  void setUserAgent(const String &ua) { userAgent_ = ua; }
  void setAuthorization(const char *user, const char *password);
  void setAuthorization(const char *base64);
  void setFollowRedirects(followRedirects_t follow) { follow_ = follow; }
  void setRedirectLimit(uint16_t limit) { redirectLimit_ = limit; }
  void useHTTP10(bool) {}
  void addHeader(const String &name, const String &value, bool first = false, bool replace = true);
  void collectHeaders(const char *headerKeys[], const size_t count);
  String header(const char *name);
  String header(size_t i);
  String headerName(size_t i);
  int headers() { return (int)collectedCount_; }
  bool hasHeader(const char *name);

  int GET();
  int POST(const String &payload) { return sendRequest("POST", payload); }
  int POST(const uint8_t *payload, size_t size) { return sendRequest("POST", payload, size); }
  int PUT(const String &payload) { return sendRequest("PUT", payload); }
  int PUT(const uint8_t *payload, size_t size) { return sendRequest("PUT", payload, size); }
  int PATCH(const String &payload) { return sendRequest("PATCH", payload); }
  int PATCH(const uint8_t *payload, size_t size) { return sendRequest("PATCH", payload, size); }
  int DELETE() { return sendRequest("DELETE", (const uint8_t *)nullptr, 0); }
  int sendRequest(const char *method, const String &payload) { return sendRequest(method, (const uint8_t *)payload.c_str(), payload.length()); }
  int sendRequest(const char *method, const uint8_t *payload = nullptr, size_t size = 0);

  int getSize() { return size_; }
  String getString() { return body_; }
  const String &getLocation() { return location_; }
  WiFiClient &getStream() { return *client_; }
  WiFiClient *getStreamPtr() { return client_; }
  int writeToStream(Stream *stream);
  bool connected() { return client_ && client_->connected(); }
  static String errorToString(int error);

 private:
  bool parseUrl(const String &url);
  int requestOnce(const char *method, const uint8_t *payload, size_t size);
  bool readLine(String &line);

  WiFiClient plain_;
  WiFiClientSecure secure_;
  WiFiClient *client_ = nullptr;
  bool external_ = false;
  bool https_ = false;
  String host_;
  uint16_t port_ = 80;
  String uri_ = "/";
  String headers_;
  String userAgent_ = "ESP32HTTPClient";
  String auth_;
  String body_;
  String location_;
  int size_ = -1;
  uint32_t timeoutMs_ = 5000;
  followRedirects_t follow_ = HTTPC_DISABLE_FOLLOW_REDIRECTS;
  uint16_t redirectLimit_ = 10;
  static const size_t MAX_COLLECTED = 8;
  String collectedNames_[MAX_COLLECTED];
  String collectedValues_[MAX_COLLECTED];
  size_t collectedCount_ = 0;
};
