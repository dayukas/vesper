use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

pub const DESKTOP_AUTH_CALLBACK_EVENT: &str = "vesper://desktop-auth-callback";
pub const DESKTOP_AUTH_CANCELLED_EVENT: &str = "vesper://desktop-auth-cancelled";

const DEFAULT_BRIDGE_ORIGIN: &str = "https://vesper.ds-yukas.workers.dev";
const ALLOWED_BRIDGE_ORIGINS: &[&str] = &[
    "https://vesper.ds-yukas.workers.dev",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
];

const MAX_HEADER_BYTES: usize = 8 * 1024;
const MAX_BODY_BYTES: usize = 16 * 1024;
const MAX_TOKEN_LEN: usize = 8192;
const MAX_INVALID_REQUESTS: usize = 20;
const AUTH_SESSION_TIMEOUT_SECS: u64 = 180;
const STREAM_IO_TIMEOUT_SECS: u64 = 5;

struct ActiveAuthSession {
    id: u64,
    cancelled: Arc<AtomicBool>,
    bridge_url: String,
}

pub struct DesktopAuthState {
    next_id: AtomicU64,
    active: Arc<Mutex<Option<ActiveAuthSession>>>,
}

impl Default for DesktopAuthState {
    fn default() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            active: Arc::new(Mutex::new(None)),
        }
    }
}

fn is_valid_auth_state(raw: &str) -> bool {
    let len = raw.len();
    if !(32..=128).contains(&len) {
        return false;
    }
    raw.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn normalize_bridge_origin(raw: Option<&str>) -> Result<&'static str, String> {
    let candidate = raw
        .map(|s| s.trim().trim_end_matches('/'))
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_BRIDGE_ORIGIN);

    for &allowed in ALLOWED_BRIDGE_ORIGINS {
        if candidate.eq_ignore_ascii_case(allowed) {
            return Ok(allowed);
        }
    }
    Err("Unsupported sign-in bridge origin.".to_string())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_safe_token(raw: Option<&str>) -> Option<String> {
    let val = raw?.trim();
    if val.is_empty() || val.len() > MAX_TOKEN_LEN {
        return None;
    }
    if val.bytes().any(|b| b < 0x21 || b > 0x7e) {
        return None;
    }
    Some(val.to_string())
}

fn sanitize_error_reason(raw: Option<&str>) -> String {
    let fallback = "cancelled".to_string();
    let Some(text) = raw else {
        return fallback;
    };
    let cleaned: String = text
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '/' || *c == '.')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        fallback
    } else {
        cleaned
    }
}

fn open_system_browser(url: &str) -> Result<(), String> {
    if url.len() > 2048
        || url
            .bytes()
            .any(|b| b.is_ascii_control() || b == b' ' || b == b'"' || b == b'\\')
    {
        return Err("Refusing to open malformed sign-in URL.".to_string());
    }
    if !ALLOWED_BRIDGE_ORIGINS
        .iter()
        .any(|origin| url.starts_with(&format!("{}/?desktopAuth=1&", origin)))
    {
        return Err("Refusing to open unapproved sign-in URL.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Could not open default browser: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Could not open default browser: {}", e))?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Could not open default browser: {}", e))?;
        return Ok(());
    }

    #[allow(unreachable_code)]
    Err("Opening the system browser is not supported on this platform.".to_string())
}

struct ParsedHttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

enum ReadRequestError {
    BadRequest(&'static str),
    HeadersTooLarge,
    LengthRequired,
    PayloadTooLarge,
    Io,
}

fn find_header_end(buf: &[u8]) -> Option<(usize, usize)> {
    for i in 0..buf.len() {
        if i + 3 < buf.len() && &buf[i..i + 4] == b"\r\n\r\n" {
            return Some((i, 4));
        }
        if i + 1 < buf.len() && &buf[i..i + 2] == b"\n\n" {
            return Some((i, 2));
        }
    }
    None
}

fn read_http_request(stream: &mut TcpStream) -> Result<ParsedHttpRequest, ReadRequestError> {
    let mut raw = Vec::with_capacity(2048);
    let mut chunk = [0u8; 1024];

    let (header_end, sep_len) = loop {
        if let Some(pos) = find_header_end(&raw) {
            break pos;
        }
        if raw.len() >= MAX_HEADER_BYTES {
            return Err(ReadRequestError::HeadersTooLarge);
        }
        let n = stream.read(&mut chunk).map_err(|_| ReadRequestError::Io)?;
        if n == 0 {
            return Err(ReadRequestError::BadRequest("Empty request"));
        }
        raw.extend_from_slice(&chunk[..n]);
        if raw.len() > MAX_HEADER_BYTES && find_header_end(&raw).is_none() {
            return Err(ReadRequestError::HeadersTooLarge);
        }
    };

    let header_str =
        std::str::from_utf8(&raw[..header_end]).map_err(|_| ReadRequestError::BadRequest("UTF-8"))?;
    let mut lines = header_str.split('\n').map(|l| l.trim_end_matches('\r'));
    let request_line = lines
        .next()
        .ok_or(ReadRequestError::BadRequest("Missing request line"))?;

    let mut req_parts = request_line.split_whitespace();
    let method = req_parts
        .next()
        .ok_or(ReadRequestError::BadRequest("Missing method"))?
        .to_ascii_uppercase();
    let target = req_parts
        .next()
        .ok_or(ReadRequestError::BadRequest("Missing target"))?;
    let _version = req_parts
        .next()
        .ok_or(ReadRequestError::BadRequest("Missing version"))?;

    let path = target.split('?').next().unwrap_or(target).to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            continue;
        }
        if let Some((name, val)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), val.trim().to_string());
        }
    }

    if method == "POST" {
        if headers.contains_key("transfer-encoding") {
            return Err(ReadRequestError::BadRequest("Chunked encoding unsupported"));
        }
        let cl_raw = headers
            .get("content-length")
            .ok_or(ReadRequestError::LengthRequired)?;
        let content_length = cl_raw
            .parse::<usize>()
            .map_err(|_| ReadRequestError::BadRequest("Invalid Content-Length"))?;
        if content_length > MAX_BODY_BYTES {
            return Err(ReadRequestError::PayloadTooLarge);
        }

        let body_start = header_end + sep_len;
        let already = raw.len().saturating_sub(body_start);
        if already > content_length {
            let body = raw[body_start..body_start + content_length].to_vec();
            return Ok(ParsedHttpRequest {
                method,
                path,
                headers,
                body,
            });
        }
        let mut body = Vec::with_capacity(content_length);
        body.extend_from_slice(&raw[body_start..]);
        let remaining = content_length - body.len();
        if remaining > 0 {
            let mut rest = vec![0u8; remaining];
            stream
                .read_exact(&mut rest)
                .map_err(|_| ReadRequestError::Io)?;
            body.extend_from_slice(&rest);
        }
        return Ok(ParsedHttpRequest {
            method,
            path,
            headers,
            body,
        });
    }

    Ok(ParsedHttpRequest {
        method,
        path,
        headers,
        body: Vec::new(),
    })
}

fn percent_decode(input: &str) -> Result<String, ()> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hi = (bytes[i + 1] as char).to_digit(16).ok_or(())?;
                let lo = (bytes[i + 2] as char).to_digit(16).ok_or(())?;
                out.push(((hi << 4) | lo) as u8);
                i += 3;
            }
            b'%' => return Err(()),
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).map_err(|_| ())
}

fn parse_form_urlencoded(body: &[u8]) -> Result<HashMap<String, String>, ()> {
    let text = std::str::from_utf8(body).map_err(|_| ())?;
    let mut map = HashMap::new();
    for pair in text.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        let key = percent_decode(k)?;
        let val = percent_decode(v)?;
        map.insert(key, val);
    }
    Ok(map)
}

struct CallbackPayload {
    state: String,
    id_token: Option<String>,
    access_token: Option<String>,
    error: Option<String>,
    is_form: bool,
}

fn parse_callback_payload(
    content_type: &str,
    body: &[u8],
) -> Result<CallbackPayload, &'static str> {
    let ct = content_type.to_ascii_lowercase();
    if ct.contains("application/json") {
        let json_val: Value =
            serde_json::from_slice(body).map_err(|_| "Invalid JSON callback body.")?;
        let obj = json_val
            .as_object()
            .ok_or("Callback payload must be a JSON object.")?;
        let state = obj
            .get("state")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_string();
        let id_token = obj
            .get("idToken")
            .and_then(Value::as_str)
            .map(|s| s.to_string());
        let access_token = obj
            .get("accessToken")
            .and_then(Value::as_str)
            .map(|s| s.to_string());
        let error = obj
            .get("error")
            .and_then(Value::as_str)
            .map(|s| s.to_string());
        return Ok(CallbackPayload {
            state,
            id_token,
            access_token,
            error,
            is_form: false,
        });
    }

    if ct.contains("application/x-www-form-urlencoded") {
        let fields = parse_form_urlencoded(body).map_err(|_| "Invalid form callback body.")?;
        let state = fields
            .get("state")
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        return Ok(CallbackPayload {
            state,
            id_token: fields.get("idToken").cloned(),
            access_token: fields.get("accessToken").cloned(),
            error: fields.get("error").cloned(),
            is_form: true,
        });
    }

    Err("Unsupported Content-Type.")
}

fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    extra_headers: &str,
    body: &str,
) {
    let response = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n{}\r\n{}",
        status,
        content_type,
        body.len(),
        extra_headers,
        body
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn build_cors_headers(origin: &str) -> String {
    format!(
        "Access-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Max-Age: 600\r\nVary: Origin\r\n",
        origin
    )
}

fn build_completion_html(success: bool, heading: &str, message: &str) -> String {
    let accent = if success { "#F06078" } else { "#9A9AA6" };
    let glyph = if success {
        "<svg width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#F06078\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M20 6 9 17l-5-5\"/></svg>"
    } else {
        "<svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#9A9AA6\" stroke-width=\"2.2\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/></svg>"
    };
    let status_label = if success {
        "Connected · Vesper Desktop"
    } else {
        "Session ended · Vesper Desktop"
    };
    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>Vesper Sign-In</title><style>*{{box-sizing:border-box}}body{{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#070709;color:#FCFCFC;font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:24px}}.brand{{display:flex;align-items:center;gap:10px;margin-bottom:28px;font-weight:700;font-size:17px;letter-spacing:-0.02em;color:#FCFCFC}}.brand-mark{{width:28px;height:28px;border-radius:8px;background:#D01840;display:flex;align-items:center;justify-content:center}}.card{{max-width:440px;width:100%;background:#101015;border:1px solid rgba(255,255,255,0.08);border-radius:20px;padding:36px 32px;text-align:center}}.badge{{width:52px;height:52px;border-radius:16px;background:{accent}1a;border:1px solid {accent}44;margin:0 auto 20px;display:flex;align-items:center;justify-content:center}}.meta{{font-size:12.5px;color:#8c8c9a;margin:0 0 8px}}h1{{font-size:22px;line-height:1.25;margin:0 0 10px;letter-spacing:-0.025em;font-weight:700}}p{{font-size:14px;line-height:1.6;color:#a8a8b5;margin:0}}.hint{{margin-top:24px;padding-top:18px;border-top:1px solid rgba(255,255,255,0.06);font-size:12.5px;color:#787886}}</style></head><body><div class=\"brand\"><div class=\"brand-mark\"><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" aria-hidden=\"true\"><path d=\"M5 5.5 12 19l7-13.5\" stroke=\"#FCFCFC\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg></div><span>Vesper</span></div><main class=\"card\"><div class=\"badge\">{glyph}</div><div class=\"meta\">{status_label}</div><h1>{heading}</h1><p>{message}</p><div class=\"hint\">You can safely close this browser tab and return to Vesper.</div></main></body></html>"
    )
}

fn clear_session_if_current(active: &Arc<Mutex<Option<ActiveAuthSession>>>, session_id: u64) {
    if let Ok(mut guard) = active.lock() {
        if guard.as_ref().map(|s| s.id) == Some(session_id) {
            *guard = None;
        }
    }
}

#[tauri::command]
pub fn start_desktop_google_auth(
    app: AppHandle,
    state: String,
    bridge_origin: Option<String>,
    auth_state: State<'_, DesktopAuthState>,
) -> Result<u16, String> {
    let trimmed_state = state.trim().to_string();
    if !is_valid_auth_state(&trimmed_state) {
        return Err("Invalid sign-in handshake state.".to_string());
    }
    let expected_origin = normalize_bridge_origin(bridge_origin.as_deref())?;

    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("Could not start local sign-in listener: {}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Could not read local sign-in port: {}", e))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Could not configure local sign-in listener: {}", e))?;

    let session_id = auth_state.next_id.fetch_add(1, Ordering::Relaxed);
    let cancelled = Arc::new(AtomicBool::new(false));
    let active_arc = Arc::clone(&auth_state.active);

    let bridge_url = format!(
        "{}/?desktopAuth=1&port={}&state={}",
        expected_origin, port, trimmed_state
    );

    if let Ok(mut guard) = active_arc.lock() {
        if let Some(prev) = guard.take() {
            prev.cancelled.store(true, Ordering::Relaxed);
        }
        *guard = Some(ActiveAuthSession {
            id: session_id,
            cancelled: Arc::clone(&cancelled),
            bridge_url: bridge_url.clone(),
        });
    }

    if let Err(err) = open_system_browser(&bridge_url) {
        cancelled.store(true, Ordering::Relaxed);
        clear_session_if_current(&active_arc, session_id);
        return Err(err);
    }

    let expected_state = trimmed_state;
    let origin_owned = expected_origin.to_string();
    let app_handle = app.clone();

    thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(AUTH_SESSION_TIMEOUT_SECS);
        let mut invalid_count: usize = 0;

        loop {
            if cancelled.load(Ordering::Relaxed) {
                break;
            }
            if Instant::now() >= deadline {
                let _ = app_handle.emit_to(
                    "main",
                    DESKTOP_AUTH_CANCELLED_EVENT,
                    json!({
                        "state": expected_state,
                        "reason": "timeout",
                    }),
                );
                break;
            }

            match listener.accept() {
                Ok((mut stream, _addr)) => {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(STREAM_IO_TIMEOUT_SECS)));
                    let _ = stream.set_write_timeout(Some(Duration::from_secs(STREAM_IO_TIMEOUT_SECS)));

                    let req = match read_http_request(&mut stream) {
                        Ok(r) => r,
                        Err(ReadRequestError::HeadersTooLarge) => {
                            write_http_response(&mut stream, "431 Request Header Fields Too Large", "text/plain; charset=utf-8", "", "Headers too large.");
                            invalid_count += 1;
                            if invalid_count >= MAX_INVALID_REQUESTS {
                                break;
                            }
                            continue;
                        }
                        Err(ReadRequestError::LengthRequired) => {
                            write_http_response(&mut stream, "411 Length Required", "text/plain; charset=utf-8", "", "Content-Length required.");
                            invalid_count += 1;
                            if invalid_count >= MAX_INVALID_REQUESTS {
                                break;
                            }
                            continue;
                        }
                        Err(ReadRequestError::PayloadTooLarge) => {
                            write_http_response(&mut stream, "413 Payload Too Large", "text/plain; charset=utf-8", "", "Payload too large.");
                            invalid_count += 1;
                            if invalid_count >= MAX_INVALID_REQUESTS {
                                break;
                            }
                            continue;
                        }
                        Err(ReadRequestError::BadRequest(msg)) => {
                            write_http_response(&mut stream, "400 Bad Request", "text/plain; charset=utf-8", "", msg);
                            invalid_count += 1;
                            if invalid_count >= MAX_INVALID_REQUESTS {
                                break;
                            }
                            continue;
                        }
                        Err(ReadRequestError::Io) => continue,
                    };

                    if req.path != "/auth/callback" {
                        write_http_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "", "Not found.");
                        continue;
                    }

                    let origin_header = req
                        .headers
                        .get("origin")
                        .map(|s| s.trim().trim_end_matches('/'));
                    let origin_ok = origin_header
                        .map(|o| o.eq_ignore_ascii_case(&origin_owned))
                        .unwrap_or(false);

                    if req.method == "OPTIONS" {
                        if !origin_ok {
                            write_http_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", "", "Origin not allowed.");
                            invalid_count += 1;
                            if invalid_count >= MAX_INVALID_REQUESTS {
                                break;
                            }
                            continue;
                        }
                        let cors = build_cors_headers(&origin_owned);
                        write_http_response(&mut stream, "204 No Content", "text/plain; charset=utf-8", &cors, "");
                        continue;
                    }

                    if req.method == "GET" {
                        write_http_response(
                            &mut stream,
                            "405 Method Not Allowed",
                            "text/plain; charset=utf-8",
                            "Allow: POST, OPTIONS\r\n",
                            "Sign-in credentials must be submitted via POST.",
                        );
                        continue;
                    }

                    if req.method != "POST" {
                        write_http_response(
                            &mut stream,
                            "405 Method Not Allowed",
                            "text/plain; charset=utf-8",
                            "Allow: POST, OPTIONS\r\n",
                            "Method not allowed.",
                        );
                        continue;
                    }

                    if !origin_ok {
                        write_http_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", "", "Origin not allowed.");
                        invalid_count += 1;
                        if invalid_count >= MAX_INVALID_REQUESTS {
                            break;
                        }
                        continue;
                    }

                    let content_type = req
                        .headers
                        .get("content-type")
                        .map(String::as_str)
                        .unwrap_or("");
                    let payload = match parse_callback_payload(content_type, &req.body) {
                        Ok(p) => p,
                        Err(msg) => {
                            let cors = build_cors_headers(&origin_owned);
                            write_http_response(&mut stream, "400 Bad Request", "application/json; charset=utf-8", &cors, &json!({ "ok": false, "error": msg }).to_string());
                            invalid_count += 1;
                            if invalid_count >= MAX_INVALID_REQUESTS {
                                break;
                            }
                            continue;
                        }
                    };

                    if !constant_time_eq(payload.state.as_bytes(), expected_state.as_bytes()) {
                        let cors = build_cors_headers(&origin_owned);
                        write_http_response(&mut stream, "403 Forbidden", "application/json; charset=utf-8", &cors, "{\"ok\":false,\"error\":\"Invalid state.\"}");
                        invalid_count += 1;
                        if invalid_count >= MAX_INVALID_REQUESTS {
                            break;
                        }
                        continue;
                    }

                    if payload.error.is_some() {
                        let reason = sanitize_error_reason(payload.error.as_deref());
                        let _ = app_handle.emit_to(
                            "main",
                            DESKTOP_AUTH_CANCELLED_EVENT,
                            json!({
                                "state": expected_state,
                                "reason": reason,
                            }),
                        );
                        if payload.is_form {
                            let html = build_completion_html(false, "Sign-in cancelled", "You can close this tab and return to Vesper.");
                            write_http_response(
                                &mut stream,
                                "200 OK",
                                "text/html; charset=utf-8",
                                "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n",
                                &html,
                            );
                        } else {
                            let cors = build_cors_headers(&origin_owned);
                            write_http_response(&mut stream, "200 OK", "application/json; charset=utf-8", &cors, "{\"ok\":true}");
                        }
                        cancelled.store(true, Ordering::Relaxed);
                        break;
                    }

                    let id_token = is_safe_token(payload.id_token.as_deref());
                    let access_token = is_safe_token(payload.access_token.as_deref());
                    if id_token.is_none() && access_token.is_none() {
                        let cors = build_cors_headers(&origin_owned);
                        write_http_response(&mut stream, "400 Bad Request", "application/json; charset=utf-8", &cors, "{\"ok\":false,\"error\":\"Missing Google credential.\"}");
                        invalid_count += 1;
                        if invalid_count >= MAX_INVALID_REQUESTS {
                            break;
                        }
                        continue;
                    }

                    let _ = app_handle.emit_to(
                        "main",
                        DESKTOP_AUTH_CALLBACK_EVENT,
                        json!({
                            "state": expected_state,
                            "idToken": id_token,
                            "accessToken": access_token,
                        }),
                    );
                    crate::show_main_window(&app_handle);

                    if payload.is_form {
                        let html = build_completion_html(
                            true,
                            "Signed in to Vesper",
                            "Your Google account is connected. You can close this tab and return to the Vesper desktop app.",
                        );
                        write_http_response(
                            &mut stream,
                            "200 OK",
                            "text/html; charset=utf-8",
                            "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n",
                            &html,
                        );
                    } else {
                        let cors = build_cors_headers(&origin_owned);
                        write_http_response(&mut stream, "200 OK", "application/json; charset=utf-8", &cors, "{\"ok\":true}");
                    }

                    cancelled.store(true, Ordering::Relaxed);
                    break;
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(80));
                }
                Err(_) => {
                    thread::sleep(Duration::from_millis(120));
                }
            }
        }

        clear_session_if_current(&active_arc, session_id);
    });

    Ok(port)
}

#[tauri::command]
pub fn reopen_desktop_google_auth(auth_state: State<'_, DesktopAuthState>) -> Result<(), String> {
    let url = if let Ok(guard) = auth_state.active.lock() {
        guard.as_ref().map(|s| s.bridge_url.clone())
    } else {
        None
    };
    let Some(target_url) = url else {
        return Err("No active desktop sign-in session.".to_string());
    };
    open_system_browser(&target_url)
}

#[tauri::command]
pub fn cancel_desktop_google_auth(auth_state: State<'_, DesktopAuthState>) {
    if let Ok(mut guard) = auth_state.active.lock() {
        if let Some(active) = guard.take() {
            active.cancelled.store(true, Ordering::Relaxed);
        }
    }
}
