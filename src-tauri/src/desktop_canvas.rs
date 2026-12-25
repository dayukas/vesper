use std::io::Read;
use std::process::{Command, Stdio};

const MAX_RESPONSE_BYTES: usize = 3 * 1024 * 1024;
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

struct DesktopCanvasHttpResponse {
    status: u16,
    body: String,
}

const STATUS_MARKER: &str = "\n__VESPER_HTTP_STATUS__:";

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

fn is_valid_country(cc: &str) -> bool {
    cc.len() == 2 && cc.bytes().all(|b| b.is_ascii_lowercase())
}

fn is_valid_numeric_id(id: &str) -> bool {
    let len = id.len();
    (4..=16).contains(&len) && id.bytes().all(|b| b.is_ascii_digit())
}

fn is_valid_asset_js_name(name: &str) -> bool {
    let len = name.len();
    if !(6..=120).contains(&len) || !name.ends_with(".js") || name.contains("..") {
        return false;
    }
    name.starts_with("index~")
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'~' | b'.' | b'_' | b'-'))
}

fn is_valid_jwt_token(token: &str) -> bool {
    if !(60..=1200).contains(&token.len()) || !token.starts_with("eyJ") {
        return false;
    }
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return false;
    }
    parts.iter().all(|part| {
        part.len() >= 10
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    })
}

fn is_allowed_music_video_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 360
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return false;
    }
    let Some(rest) = trimmed.strip_prefix("https://music.apple.com/") else {
        return false;
    };
    let mut segs = rest.split('/');
    let Some(cc) = segs.next() else {
        return false;
    };
    let Some(kind) = segs.next() else {
        return false;
    };
    let Some(slug) = segs.next() else {
        return false;
    };
    let Some(id) = segs.next() else {
        return false;
    };
    if segs.next().is_some() {
        return false;
    }
    is_valid_country(cc)
        && kind == "music-video"
        && !slug.is_empty()
        && slug.len() <= 180
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && is_valid_numeric_id(id)
}

fn run_curl_get(
    url: &str,
    accept_header: &str,
    auth_header: Option<&str>,
    include_apple_origin: bool,
) -> Result<DesktopCanvasHttpResponse, String> {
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
        "6",
        "--connect-timeout",
        "4",
        "-A",
        USER_AGENT,
        "-H",
        "Accept-Language: en-US,en;q=0.9",
        "-H",
        accept_header,
    ];
    if include_apple_origin {
        args.push("-H");
        args.push("Origin: https://music.apple.com");
        args.push("-H");
        args.push("Referer: https://music.apple.com/");
    }
    if let Some(auth) = auth_header {
        args.push("-H");
        args.push(auth);
    }
    args.push("-w");
    args.push("\n__VESPER_HTTP_STATUS__:%{http_code}");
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
        return Err("Canvas metadata response exceeded size limit.".to_string());
    }

    let status = child
        .wait()
        .map_err(|e| format!("HTTP client failed: {}", e))?;

    let text = String::from_utf8_lossy(&stdout_bytes).into_owned();
    let (http_status, body) = split_status_trailer(&text);

    if !status.success() && http_status == 0 {
        return Err("Could not reach Apple Music metadata endpoint.".to_string());
    }

    Ok(DesktopCanvasHttpResponse {
        status: http_status,
        body,
    })
}

fn parse_country_and_id(target: &str) -> Result<(String, String), String> {
    let (cc, id) = target
        .trim()
        .split_once(':')
        .ok_or_else(|| "Invalid album target format.".to_string())?;
    let cc_lower = cc.to_ascii_lowercase();
    if !is_valid_country(&cc_lower) || !is_valid_numeric_id(id) {
        return Err("Invalid Apple Music album identifier.".to_string());
    }
    Ok((cc_lower, id.to_string()))
}

#[tauri::command]
pub async fn desktop_canvas_public_fetch(
    resource: String,
    target: String,
) -> Result<String, String> {
    let resource_trimmed = resource.trim().to_string();
    let target_trimmed = target.trim().to_string();

    let resp = tauri::async_runtime::spawn_blocking(move || match resource_trimmed.as_str() {
        "apple_browse" => run_curl_get(
            "https://music.apple.com/us/browse",
            "Accept: text/html,application/xhtml+xml",
            None,
            false,
        ),
        "apple_asset_js" => {
            if !is_valid_asset_js_name(&target_trimmed) {
                return Err("Invalid Apple Music asset name.".to_string());
            }
            let url = format!("https://music.apple.com/assets/{}", target_trimmed);
            run_curl_get(&url, "Accept: application/javascript,*/*", None, false)
        }
        "apple_album_html" => {
            let (cc, id) = parse_country_and_id(&target_trimmed)?;
            let url = format!("https://music.apple.com/{}/album/{}", cc, id);
            run_curl_get(&url, "Accept: text/html,application/xhtml+xml", None, false)
        }
        "apple_editorial_video" => {
            let mut parts = target_trimmed.splitn(3, ':');
            let cc = parts
                .next()
                .ok_or_else(|| "Missing storefront.".to_string())?
                .to_ascii_lowercase();
            let id = parts
                .next()
                .ok_or_else(|| "Missing album ID.".to_string())?;
            let token = parts
                .next()
                .ok_or_else(|| "Missing Apple token.".to_string())?;
            if !is_valid_country(&cc) || !is_valid_numeric_id(id) || !is_valid_jwt_token(token) {
                return Err("Invalid Apple editorialVideo request.".to_string());
            }
            let url = format!(
                "https://amp-api.music.apple.com/v1/catalog/{}/albums/{}?extend=editorialVideo",
                cc, id
            );
            let auth_header = format!("Authorization: Bearer {}", token);
            run_curl_get(&url, "Accept: application/json", Some(&auth_header), true)
        }
        "apple_music_video_page" => {
            if !is_allowed_music_video_url(&target_trimmed) {
                return Err("Invalid Apple Music video URL.".to_string());
            }
            run_curl_get(
                &target_trimmed,
                "Accept: text/html,application/xhtml+xml",
                None,
                false,
            )
        }
        _ => Err("Unsupported Canvas metadata resource.".to_string()),
    })
    .await
    .map_err(|e| format!("Background request failed: {}", e))??;

    Ok(serde_json::json!({
        "status": resp.status,
        "body": resp.body,
    })
    .to_string())
}
