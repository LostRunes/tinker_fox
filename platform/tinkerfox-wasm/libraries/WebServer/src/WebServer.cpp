#include "WebServer.h"

static const char *reason(int code) {
  switch (code) {
    case 200: return "OK";
    case 201: return "Created";
    case 204: return "No Content";
    case 301: return "Moved Permanently";
    case 302: return "Found";
    case 303: return "See Other";
    case 304: return "Not Modified";
    case 400: return "Bad Request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not Found";
    case 405: return "Method Not Allowed";
    case 500: return "Internal Server Error";
    default: return "";
  }
}

static HTTPMethod parseMethod(const String &m) {
  if (m == "GET") return HTTP_GET;
  if (m == "HEAD") return HTTP_HEAD;
  if (m == "POST") return HTTP_POST;
  if (m == "PUT") return HTTP_PUT;
  if (m == "PATCH") return HTTP_PATCH;
  if (m == "DELETE") return HTTP_DELETE;
  if (m == "OPTIONS") return HTTP_OPTIONS;
  return HTTP_ANY;
}

void WebServer::on(const String &uri, HTTPMethod method, THandlerFunction handler) {
  if (routeCount_ < MAX_ROUTES) routes_[routeCount_++] = Route{uri, method, handler};
}

String WebServer::urlDecode(const String &text) {
  String out;
  for (unsigned i = 0; i < text.length(); i++) {
    char c = text[i];
    if (c == '+') out += ' ';
    else if (c == '%' && i + 2 < text.length()) {
      char hex[3] = {text[i + 1], text[i + 2], 0};
      out += (char)strtol(hex, nullptr, 16);
      i += 2;
    } else out += c;
  }
  return out;
}

void WebServer::addArg(const String &name, const String &value) {
  if (argCount_ < MAX_ARGS) {
    argNames_[argCount_] = urlDecode(name);
    argValues_[argCount_] = urlDecode(value);
    argCount_++;
  }
}

void WebServer::parseArgs(const String &query) {
  int start = 0;
  while (start < (int)query.length()) {
    int amp = query.indexOf('&', start);
    if (amp < 0) amp = query.length();
    String pair = query.substring(start, amp);
    if (pair.length()) {
      int eq = pair.indexOf('=');
      if (eq < 0) addArg(pair, "");
      else addArg(pair.substring(0, eq), pair.substring(eq + 1));
    }
    start = amp + 1;
  }
}

String WebServer::arg(const String &name) {
  for (int i = 0; i < argCount_; i++)
    if (argNames_[i] == name) return argValues_[i];
  return String();
}

bool WebServer::hasArg(const String &name) {
  for (int i = 0; i < argCount_; i++)
    if (argNames_[i] == name) return true;
  return false;
}

void WebServer::collectHeaders(const char *keys[], const size_t count) {
  // Every header is kept anyway (up to MAX_HEADERS); nothing to configure.
  (void)keys, (void)count;
}

String WebServer::header(const String &name) {
  for (int i = 0; i < headerCount_; i++)
    if (headerNames_[i].equalsIgnoreCase(name)) return headerValues_[i];
  return String();
}

void WebServer::handleClient() {
  if (!server_.hasClient()) return;
  client_ = server_.accept();
  if (!client_) return;

  // Read the request head (a few seconds at most).
  String head;
  unsigned long start = millis();
  while (head.indexOf("\r\n\r\n") < 0 && millis() - start < 3000) {
    int c = client_.read();
    if (c < 0) {
      if (!client_.connected()) break;
      delay(1);
      continue;
    }
    head += (char)c;
    if (head.length() > 8192) break;
  }
  int lineEnd = head.indexOf("\r\n");
  if (lineEnd < 0) {
    client_.stop();
    return;
  }
  String requestLine = head.substring(0, lineEnd);
  int sp1 = requestLine.indexOf(' ');
  int sp2 = requestLine.indexOf(' ', sp1 + 1);
  method_ = parseMethod(requestLine.substring(0, sp1));
  String target = requestLine.substring(sp1 + 1, sp2 < 0 ? requestLine.length() : sp2);
  int q = target.indexOf('?');
  uri_ = urlDecode(q < 0 ? target : target.substring(0, q));
  argCount_ = 0;
  if (q >= 0) parseArgs(target.substring(q + 1));

  headerCount_ = 0;
  long bodyLength = 0;
  String contentType;
  int pos = lineEnd + 2;
  while (pos < (int)head.length()) {
    int end = head.indexOf("\r\n", pos);
    if (end < 0 || end == pos) break;
    String line = head.substring(pos, end);
    int colon = line.indexOf(':');
    if (colon > 0) {
      String name = line.substring(0, colon);
      String value = line.substring(colon + 1);
      value.trim();
      if (headerCount_ < MAX_HEADERS) {
        headerNames_[headerCount_] = name;
        headerValues_[headerCount_] = value;
        headerCount_++;
      }
      if (name.equalsIgnoreCase("Content-Length")) bodyLength = value.toInt();
      if (name.equalsIgnoreCase("Content-Type")) contentType = value;
    }
    pos = end + 2;
  }

  String body;
  start = millis();
  while ((long)body.length() < bodyLength && millis() - start < 3000) {
    int c = client_.read();
    if (c < 0) {
      if (!client_.connected()) break;
      delay(1);
      continue;
    }
    body += (char)c;
  }
  if (contentType.startsWith("application/x-www-form-urlencoded")) parseArgs(body);
  else if (body.length()) addArg("plain", body);

  headSent_ = false;
  chunked_ = false;
  extraHeaders_ = "";
  contentLength_ = CONTENT_LENGTH_NOT_SET;
  bool handled = false;
  for (int i = 0; i < routeCount_ && !handled; i++)
    if (routes_[i].uri == uri_ && (routes_[i].method == HTTP_ANY || routes_[i].method == method_)) {
      routes_[i].handler();
      handled = true;
    }
  if (!handled) {
    if (notFound_) notFound_();
    else send(404, "text/plain", String("Not found: ") + uri_);
  }
  finish();
}

void WebServer::sendHeader(const String &name, const String &value, bool first) {
  String line = name + ": " + value + "\r\n";
  extraHeaders_ = first ? line + extraHeaders_ : extraHeaders_ + line;
}

void WebServer::writeHead(int code, const char *contentType, size_t length) {
  String head = String("HTTP/1.1 ") + code + " " + reason(code) + "\r\n";
  head += String("Content-Type: ") + (contentType && *contentType ? contentType : "text/html") + "\r\n";
  if (length == CONTENT_LENGTH_UNKNOWN) {
    head += "Transfer-Encoding: chunked\r\n";
    chunked_ = true;
  } else head += String("Content-Length: ") + (unsigned long)length + "\r\n";
  if (cors_) head += "Access-Control-Allow-Origin: *\r\n";
  head += extraHeaders_;
  head += "Connection: close\r\n\r\n";
  client_.write((const uint8_t *)head.c_str(), head.length());
  headSent_ = true;
}

void WebServer::send(int code, const char *contentType, const String &content) {
  size_t length = contentLength_ == CONTENT_LENGTH_NOT_SET ? content.length() : contentLength_;
  writeHead(code, contentType, length);
  if (content.length()) sendContent(content);
}

void WebServer::send(int code, const char *contentType, const uint8_t *content, size_t len) {
  writeHead(code, contentType, contentLength_ == CONTENT_LENGTH_NOT_SET ? len : contentLength_);
  client_.write(content, len);
}

void WebServer::sendContent(const char *content, size_t size) {
  if (!chunked_) {
    client_.write((const uint8_t *)content, size);
    return;
  }
  if (!size) return;
  char len[12];
  snprintf(len, sizeof len, "%x\r\n", (unsigned)size);
  client_.write((const uint8_t *)len, strlen(len));
  client_.write((const uint8_t *)content, size);
  client_.write((const uint8_t *)"\r\n", 2);
}

void WebServer::finish() {
  if (chunked_) client_.write((const uint8_t *)"0\r\n\r\n", 5);
  // Let the bytes reach the browser before closing.
  delay(2);
  client_.stop();
  client_ = WiFiClient();
}
