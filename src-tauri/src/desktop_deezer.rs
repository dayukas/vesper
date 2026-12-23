use std::io::Read;
use std::process::{Command, Stdio};

const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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

fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", byte)),
        }
    }
    out
}

fn is_valid_numeric_id(raw: &str) -> bool {
    let len = raw.len();
    (1..=15).contains(&len) && raw.bytes().all(|b| b.is_ascii_digit())
}

fn sanitize_search_query(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_string();
    if cleaned.is_empty() || cleaned.len() > 160 {
        return Err("Invalid Deezer search query.".to_string());
    }
    Ok(cleaned)
}

fn build_allowed_deezer_url(resource: &str, target: &str, limit: u32) -> Result<String, String> {
    let safe_limit = limit.clamp(1, 25);
    match resource.trim() {
        "search_artist" => {
            let q = sanitize_search_query(target)?;
            Ok(format!(
                "https://api.deezer.com/search/artist?q={}&limit={}",
                percent_encode_query(&q),
                safe_limit
            ))
        }
        "search_track" => {
            let q = sanitize_search_query(target)?;
            Ok(format!(
                "https://api.deezer.com/search/track?q={}&limit={}",
                percent_encode_query(&q),
                safe_limit
            ))
        }
        "artist_related" => {
            let id = target.trim();
            if !is_valid_numeric_id(id) {
                return Err("Invalid Deezer artist ID.".to_string());
            }
            Ok(format!(
                "https://api.deezer.com/artist/{}/related?limit={}",
                id, safe_limit
            ))
        }
        "artist_radio" => {
            let id = target.trim();
            if !is_valid_numeric_id(id) {
                return Err("Invalid Deezer artist ID.".to_string());
            }
            Ok(format!(
                "https://api.deezer.com/artist/{}/radio?limit={}",
                id, safe_limit
            ))
        }
        "artist_top" => {
            let id = target.trim();
            if !is_valid_numeric_id(id) {
                return Err("Invalid Deezer artist ID.".to_string());
            }
            Ok(format!(
                "https://api.deezer.com/artist/{}/top?limit={}",
                id, safe_limit
            ))
        }
        _ => Err("Unsupported Deezer resource.".to_string()),
    }
}

fn perform_deezer_get(url: &str) -> Result<String, String> {
    let mut cmd = Command::new(resolve_curl_binary());
    cmd.args([
        "--silent",
        "--show-error",
        "--fail",
        "--compressed",
        "--proto",
        "=https",
        "--max-redirs",
        "0",
        "--max-time",
        "6",
        "--connect-timeout",
        "4",
        "-H",
        "Accept: application/json",
        "-A",
        USER_AGENT,
        url,
    ])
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

    let status = child
        .wait()
        .map_err(|e| format!("HTTP client failed: {}", e))?;

    if !status.success() {
        return Err("Deezer request failed.".to_string());
    }
    if stdout_bytes.len() > MAX_RESPONSE_BYTES {
        return Err("Deezer response exceeded size limit.".to_string());
    }

    String::from_utf8(stdout_bytes).map_err(|_| "Response was not valid UTF-8.".to_string())
}

#[tauri::command]
pub async fn desktop_deezer_public_get(
    resource: String,
    target: String,
    limit: Option<u32>,
) -> Result<String, String> {
    let url = build_allowed_deezer_url(&resource, &target, limit.unwrap_or(10))?;
    tauri::async_runtime::spawn_blocking(move || perform_deezer_get(&url))
        .await
        .map_err(|e| format!("Background request failed: {}", e))?
}
