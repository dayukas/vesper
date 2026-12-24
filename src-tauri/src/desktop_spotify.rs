use std::io::Read;
use std::process::{Command, Stdio};

const MAX_RESPONSE_BYTES: usize = 3 * 1024 * 1024;
const MAX_REDIRECT_HOPS: usize = 3;
const STATUS_MARKER: &str = "\n__VESPER_HTTP_STATUS__:";
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

struct DesktopSpotifyHttpResponse {
    status: u16,
    body: String,
}

fn is_valid_spotify_kind(kind: &str) -> bool {
    matches!(kind, "track" | "album" | "playlist")
}

fn is_valid_spotify_id(id: &str) -> bool {
    let len = id.len();
    (15..=30).contains(&len) && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn parse_resource_target(target: &str) -> Result<(&str, &str), String> {
    let (kind, id) = target
        .trim()
        .split_once(':')
        .ok_or_else(|| "Invalid Spotify target format.".to_string())?;
    if !is_valid_spotify_kind(kind) || !is_valid_spotify_id(id) {
        return Err("Invalid Spotify resource identifier.".to_string());
    }
    Ok((kind, id))
}

fn is_allowed_short_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 300 || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    let Some(rest) = trimmed.strip_prefix("https://") else {
        return false;
    };
    let host_part = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host_part.to_ascii_lowercase();
    host == "spotify.link" || host == "spoti.fi"
}

fn is_allowed_open_spotify_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 500 || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    let Some(rest) = trimmed.strip_prefix("https://") else {
        return false;
    };
    let host_part = rest.split(['/', '?', '#']).next().unwrap_or("");
    host_part.eq_ignore_ascii_case("open.spotify.com")
}

fn resolve_curl_binary() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        if std::path::Path::new(r"C:\Windows\System32\curl.exe").exists() {
            return r"C:\Windows\System32\curl.exe";
        }
        "curl.exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        "curl"
    }
}

fn split_status_trailer(raw: &str) -> (u16, String) {
    if let Some(idx) = raw.rfind(STATUS_MARKER) {
        let status_str = raw[idx + STATUS_MARKER.len()..].trim();
        if let Ok(code) = status_str.parse::<u16>() {
            return (code, raw[..idx].to_string());
        }
    }
    (0, raw.to_string())
}

fn run_curl_get(url: &str, headers_only: bool, accept: &str) -> Result<DesktopSpotifyHttpResponse, String> {
    let mut cmd = Command::new(resolve_curl_binary());
    let mut args: Vec<&str> = vec![
        "--silent",
        "--show-error",
        "--compressed",
        "--proto",
        "=https",
        "--max-redirs",
        "0",
        "--max-time",
        if headers_only { "5" } else { "9" },
        "--connect-timeout",
        "4",
        "-A",
        USER_AGENT,
        "-H",
        "Accept-Language: en-US,en;q=0.9",
        "-H",
        accept,
        "-w",
        "\n__VESPER_HTTP_STATUS__:%{http_code}",
    ];
    if headers_only {
        args.push("-D");
        args.push("-");
        args.push("-o");
        #[cfg(target_os = "windows")]
        args.push("NUL");
        #[cfg(not(target_os = "windows"))]
        args.push("/dev/null");
        args.push("--head");
    }
    args.push(url);

    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start HTTP client: {}", e))?;

    let mut stdout_bytes = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        stdout
            .take((MAX_RESPONSE_BYTES + 1) as u64)
            .read_to_end(&mut stdout_bytes)
            .map_err(|e| format!("Could not read response: {}", e))?;
    }

    if stdout_bytes.len() > MAX_RESPONSE_BYTES {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Spotify metadata response exceeded size limit.".to_string());
    }

    let status = child
        .wait()
        .map_err(|e| format!("HTTP client failed: {}", e))?;

    let text = String::from_utf8_lossy(&stdout_bytes).into_owned();
    let (http_status, body) = split_status_trailer(&text);

    if !status.success() && http_status == 0 {
        return Err("Could not reach Spotify metadata endpoint.".to_string());
    }

    Ok(DesktopSpotifyHttpResponse {
        status: http_status,
        body,
    })
}

fn extract_location_header(headers_text: &str) -> Option<String> {
    for line in headers_text.lines() {
        let lower = line.to_ascii_lowercase();
        if lower.starts_with("location:") {
            let value = line[9..].trim();
            if !value.is_empty() {
                return Some(value.to_string());
            }
        }
    }
    None
}

fn resolve_short_link(raw_url: &str) -> Result<DesktopSpotifyHttpResponse, String> {
    if !is_allowed_short_url(raw_url) {
        return Err("Unsupported Spotify short link.".to_string());
    }
    let mut current = raw_url.trim().to_string();
    for _ in 0..MAX_REDIRECT_HOPS {
        let resp = run_curl_get(&current, true, "Accept: text/html")?;
        let Some(location) = extract_location_header(&resp.body) else {
            break;
        };
        if is_allowed_open_spotify_url(&location) {
            return Ok(DesktopSpotifyHttpResponse {
                status: 200,
                body: location,
            });
        }
        if is_allowed_short_url(&location) {
            current = location;
            continue;
        }
        break;
    }
    Err("Could not resolve Spotify short link.".to_string())
}

fn fetch_spotify_allowlisted_page(
    initial_url: &str,
    accept: &str,
) -> Result<DesktopSpotifyHttpResponse, String> {
    let mut current = initial_url.to_string();
    for _ in 0..=2 {
        let resp = run_curl_get(&current, false, accept)?;
        if matches!(resp.status, 301 | 302 | 303 | 307 | 308) {
            let hdrs = run_curl_get(&current, true, accept)?;
            if let Some(location) = extract_location_header(&hdrs.body) {
                let resolved = if location.starts_with('/') {
                    format!("https://open.spotify.com{}", location)
                } else {
                    location
                };
                if is_allowed_open_spotify_url(&resolved) {
                    current = resolved;
                    continue;
                }
            }
        }
        return Ok(resp);
    }
    Err("Spotify redirected too many times.".to_string())
}

#[tauri::command]
pub async fn desktop_spotify_public_fetch(
    resource: String,
    target: String,
) -> Result<String, String> {
    let resource_trimmed = resource.trim().to_string();
    let target_trimmed = target.trim().to_string();

    let resp = tauri::async_runtime::spawn_blocking(move || match resource_trimmed.as_str() {
        "embed" => {
            let (kind, id) = parse_resource_target(&target_trimmed)?;
            let url = format!("https://open.spotify.com/embed/{}/{}", kind, id);
            fetch_spotify_allowlisted_page(&url, "Accept: text/html,application/xhtml+xml")
        }
        "oembed" => {
            let (kind, id) = parse_resource_target(&target_trimmed)?;
            let url = format!(
                "https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2F{}%2F{}",
                kind, id
            );
            fetch_spotify_allowlisted_page(&url, "Accept: application/json")
        }
        "resolve_short" => resolve_short_link(&target_trimmed),
        _ => Err("Unsupported Spotify metadata resource.".to_string()),
    })
    .await
    .map_err(|e| format!("Background request failed: {}", e))??;

    Ok(serde_json::json!({
        "status": resp.status,
        "body": resp.body,
    })
    .to_string())
}
