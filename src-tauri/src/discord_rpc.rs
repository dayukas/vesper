use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

const DISCORD_APP_ID: &str = "1585377115266617348";
const VESPER_LOGO_ASSET: &str = "vesper_logo";
const VESPER_WEB_URL: &str = "https://vesper.ds-yukas.workers.dev";
const RECONNECT_INTERVAL: Duration = Duration::from_secs(15);
const MIN_UPDATE_INTERVAL: Duration = Duration::from_millis(800);
const MAX_DISCORD_TEXT_CHARS: usize = 128;
const MAX_BUTTON_LABEL_CHARS: usize = 32;
const MAX_BUTTON_URL_LEN: usize = 512;
const MAX_ARTWORK_URL_LEN: usize = 256;

#[derive(Clone, Debug)]
struct PresencePayload {
    is_playing: bool,
    track_title: Option<String>,
    track_artist: Option<String>,
    track_album: Option<String>,
    artwork_url: Option<String>,
    track_url: Option<String>,
    party_url: Option<String>,
    position_sec: Option<f64>,
    duration_sec: Option<f64>,
}

impl Default for PresencePayload {
    fn default() -> Self {
        Self {
            is_playing: false,
            track_title: None,
            track_artist: None,
            track_album: None,
            artwork_url: None,
            track_url: None,
            party_url: None,
            position_sec: None,
            duration_sec: None,
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct PresenceFingerprint {
    is_playing: bool,
    track_title: Option<String>,
    track_artist: Option<String>,
    track_album: Option<String>,
    artwork_url: Option<String>,
    track_url: Option<String>,
    party_url: Option<String>,
    duration_sec: i64,
    // Anchor epoch second when playing so seek jumps (>= 3s) invalidate the fingerprint
    // while natural playback progression does not spam Discord IPC.
    started_at_sec: Option<i64>,
}

enum RpcCommand {
    SetEnabled(bool),
    UpdatePresence(PresencePayload),
    Shutdown,
}

pub struct DiscordRpcState {
    tx: Mutex<Sender<RpcCommand>>,
}

impl DiscordRpcState {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<RpcCommand>();
        thread::Builder::new()
            .name("vesper-discord-rpc".to_string())
            .spawn(move || run_worker(rx))
            .ok();
        Self { tx: Mutex::new(tx) }
    }

    pub fn set_enabled(&self, enabled: bool) {
        if let Ok(guard) = self.tx.lock() {
            let _ = guard.send(RpcCommand::SetEnabled(enabled));
        }
    }

    pub fn shutdown(&self) {
        if let Ok(guard) = self.tx.lock() {
            let _ = guard.send(RpcCommand::Shutdown);
        }
    }

    fn update_presence(&self, payload: PresencePayload) {
        if let Ok(guard) = self.tx.lock() {
            let _ = guard.send(RpcCommand::UpdatePresence(payload));
        }
    }
}

impl Default for DiscordRpcState {
    fn default() -> Self {
        Self::new()
    }
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn clean_text(raw: Option<&str>) -> Option<String> {
    let cleaned: String = raw?
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_string();
    if cleaned.is_empty() {
        return None;
    }
    let truncated = if cleaned.chars().count() > MAX_DISCORD_TEXT_CHARS {
        let head: String = cleaned.chars().take(MAX_DISCORD_TEXT_CHARS - 1).collect();
        format!("{}…", head.trim_end())
    } else {
        cleaned
    };
    // Discord rejects single-character details/state/asset text fields (< 2 chars).
    if truncated.chars().count() < 2 {
        Some(format!("{} ", truncated))
    } else {
        Some(truncated)
    }
}

fn is_meaningful_album(album: &str, title: &str) -> bool {
    let trimmed = album.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower == "single" || lower == "unknown album" || lower == "unknown" {
        return false;
    }
    // Avoid repeating identical track title as "Artist · Title" right beneath "Title".
    lower != title.trim().to_ascii_lowercase()
}

fn sanitize_artwork_url(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_ARTWORK_URL_LEN {
        return None;
    }
    if !trimmed.starts_with("https://") {
        return None;
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("tauri.localhost")
        || lower.starts_with("https://localhost")
        || lower.starts_with("https://127.0.0.1")
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn sanitize_button_url(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_BUTTON_URL_LEN {
        return None;
    }
    if !trimmed.starts_with("https://") {
        return None;
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("tauri.localhost")
        || lower.starts_with("https://localhost")
        || lower.starts_with("https://127.0.0.1")
    {
        return None;
    }
    // Restrict clickable Discord buttons strictly to Vesper's own web origin.
    if lower != VESPER_WEB_URL
        && !lower.starts_with("https://vesper.ds-yukas.workers.dev/")
        && !lower.starts_with("https://vesper.ds-yukas.workers.dev?")
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn clean_button_label(label: &str) -> String {
    let trimmed = label.trim();
    if trimmed.chars().count() > MAX_BUTTON_LABEL_CHARS {
        let head: String = trimmed.chars().take(MAX_BUTTON_LABEL_CHARS - 1).collect();
        format!("{}…", head.trim_end())
    } else {
        trimmed.to_string()
    }
}

fn build_buttons(payload: &PresencePayload, has_track: bool) -> Vec<serde_json::Value> {
    let mut buttons = Vec::with_capacity(2);

    if has_track {
        if let Some(url) = sanitize_button_url(payload.track_url.as_deref()) {
            buttons.push(serde_json::json!({
                "label": clean_button_label("Play on Vesper"),
                "url": url
            }));
        }
    }

    if let Some(party_url) = sanitize_button_url(payload.party_url.as_deref()) {
        buttons.push(serde_json::json!({
            "label": clean_button_label("Listen Along"),
            "url": party_url
        }));
    } else {
        buttons.push(serde_json::json!({
            "label": clean_button_label("Open Vesper"),
            "url": VESPER_WEB_URL
        }));
    }

    // Strictly enforce Discord's 2-button limit.
    buttons.truncate(2);
    buttons
}

fn compute_timestamps(payload: &PresencePayload) -> Option<(i64, Option<i64>)> {
    if !payload.is_playing {
        // Clear both start and end timestamps when paused so the progress bar stops cleanly.
        return None;
    }
    let now = now_unix_secs();
    let duration = payload
        .duration_sec
        .filter(|d| d.is_finite() && *d > 0.0)
        .map(|d| d.round() as i64)
        .filter(|d| *d > 0);
    let raw_pos = payload
        .position_sec
        .filter(|p| p.is_finite() && *p >= 0.0)
        .map(|p| p.round() as i64)
        .unwrap_or(0);
    if let Some(dur) = duration {
        let clamped_pos = raw_pos.min(dur);
        let start = now - clamped_pos;
        let end = start + dur;
        if end > start {
            return Some((start, Some(end)));
        }
    }
    Some((now - raw_pos, None))
}

fn build_fingerprint(payload: &PresencePayload, timestamps: Option<(i64, Option<i64>)>) -> PresenceFingerprint {
    let duration_sec = payload
        .duration_sec
        .filter(|d| d.is_finite() && *d > 0.0)
        .map(|d| d.round() as i64)
        .unwrap_or(0);
    PresenceFingerprint {
        is_playing: payload.is_playing,
        track_title: clean_text(payload.track_title.as_deref()),
        track_artist: clean_text(payload.track_artist.as_deref()),
        track_album: clean_text(payload.track_album.as_deref()),
        artwork_url: sanitize_artwork_url(payload.artwork_url.as_deref()),
        track_url: sanitize_button_url(payload.track_url.as_deref()),
        party_url: sanitize_button_url(payload.party_url.as_deref()),
        duration_sec,
        started_at_sec: timestamps.map(|(start, _)| start),
    }
}

fn is_duplicate_update(prev: Option<&PresenceFingerprint>, next: &PresenceFingerprint) -> bool {
    let Some(p) = prev else {
        return false;
    };
    if p.is_playing != next.is_playing
        || p.track_title != next.track_title
        || p.track_artist != next.track_artist
        || p.track_album != next.track_album
        || p.artwork_url != next.artwork_url
        || p.track_url != next.track_url
        || p.party_url != next.party_url
        || p.duration_sec != next.duration_sec
    {
        return false;
    }
    match (p.started_at_sec, next.started_at_sec) {
        (Some(a), Some(b)) => (a - b).abs() < 3,
        (None, None) => true,
        _ => false,
    }
}

fn build_activity_json(
    payload: &PresencePayload,
    timestamps: Option<(i64, Option<i64>)>,
    nonce: u64,
) -> serde_json::Value {
    let title = clean_text(payload.track_title.as_deref());
    let artist = clean_text(payload.track_artist.as_deref());
    let album = clean_text(payload.track_album.as_deref());
    let artwork = sanitize_artwork_url(payload.artwork_url.as_deref());

    let mut activity = serde_json::Map::new();
    // Discord activity type 2 = Listening (Spotify-style profile card).
    activity.insert("type".to_string(), serde_json::json!(2));

    let has_track = title.is_some();
    if let Some(track_title) = title {
        // Show "Listening to <Track Title>" in member lists while playing,
        // and fall back to "Listening to Vesper" when paused.
        let status_display_type = if payload.is_playing { 2 } else { 0 };
        activity.insert(
            "status_display_type".to_string(),
            serde_json::json!(status_display_type),
        );
        activity.insert("details".to_string(), serde_json::json!(track_title));

        let meaningful_album = album
            .as_deref()
            .filter(|al| is_meaningful_album(al, &track_title));

        let state_text = match (payload.is_playing, artist.as_deref(), meaningful_album) {
            (false, Some(a), Some(al))
                if a.chars().count() + al.chars().count() + 12 <= MAX_DISCORD_TEXT_CHARS =>
            {
                let paused = format!("{} · {} (Paused)", a.trim_end(), al.trim_end());
                clean_text(Some(&paused)).unwrap_or_else(|| "Paused".to_string())
            }
            (false, Some(a), Some(_)) | (false, Some(a), None) => {
                let paused = format!("{} (Paused)", a.trim_end());
                clean_text(Some(&paused)).unwrap_or_else(|| "Paused".to_string())
            }
            (false, None, _) => "Paused".to_string(),
            (true, Some(a), Some(al))
                if a.chars().count() + al.chars().count() + 3 <= MAX_DISCORD_TEXT_CHARS =>
            {
                clean_text(Some(&format!("{} · {}", a.trim_end(), al.trim_end())))
                    .unwrap_or_else(|| a.to_string())
            }
            (true, Some(a), _) => a.to_string(),
            (true, None, Some(al)) => al.to_string(),
            (true, None, None) => "Listening on Vesper".to_string(),
        };
        activity.insert("state".to_string(), serde_json::json!(state_text));

        if let Some((start, end_opt)) = timestamps {
            let mut ts = serde_json::Map::new();
            ts.insert("start".to_string(), serde_json::json!(start));
            if let Some(end) = end_opt {
                ts.insert("end".to_string(), serde_json::json!(end));
            }
            activity.insert("timestamps".to_string(), serde_json::Value::Object(ts));
        }

        let large_text = meaningful_album
            .map(|al| al.to_string())
            .unwrap_or_else(|| "Vesper".to_string());

        let assets = if let Some(url) = artwork {
            // Live HTTPS album art with a small Vesper badge in the corner.
            let small_text = if payload.is_playing {
                "Vesper"
            } else {
                "Paused"
            };
            serde_json::json!({
                "large_image": url,
                "large_text": large_text,
                "small_image": VESPER_LOGO_ASSET,
                "small_text": small_text
            })
        } else {
            // Graceful fallback to the uploaded `vesper_logo` Discord asset.
            serde_json::json!({
                "large_image": VESPER_LOGO_ASSET,
                "large_text": large_text
            })
        };
        activity.insert("assets".to_string(), assets);
    } else {
        // Idle state when app is open with no active track: "Listening to Vesper".
        activity.insert("status_display_type".to_string(), serde_json::json!(0));
        activity.insert("details".to_string(), serde_json::json!("Listening to Vesper"));
        activity.insert("state".to_string(), serde_json::json!("Browsing library"));
        activity.insert(
            "assets".to_string(),
            serde_json::json!({
                "large_image": VESPER_LOGO_ASSET,
                "large_text": "Vesper Music Player"
            }),
        );
    }

    let buttons = build_buttons(payload, has_track);
    if !buttons.is_empty() {
        activity.insert("buttons".to_string(), serde_json::Value::Array(buttons));
    }

    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": serde_json::Value::Object(activity)
        },
        "nonce": nonce.to_string()
    })
}

fn send_activity(
    client: &mut DiscordIpcClient,
    payload: &PresencePayload,
    timestamps: Option<(i64, Option<i64>)>,
    nonce: u64,
) -> bool {
    let frame = build_activity_json(payload, timestamps, nonce);
    if client.send(frame, 1).is_err() {
        return false;
    }
    // Drain Discord's ACK frame and detect closed/broken named pipes immediately.
    client.recv().is_ok()
}

fn disconnect_client(client_slot: &mut Option<DiscordIpcClient>) {
    if let Some(mut client) = client_slot.take() {
        let _ = client.clear_activity();
        let _ = client.close();
    }
}

fn try_connect_and_publish(
    client_slot: &mut Option<DiscordIpcClient>,
    latest_payload: &PresencePayload,
    last_sent: &mut Option<PresenceFingerprint>,
    last_sent_at: &mut Option<std::time::Instant>,
    nonce: &mut u64,
    force: bool,
) {
    let was_disconnected = client_slot.is_none();
    if was_disconnected {
        let mut client = DiscordIpcClient::new(DISCORD_APP_ID);
        if client.connect().is_err() {
            return;
        }
        *client_slot = Some(client);
    }

    let timestamps = compute_timestamps(latest_payload);
    let fingerprint = build_fingerprint(latest_payload, timestamps);

    if !force && !was_disconnected && is_duplicate_update(last_sent.as_ref(), &fingerprint) {
        return;
    }

    if !force && !was_disconnected {
        if let Some(prev_instant) = *last_sent_at {
            if prev_instant.elapsed() < MIN_UPDATE_INTERVAL {
                thread::sleep(MIN_UPDATE_INTERVAL.saturating_sub(prev_instant.elapsed()));
            }
        }
    }

    if let Some(client) = client_slot.as_mut() {
        *nonce = nonce.wrapping_add(1);
        if send_activity(client, latest_payload, timestamps, *nonce) {
            *last_sent = Some(fingerprint);
            *last_sent_at = Some(std::time::Instant::now());
        } else {
            let _ = client.close();
            *client_slot = None;
            *last_sent = None;
        }
    }
}

fn run_worker(rx: mpsc::Receiver<RpcCommand>) {
    // Wait for the frontend's persisted preference (default ON) before opening Discord IPC
    // so users who disabled "Show activity on Discord" never flash an initial status.
    let mut enabled = false;
    let mut latest_payload = PresencePayload::default();
    let mut last_sent: Option<PresenceFingerprint> = None;
    let mut last_sent_at: Option<std::time::Instant> = None;
    let mut client: Option<DiscordIpcClient> = None;
    let mut nonce: u64 = 0;

    loop {
        let event = if enabled && client.is_none() {
            rx.recv_timeout(RECONNECT_INTERVAL)
        } else {
            rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
        };

        match event {
            Ok(RpcCommand::SetEnabled(next_enabled)) => {
                if next_enabled == enabled {
                    continue;
                }
                enabled = next_enabled;
                if enabled {
                    try_connect_and_publish(
                        &mut client,
                        &latest_payload,
                        &mut last_sent,
                        &mut last_sent_at,
                        &mut nonce,
                        true,
                    );
                } else {
                    last_sent = None;
                    disconnect_client(&mut client);
                }
            }
            Ok(RpcCommand::UpdatePresence(payload)) => {
                latest_payload = payload;
                if enabled {
                    try_connect_and_publish(
                        &mut client,
                        &latest_payload,
                        &mut last_sent,
                        &mut last_sent_at,
                        &mut nonce,
                        false,
                    );
                }
            }
            Ok(RpcCommand::Shutdown) | Err(RecvTimeoutError::Disconnected) => {
                disconnect_client(&mut client);
                break;
            }
            Err(RecvTimeoutError::Timeout) => {
                if enabled && client.is_none() {
                    try_connect_and_publish(
                        &mut client,
                        &latest_payload,
                        &mut last_sent,
                        &mut last_sent_at,
                        &mut nonce,
                        true,
                    );
                }
            }
        }
    }
}

#[tauri::command]
pub fn set_discord_rpc_enabled(enabled: bool, state: State<'_, DiscordRpcState>) {
    state.set_enabled(enabled);
}

#[tauri::command]
pub fn update_discord_rpc_presence(
    is_playing: bool,
    track_title: Option<String>,
    track_artist: Option<String>,
    track_album: Option<String>,
    artwork_url: Option<String>,
    track_url: Option<String>,
    party_url: Option<String>,
    position_sec: Option<f64>,
    duration_sec: Option<f64>,
    state: State<'_, DiscordRpcState>,
) {
    state.update_presence(PresencePayload {
        is_playing,
        track_title,
        track_artist,
        track_album,
        artwork_url,
        track_url,
        party_url,
        position_sec,
        duration_sec,
    });
}
