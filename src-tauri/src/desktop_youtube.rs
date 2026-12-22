use std::io::{Read, Write};
use std::process::{Command, Stdio};

const MAX_BODY_BYTES: usize = 8 * 1024;
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

fn resolve_allowed_endpoint(endpoint: &str) -> Result<&'static str, String> {
    match endpoint.trim() {
        "music_search" => Ok("https://music.youtube.com/youtubei/v1/search?prettyPrint=false"),
        "web_search" => Ok("https://www.youtube.com/youtubei/v1/search?prettyPrint=false"),
        "music_next" => Ok("https://music.youtube.com/youtubei/v1/next?prettyPrint=false"),
        _ => Err("Unsupported YouTube Innertube endpoint.".to_string()),
    }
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

fn perform_innertube_post(url: &str, body_json: &str) -> Result<String, String> {
    if body_json.len() > MAX_BODY_BYTES {
        return Err("Request body too large.".to_string());
    }
    // Verify caller supplied valid JSON before passing over stdin
    let parsed: serde_json::Value =
        serde_json::from_str(body_json).map_err(|_| "Invalid JSON request body.".to_string())?;
    let serialized =
        serde_json::to_vec(&parsed).map_err(|_| "Could not serialize JSON body.".to_string())?;

    let mut cmd = Command::new(resolve_curl_binary());
    cmd.args([
        "--silent",
        "--show-error",
        "--fail",
        "--compressed",
        "--max-time",
        "8",
        "--connect-timeout",
        "4",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "-H",
        "Origin: https://music.youtube.com",
        "-A",
        USER_AGENT,
        "--data-binary",
        "@-",
        url,
    ])
    .stdin(Stdio::piped())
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

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&serialized)
            .map_err(|e| format!("Could not send request body: {}", e))?;
    }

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
        return Err("YouTube Music request failed.".to_string());
    }
    if stdout_bytes.len() > MAX_RESPONSE_BYTES {
        return Err("YouTube Music response exceeded size limit.".to_string());
    }

    let text =
        String::from_utf8(stdout_bytes).map_err(|_| "Response was not valid UTF-8.".to_string())?;
    Ok(text)
}

#[tauri::command]
pub async fn desktop_youtube_innertube_request(
    endpoint: String,
    body_json: String,
) -> Result<String, String> {
    let url = resolve_allowed_endpoint(&endpoint)?;
    let url_owned = url.to_string();
    tauri::async_runtime::spawn_blocking(move || perform_innertube_post(&url_owned, &body_json))
        .await
        .map_err(|e| format!("Background request failed: {}", e))?
}
