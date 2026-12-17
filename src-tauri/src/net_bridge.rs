// Network bridge for simulated boards in the desktop app: the same WebSocket protocol the Vite dev
// server offers at /__net (scripts/net-bridge.mjs), on a local port, because the webview can't open
// raw sockets. One thread per WebSocket; TLS through the system (native-tls).
//
//   /__net/tcp?host=H&port=P&tls=0|1   one outbound connection: text "open", "error:<message>"; binary = data
//   /__net/listen?port=P               a sketch server: text "url:<address>", then "conn:<id>" per connection
//   /__net/accept?id=ID                carries that accepted connection's data
//   /__net/udp?port=P                  a UDP socket ("open"): frames in are [port (2), host length (1), host,
//                                      payload], frames out [IPv4 (4), port (2), payload]
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::net::{IpAddr, Shutdown, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use crate::compiler::base64;

const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

type Pending = Arc<Mutex<HashMap<String, TcpStream>>>;

/// Largest WebSocket frame accepted; a bigger claimed length closes the connection instead of allocating it.
const MAX_FRAME: u64 = 16 << 20;

/// A random path segment only the app knows, so other programs on this computer (or web pages probing local
/// ports) can't use the bridge as a network proxy.
fn secret() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    (0..2)
        .map(|i| {
            let mut h = RandomState::new().build_hasher();
            h.write_u128(nanos ^ i);
            h.write_u32(std::process::id());
            format!("{:016x}", h.finish())
        })
        .collect()
}

/// Starts the bridge on a free local port and returns its base URL (ws://127.0.0.1:PORT/<secret>/__net).
pub fn start() -> io::Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    let pending: Pending = Arc::default();
    let prefix: Arc<str> = format!("/{}", secret()).into();
    let base = format!("ws://127.0.0.1:{port}{prefix}/__net");
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let pending = pending.clone();
            let prefix = prefix.clone();
            thread::spawn(move || {
                let _ = serve(stream, pending, &prefix);
            });
        }
    });
    Ok(base)
}

// ── WebSocket (RFC 6455, server side) ──────────────────────────────────────

/// The sending half of a WebSocket, shareable between threads.
#[derive(Clone)]
struct WsTx(Arc<Mutex<TcpStream>>);

impl WsTx {
    fn frame(&self, opcode: u8, payload: &[u8]) -> io::Result<()> {
        let mut head = vec![0x80 | opcode];
        let len = payload.len();
        if len < 126 {
            head.push(len as u8);
        } else if len < 65536 {
            head.push(126);
            head.extend_from_slice(&(len as u16).to_be_bytes());
        } else {
            head.push(127);
            head.extend_from_slice(&(len as u64).to_be_bytes());
        }
        let mut s = self.0.lock().unwrap();
        s.write_all(&head)?;
        s.write_all(payload)
    }
    fn text(&self, t: &str) -> io::Result<()> {
        self.frame(1, t.as_bytes())
    }
    fn binary(&self, b: &[u8]) -> io::Result<()> {
        self.frame(2, b)
    }
    fn close(&self) {
        let s = self.0.lock().unwrap();
        let _ = (&*s).write_all(&[0x88, 0]);
        let _ = s.shutdown(Shutdown::Both);
    }
}

enum Msg {
    /// Text messages carry nothing the bridge acts on.
    Text,
    Binary(Vec<u8>),
    Close,
}

/// Reads the next data message (answering pings); Close when the peer closes.
fn read_msg(rx: &mut TcpStream, tx: &WsTx) -> Msg {
    loop {
        let mut h = [0u8; 2];
        if rx.read_exact(&mut h).is_err() {
            return Msg::Close;
        }
        let opcode = h[0] & 0x0f;
        let mut len = (h[1] & 0x7f) as u64;
        if len == 126 {
            let mut b = [0u8; 2];
            if rx.read_exact(&mut b).is_err() {
                return Msg::Close;
            }
            len = u16::from_be_bytes(b) as u64;
        } else if len == 127 {
            let mut b = [0u8; 8];
            if rx.read_exact(&mut b).is_err() {
                return Msg::Close;
            }
            len = u64::from_be_bytes(b);
        }
        if len > MAX_FRAME {
            return Msg::Close;
        }
        let mut mask = [0u8; 4];
        if h[1] & 0x80 != 0 && rx.read_exact(&mut mask).is_err() {
            return Msg::Close;
        }
        let mut payload = vec![0u8; len as usize];
        if rx.read_exact(&mut payload).is_err() {
            return Msg::Close;
        }
        if h[1] & 0x80 != 0 {
            for (i, b) in payload.iter_mut().enumerate() {
                *b ^= mask[i & 3];
            }
        }
        match opcode {
            8 => return Msg::Close,
            9 => {
                let _ = tx.frame(10, &payload);
            }
            1 => return Msg::Text,
            0 | 2 => return Msg::Binary(payload),
            _ => {}
        }
    }
}

/// Performs the upgrade and dispatches on the path.
fn serve(mut stream: TcpStream, pending: Pending, prefix: &str) -> io::Result<()> {
    let mut req = Vec::new();
    let mut byte = [0u8; 1];
    while !req.ends_with(b"\r\n\r\n") {
        if stream.read(&mut byte)? == 0 || req.len() > 16384 {
            return Ok(());
        }
        req.push(byte[0]);
    }
    let req = String::from_utf8_lossy(&req).into_owned();
    let target = req.split_whitespace().nth(1).unwrap_or("/").to_string();
    // Without the secret prefix: refuse before upgrading.
    let Some(target) = target.strip_prefix(prefix).filter(|t| t.starts_with("/__net/")).map(str::to_string) else {
        let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    };
    let key = req
        .lines()
        .find_map(|l| l.split_once(':').filter(|(k, _)| k.trim().eq_ignore_ascii_case("sec-websocket-key")).map(|(_, v)| v.trim().to_string()))
        .unwrap_or_default();
    let accept = base64(&sha1(format!("{key}{GUID}").as_bytes()));
    write!(stream, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n")?;
    stream.set_nodelay(true)?;

    let (path, query) = target.split_once('?').unwrap_or((&target, ""));
    let q: HashMap<String, String> = query.split('&').filter_map(|kv| kv.split_once('=')).map(|(k, v)| (k.to_string(), url_decode(v))).collect();
    let tx = WsTx(Arc::new(Mutex::new(stream.try_clone()?)));
    let port = q.get("port").and_then(|p| p.parse::<u16>().ok()).unwrap_or(0);
    match path {
        "/__net/tcp" => tcp(stream, tx, q.get("host").cloned().unwrap_or_default(), port, q.get("tls").map(|t| t == "1").unwrap_or(false)),
        "/__net/listen" => listen(stream, tx, port, pending),
        "/__net/accept" => {
            let sock = q.get("id").and_then(|id| pending.lock().unwrap().remove(id));
            match sock {
                Some(sock) => pipe(stream, tx, sock),
                None => tx.close(),
            }
        }
        "/__net/udp" => udp(stream, tx, port),
        _ => tx.close(),
    }
    Ok(())
}

fn url_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

// ── Endpoints ──────────────────────────────────────────────────────────────

fn tcp(rx: TcpStream, tx: WsTx, host: String, port: u16, tls: bool) {
    let sock = match TcpStream::connect((host.as_str(), port)) {
        Ok(s) => s,
        Err(e) => {
            let _ = tx.text(&format!("error:{e}"));
            return tx.close();
        }
    };
    let _ = sock.set_nodelay(true);
    if !tls {
        let _ = tx.text("open");
        return pipe(rx, tx, sock);
    }
    let connector = match native_tls::TlsConnector::new() {
        Ok(c) => c,
        Err(e) => {
            let _ = tx.text(&format!("error:{e}"));
            return tx.close();
        }
    };
    let stream = match connector.connect(&host, sock) {
        Ok(s) => s,
        Err(e) => {
            let _ = tx.text(&format!("error:{e}"));
            return tx.close();
        }
    };
    // After the handshake, reads time out now and then so the stream can be shared with the writer.
    let _ = stream.get_ref().set_read_timeout(Some(Duration::from_millis(15)));
    let _ = tx.text("open");
    let stream = Arc::new(Mutex::new(stream));
    let done = Arc::new(AtomicBool::new(false));
    {
        let (stream, tx, done) = (stream.clone(), tx.clone(), done.clone());
        thread::spawn(move || {
            let mut buf = [0u8; 16384];
            while !done.load(Ordering::Relaxed) {
                let r = stream.lock().unwrap().read(&mut buf);
                match r {
                    Ok(0) => break,
                    Ok(n) => {
                        if tx.binary(&buf[..n]).is_err() {
                            break;
                        }
                    }
                    Err(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => thread::sleep(Duration::from_millis(1)),
                    Err(_) => break,
                }
            }
            done.store(true, Ordering::Relaxed);
            tx.close();
        });
    }
    let mut rx = rx;
    loop {
        match read_msg(&mut rx, &tx) {
            Msg::Binary(b) => {
                if stream.lock().unwrap().write_all(&b).is_err() {
                    break;
                }
            }
            Msg::Text => {}
            Msg::Close => break,
        }
    }
    done.store(true, Ordering::Relaxed);
    let _ = stream.lock().unwrap().shutdown();
}

/// Joins a plain TCP socket and a WebSocket in both directions.
fn pipe(mut rx: TcpStream, tx: WsTx, sock: TcpStream) {
    if let Ok(mut from) = sock.try_clone() {
        let tx = tx.clone();
        thread::spawn(move || {
            let mut buf = [0u8; 16384];
            loop {
                match from.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if tx.binary(&buf[..n]).is_err() {
                            break;
                        }
                    }
                }
            }
            tx.close();
        });
    }
    let mut to = sock;
    loop {
        match read_msg(&mut rx, &tx) {
            Msg::Binary(b) => {
                if to.write_all(&b).is_err() {
                    break;
                }
            }
            Msg::Text => {}
            Msg::Close => break,
        }
    }
    let _ = to.shutdown(Shutdown::Both);
}

fn listen(mut rx: TcpStream, tx: WsTx, board_port: u16, pending: Pending) {
    // Board port 80 → host 8080 when free, otherwise any free port.
    let want = if board_port < 1024 { 8000 + board_port } else { board_port };
    let listener = match TcpListener::bind(("127.0.0.1", want)).or_else(|_| TcpListener::bind("127.0.0.1:0")) {
        Ok(l) => l,
        Err(e) => {
            let _ = tx.text(&format!("error:{e}"));
            return tx.close();
        }
    };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    let _ = tx.text(&format!("url:http://127.0.0.1:{port}/"));
    let _ = listener.set_nonblocking(true);
    let closed = Arc::new(AtomicBool::new(false));
    {
        let (tx, closed) = (tx.clone(), closed.clone());
        static NEXT: AtomicU64 = AtomicU64::new(1);
        thread::spawn(move || {
            while !closed.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((sock, _)) => {
                        let _ = sock.set_nonblocking(false);
                        let id = format!("c{}", NEXT.fetch_add(1, Ordering::Relaxed));
                        pending.lock().unwrap().insert(id.clone(), sock);
                        if tx.text(&format!("conn:{id}")).is_err() {
                            break;
                        }
                    }
                    Err(_) => thread::sleep(Duration::from_millis(10)),
                }
            }
        });
    }
    while !matches!(read_msg(&mut rx, &tx), Msg::Close) {}
    closed.store(true, Ordering::Relaxed);
}

fn udp(mut rx: TcpStream, tx: WsTx, port: u16) {
    let sock = match UdpSocket::bind(("0.0.0.0", port)).or_else(|_| UdpSocket::bind("0.0.0.0:0")) {
        Ok(s) => s,
        Err(e) => {
            let _ = tx.text(&format!("error:{e}"));
            return tx.close();
        }
    };
    let _ = tx.text("open");
    let closed = Arc::new(AtomicBool::new(false));
    if let Ok(from) = sock.try_clone() {
        let (tx, closed) = (tx.clone(), closed.clone());
        let _ = from.set_read_timeout(Some(Duration::from_millis(100)));
        thread::spawn(move || {
            let mut buf = [0u8; 65536];
            while !closed.load(Ordering::Relaxed) {
                if let Ok((n, addr)) = from.recv_from(&mut buf) {
                    let IpAddr::V4(ip) = addr.ip() else { continue };
                    let mut frame = Vec::with_capacity(6 + n);
                    frame.extend_from_slice(&ip.octets());
                    frame.extend_from_slice(&addr.port().to_be_bytes());
                    frame.extend_from_slice(&buf[..n]);
                    if tx.binary(&frame).is_err() {
                        break;
                    }
                }
            }
        });
    }
    loop {
        match read_msg(&mut rx, &tx) {
            Msg::Binary(m) if m.len() >= 3 => {
                let port = u16::from_be_bytes([m[0], m[1]]);
                let end = 3 + m[2] as usize;
                if m.len() < end {
                    continue;
                }
                let host = String::from_utf8_lossy(&m[3..end]).into_owned();
                let _ = sock.send_to(&m[end..], (host.as_str(), port));
            }
            Msg::Close => break,
            _ => {}
        }
    }
    closed.store(true, Ordering::Relaxed);
}

// ── SHA-1 (for the handshake) ──────────────────────────────────────────────

fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut msg = data.to_vec();
    let bits = (data.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bits.to_be_bytes());
    for block in msg.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([block[4 * i], block[4 * i + 1], block[4 * i + 2], block[4 * i + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = t;
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
    }
    let mut out = [0u8; 20];
    for (i, v) in h.iter().enumerate() {
        out[4 * i..4 * i + 4].copy_from_slice(&v.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_matches_known_digests() {
        assert_eq!(base64(&sha1(b"")), "2jmj7l5rSw0yVb/vlWAYkK/YBwk=");
        // RFC 6455's handshake example.
        assert_eq!(base64(&sha1(format!("dGhlIHNhbXBsZSBub25jZQ=={GUID}").as_bytes())), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    /// A minimal WebSocket client: upgrade, then masked frames out.
    fn client(url_path: &str, bridge: &str) -> TcpStream {
        // url_path starts with /__net; the bridge's base URL carries its secret prefix before that.
        let (addr, base) = bridge.trim_start_matches("ws://").split_once('/').unwrap();
        let prefix = format!("/{}", base.trim_end_matches("__net").trim_end_matches('/'));
        let mut s = TcpStream::connect(addr).unwrap();
        write!(s, "GET {prefix}{url_path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").unwrap();
        let mut head = Vec::new();
        let mut b = [0u8; 1];
        while !head.ends_with(b"\r\n\r\n") {
            s.read_exact(&mut b).unwrap();
            head.push(b[0]);
        }
        assert!(String::from_utf8_lossy(&head).contains("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="));
        s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s
    }
    fn send(s: &mut TcpStream, payload: &[u8]) {
        let mask = [1u8, 2, 3, 4];
        let mut f = vec![0x82, 0x80 | payload.len() as u8];
        f.extend_from_slice(&mask);
        f.extend(payload.iter().enumerate().map(|(i, b)| b ^ mask[i & 3]));
        s.write_all(&f).unwrap();
    }
    fn recv(s: &mut TcpStream) -> (u8, Vec<u8>) {
        let mut h = [0u8; 2];
        s.read_exact(&mut h).unwrap();
        let mut len = (h[1] & 0x7f) as usize;
        if len == 126 {
            let mut b = [0u8; 2];
            s.read_exact(&mut b).unwrap();
            len = u16::from_be_bytes(b) as usize;
        }
        let mut p = vec![0u8; len];
        s.read_exact(&mut p).unwrap();
        (h[0] & 0x0f, p)
    }

    #[test]
    fn bridges_tcp_and_udp() {
        let bridge = start().unwrap();
        // TCP: an echo server reached through /__net/tcp.
        let echo = TcpListener::bind("127.0.0.1:0").unwrap();
        let echo_port = echo.local_addr().unwrap().port();
        thread::spawn(move || {
            let (mut c, _) = echo.accept().unwrap();
            let mut buf = [0u8; 64];
            let n = c.read(&mut buf).unwrap();
            c.write_all(&[b"echo:".as_slice(), &buf[..n]].concat()).unwrap();
        });
        let mut ws = client(&format!("/__net/tcp?host=127.0.0.1&port={echo_port}&tls=0"), &bridge);
        assert_eq!(recv(&mut ws), (1, b"open".to_vec()));
        send(&mut ws, b"hi");
        assert_eq!(recv(&mut ws), (2, b"echo:hi".to_vec()));

        // UDP: a datagram to a local socket, and its reply framed with the sender's address.
        let peer = UdpSocket::bind("127.0.0.1:0").unwrap();
        let peer_port = peer.local_addr().unwrap().port();
        let mut ws = client("/__net/udp?port=0", &bridge);
        assert_eq!(recv(&mut ws), (1, b"open".to_vec()));
        let host = b"127.0.0.1";
        let mut frame = peer_port.to_be_bytes().to_vec();
        frame.push(host.len() as u8);
        frame.extend_from_slice(host);
        frame.extend_from_slice(b"ping");
        send(&mut ws, &frame);
        let mut buf = [0u8; 64];
        peer.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let (n, from) = peer.recv_from(&mut buf).unwrap();
        assert_eq!(&buf[..n], b"ping");
        peer.send_to(b"pong", from).unwrap();
        let (op, reply) = recv(&mut ws);
        assert_eq!(op, 2);
        assert_eq!(&reply[..4], &[127, 0, 0, 1]);
        assert_eq!(u16::from_be_bytes([reply[4], reply[5]]), peer_port);
        assert_eq!(&reply[6..], b"pong");
    }

    /// TLS through the system's stack against a real server (needs the internet: `cargo test -- --ignored`).
    #[test]
    #[ignore]
    fn bridges_tls() {
        let bridge = start().unwrap();
        let mut ws = client("/__net/tcp?host=example.com&port=443&tls=1", &bridge);
        assert_eq!(recv(&mut ws), (1, b"open".to_vec()));
        send(&mut ws, b"HEAD / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n");
        let (op, reply) = recv(&mut ws);
        assert_eq!(op, 2);
        assert!(String::from_utf8_lossy(&reply).starts_with("HTTP/1.1"));
    }

    #[test]
    fn refuses_connections_without_the_secret() {
        let bridge = start().unwrap();
        let addr = bridge.trim_start_matches("ws://").split('/').next().unwrap().to_string();
        let mut s = TcpStream::connect(addr).unwrap();
        write!(s, "GET /__net/tcp?host=127.0.0.1&port=1 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n").unwrap();
        let mut reply = String::new();
        let _ = s.read_to_string(&mut reply);
        assert!(reply.starts_with("HTTP/1.1 403"), "{reply}");
    }

    #[test]
    fn url_decoding() {
        assert_eq!(url_decode("api.example.com"), "api.example.com");
        assert_eq!(url_decode("a%20b+c"), "a b c");
    }
}
