use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

const DISCORD_APP_ID: &str = "1585377115266617348";
const VESPER_WEB_URL: &str = "https://vesper.ds-yukas.workers.dev";
// Direct HTTPS logo works immediately in Discord without requiring a Developer Portal asset key upload.
const VESPER_LOGO_URL: &str = "https://vesper.ds-yukas.workers.dev/pwa-512x512.png";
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
    artist_url: Option<String>,
    party_url: Option<String>,
    party_id: Option<String>,
    party_size: Option<u32>,
    party_max: Option<u32>,
    listener_name: Option<String>,
    display_mode: Option<String>,
    clear_on_pause: bool,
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
            artist_url: None,
            party_url: None,
            party_id: None,
            party_size: None,
            party_max: None,
            listener_name: None,
            display_mode: None,
            clear_on_pause: true,
            position_sec: None,
            duration_sec: None,
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct PresenceFingerprint {
    is_playing: bool,
    cleared: bool,
    clear_on_pause: bool,
    track_title: Option<String>,
    track_artist: Option<String>,
    track_album: Option<String>,
    artwork_url: Option<String>,
    track_url: Option<String>,
    artist_url: Option<String>,
    party_url: Option<String>,
    party_id: Option<String>,
    party_size: Option<u32>,
    party_max: Option<u32>,
    listener_name: Option<String>,
    display_mode: Option<String>,
    duration_sec: i64,
    // Anchor epoch second when playing so seek jumps (>= 3s) invalidate the fingerprint
    // while natural playback progression does not spam Discord IPC.
    started_at_sec: Option<i64>,
    // Track exact position while paused so frozen paused text and ?t= Listen Along link stay accurate.
    paused_pos_sec: Option<i64>,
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

fn is_meaningful_album(album: &str, title: &str, artist: Option<&str>) -> bool {
    let trimmed = album.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "single"
            | "unknown album"
            | "unknown"
            | "vesper"
            | "music"
            | "youtube music"
            | "youtube"
            | "audius"
            | "deezer"
            | "jamendo"
            | "soundcloud"
            | "internet archive"
            | "hearthis.at"
            | "openverse"
            | "ccmixter"
            | "fma"
            | "preview"
            | "shared track"
            | "listen along"
            | "various artists"
    ) {
        return false;
    }
    if lower.ends_with(" - single") || lower.ends_with(" (single)") {
        return false;
    }
    // Avoid repeating identical track title or artist name as a redundant album line.
    if lower == title.trim().to_ascii_lowercase() {
        return false;
    }
    if let Some(ar) = artist {
        if lower == ar.trim().to_ascii_lowercase() {
            return false;
        }
    }
    true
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
        && !lower.starts_with("https://vesper.ds-yukas.workers.dev#")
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

fn append_button_params(base_url: &str, params: &str) -> String {
    let (before_hash, hash_suffix) = match base_url.find('#') {
        Some(idx) => (&base_url[..idx], &base_url[idx..]),
        None => (base_url, ""),
    };
    let existing_keys: Vec<&str> = before_hash
        .split_once('?')
        .map(|(_, q)| {
            q.split('&')
                .filter_map(|pair| pair.split_once('=').map(|(k, _)| k))
                .collect()
        })
        .unwrap_or_default();
    let filtered: Vec<&str> = params
        .split('&')
        .filter(|pair| {
            pair.split_once('=')
                .map(|(k, _)| !existing_keys.contains(&k))
                .unwrap_or(false)
        })
        .collect();
    if filtered.is_empty() {
        return base_url.to_string();
    }
    let sep = if before_hash.contains('?') { '&' } else { '?' };
    let candidate = format!("{}{}{}{}", before_hash, sep, filtered.join("&"), hash_suffix);
    sanitize_button_url(Some(&candidate)).unwrap_or_else(|| base_url.to_string())
}

fn compute_paused_pos_sec(payload: &PresencePayload) -> i64 {
    let raw_pos = payload
        .position_sec
        .filter(|p| p.is_finite() && *p >= 0.0)
        .map(|p| p.round() as i64)
        .unwrap_or(0);
    if let Some(dur) = payload
        .duration_sec
        .filter(|d| d.is_finite() && *d > 0.0)
        .map(|d| d.round() as i64)
        .filter(|d| *d > 0)
    {
        raw_pos.min(dur)
    } else {
        raw_pos
    }
}

fn format_mm_ss(total_sec: i64) -> String {
    let safe = total_sec.max(0);
    let mins = safe / 60;
    let secs = safe % 60;
    format!("{}:{:02}", mins, secs)
}

fn should_clear_activity(payload: &PresencePayload) -> bool {
    !payload.is_playing && payload.clear_on_pause && payload.track_title.is_some()
}

fn build_buttons(
    payload: &PresencePayload,
    has_track: bool,
    timestamps: Option<(i64, Option<i64>)>,
) -> Vec<serde_json::Value> {
    let mut buttons = Vec::with_capacity(2);
    let safe_track_url = if has_track {
        sanitize_button_url(payload.track_url.as_deref())
    } else {
        None
    };

    if let Some(ref url) = safe_track_url {
        buttons.push(serde_json::json!({
            "label": clean_button_label("Play Track"),
            "url": append_button_params(url, "autoplay=1")
        }));
    }

    if let Some(party_url) = sanitize_button_url(payload.party_url.as_deref()) {
        buttons.push(serde_json::json!({
            "label": clean_button_label("Listen Along"),
            "url": party_url
        }));
    } else if let Some(ref url) = safe_track_url {
        // Without a manual party, anchor the Listen Along link to the constant start
        // epoch second while playing (zero per-second IPC spam) or the paused position.
        let sync_url = if let Some((start, _)) = timestamps {
            append_button_params(url, &format!("at={}&listen=1", start))
        } else {
            let pos = compute_paused_pos_sec(payload);
            append_button_params(url, &format!("t={}&listen=1", pos))
        };
        buttons.push(serde_json::json!({
            "label": clean_button_label("Listen Along"),
            "url": sync_url
        }));
    } else {
        buttons.push(serde_json::json!({
            "label": clean_button_label("Explore Music"),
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

fn normalize_party_id(raw: Option<&str>) -> Option<String> {
    let cleaned: String = raw?
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(32)
        .collect();
    if cleaned.len() >= 2 {
        Some(cleaned)
    } else {
        None
    }
}

fn normalize_display_mode(raw: Option<&str>) -> &'static str {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("artist") => "artist",
        Some("app") => "app",
        _ => "track",
    }
}

fn build_fingerprint(payload: &PresencePayload, timestamps: Option<(i64, Option<i64>)>) -> PresenceFingerprint {
    let duration_sec = payload
        .duration_sec
        .filter(|d| d.is_finite() && *d > 0.0)
        .map(|d| d.round() as i64)
        .unwrap_or(0);
    PresenceFingerprint {
        is_playing: payload.is_playing,
        cleared: should_clear_activity(payload),
        clear_on_pause: payload.clear_on_pause,
        track_title: clean_text(payload.track_title.as_deref()),
        track_artist: clean_text(payload.track_artist.as_deref()),
        track_album: clean_text(payload.track_album.as_deref()),
        artwork_url: sanitize_artwork_url(payload.artwork_url.as_deref()),
        track_url: sanitize_button_url(payload.track_url.as_deref()),
        artist_url: sanitize_button_url(payload.artist_url.as_deref()),
        party_url: sanitize_button_url(payload.party_url.as_deref()),
        party_id: normalize_party_id(payload.party_id.as_deref()),
        party_size: payload.party_size,
        party_max: payload.party_max,
        listener_name: clean_text(payload.listener_name.as_deref()),
        display_mode: Some(normalize_display_mode(payload.display_mode.as_deref()).to_string()),
        duration_sec,
        started_at_sec: timestamps.map(|(start, _)| start),
        paused_pos_sec: if payload.is_playing {
            None
        } else {
            Some(compute_paused_pos_sec(payload))
        },
    }
}

fn is_duplicate_update(prev: Option<&PresenceFingerprint>, next: &PresenceFingerprint) -> bool {
    let Some(p) = prev else {
        return false;
    };
    if p.cleared && next.cleared {
        return true;
    }
    if p.is_playing != next.is_playing
        || p.cleared != next.cleared
        || p.clear_on_pause != next.clear_on_pause
        || p.track_title != next.track_title
        || p.track_artist != next.track_artist
        || p.track_album != next.track_album
        || p.artwork_url != next.artwork_url
        || p.track_url != next.track_url
        || p.artist_url != next.artist_url
        || p.party_url != next.party_url
        || p.party_id != next.party_id
        || p.party_size != next.party_size
        || p.party_max != next.party_max
        || p.listener_name != next.listener_name
        || p.display_mode != next.display_mode
        || p.duration_sec != next.duration_sec
    {
        return false;
    }
    match (p.paused_pos_sec, next.paused_pos_sec) {
        (Some(a), Some(b)) if (a - b).abs() < 3 => {}
        (None, None) => {}
        _ => return false,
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
    let safe_track_url = sanitize_button_url(payload.track_url.as_deref());
    let safe_artist_url = sanitize_button_url(payload.artist_url.as_deref());
    let safe_listener = clean_text(payload.listener_name.as_deref());
    let mode = normalize_display_mode(payload.display_mode.as_deref());

    if let Some(track_title) = title {
        // Respect the user's preferred member-list display mode while playing,
        // and fall back cleanly to "Listening to Vesper" (0) when paused.
        let status_display_type = if payload.is_playing {
            match mode {
                "artist" => 1,
                "app" => 0,
                _ => 2,
            }
        } else {
            0
        };
        activity.insert(
            "status_display_type".to_string(),
            serde_json::json!(status_display_type),
        );
        activity.insert("details".to_string(), serde_json::json!(track_title));
        if let Some(ref url) = safe_track_url {
            activity.insert(
                "details_url".to_string(),
                serde_json::json!(append_button_params(url, "autoplay=1")),
            );
        }

        let meaningful_album = album
            .as_deref()
            .filter(|al| is_meaningful_album(al, &track_title, artist.as_deref()));

        // Keep state focused on the artist (and exact frozen timestamp when paused) so Discord
        // does not print the album name twice underneath itself (state + large_text).
        let paused_stamp = format_mm_ss(compute_paused_pos_sec(payload));
        let state_used_album = payload.is_playing && artist.is_none() && meaningful_album.is_some();
        let state_text = match (payload.is_playing, artist.as_deref()) {
            (false, Some(a)) => {
                let paused = format!("{} · Paused at {}", a.trim_end(), paused_stamp);
                clean_text(Some(&paused)).unwrap_or_else(|| format!("Paused at {}", paused_stamp))
            }
            (false, None) => format!("Paused at {}", paused_stamp),
            (true, Some(a)) => a.to_string(),
            (true, None) => meaningful_album
                .map(|al| al.to_string())
                .unwrap_or_else(|| "Picking a track".to_string()),
        };
        activity.insert("state".to_string(), serde_json::json!(state_text));
        if let Some(ref url) = safe_artist_url {
            activity.insert("state_url".to_string(), serde_json::json!(url));
        }

        if let Some((start, end_opt)) = timestamps {
            let mut ts = serde_json::Map::new();
            ts.insert("start".to_string(), serde_json::json!(start));
            if let Some(end) = end_opt {
                ts.insert("end".to_string(), serde_json::json!(end));
            }
            activity.insert("timestamps".to_string(), serde_json::Value::Object(ts));
        }

        let small_text = match (payload.is_playing, safe_listener.as_deref()) {
            (true, Some(listener)) => {
                let combined = format!("Vesper · {}", listener.trim());
                clean_text(Some(&combined)).unwrap_or_else(|| "Vesper".to_string())
            }
            (false, Some(listener)) => {
                let combined = format!("Paused · {} · {}", paused_stamp, listener.trim());
                clean_text(Some(&combined)).unwrap_or_else(|| format!("Paused · {}", paused_stamp))
            }
            (true, None) => "Vesper".to_string(),
            (false, None) => format!("Paused · {}", paused_stamp),
        };

        let mut assets_map = serde_json::Map::new();
        if let Some(url) = artwork {
            assets_map.insert("large_image".to_string(), serde_json::json!(url));
            // Only emit large_text for a real, distinct album so Discord renders a clean
            // 2-line Spotify-style card on singles instead of printing "Vesper" a second time.
            if let Some(al) = meaningful_album {
                if !state_used_album {
                    assets_map.insert("large_text".to_string(), serde_json::json!(al));
                }
            }
            assets_map.insert("small_image".to_string(), serde_json::json!(VESPER_LOGO_URL));
            assets_map.insert("small_text".to_string(), serde_json::json!(small_text));
            assets_map.insert("small_url".to_string(), serde_json::json!(VESPER_WEB_URL));
        } else {
            assets_map.insert("large_image".to_string(), serde_json::json!(VESPER_LOGO_URL));
            if let Some(al) = meaningful_album {
                if !state_used_album {
                    assets_map.insert("large_text".to_string(), serde_json::json!(al));
                }
            }
        }
        if let Some(ref url) = safe_track_url {
            assets_map.insert(
                "large_url".to_string(),
                serde_json::json!(append_button_params(url, "autoplay=1")),
            );
        } else {
            assets_map.insert("large_url".to_string(), serde_json::json!(VESPER_WEB_URL));
        }
        activity.insert("assets".to_string(), serde_json::Value::Object(assets_map));
    } else {
        // Header already reads "Listening to Vesper", so avoid repeating "Vesper" in details/large_text.
        let idle_state = if let Some(ref listener) = safe_listener {
            clean_text(Some(listener.trim())).unwrap_or_else(|| "Picking the next track".to_string())
        } else {
            "Picking the next track".to_string()
        };
        activity.insert("status_display_type".to_string(), serde_json::json!(0));
        activity.insert("details".to_string(), serde_json::json!("Browsing library"));
        activity.insert("state".to_string(), serde_json::json!(idle_state));
        activity.insert(
            "assets".to_string(),
            serde_json::json!({
                "large_image": VESPER_LOGO_URL,
                "large_url": VESPER_WEB_URL
            }),
        );
    }

    if let (Some(pid), Some(cur), Some(max)) = (
        normalize_party_id(payload.party_id.as_deref()),
        payload.party_size,
        payload.party_max,
    ) {
        if cur >= 1 && max >= cur && max <= 100 {
            activity.insert(
                "party".to_string(),
                serde_json::json!({
                    "id": format!("vesper-party-{}", pid),
                    "size": [cur, max]
                }),
            );
        }
    }

    let buttons = build_buttons(payload, has_track, timestamps);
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

    // Bypass rate limiting whenever playback flips between playing and paused (or clears)
    // so Discord reflects pauses instantly with zero lagging timer mismatch.
    let play_state_flipped = last_sent
        .as_ref()
        .map(|prev| prev.is_playing != fingerprint.is_playing || prev.cleared != fingerprint.cleared)
        .unwrap_or(true);

    if !force && !was_disconnected && !play_state_flipped {
        if let Some(prev_instant) = *last_sent_at {
            if prev_instant.elapsed() < MIN_UPDATE_INTERVAL {
                thread::sleep(MIN_UPDATE_INTERVAL.saturating_sub(prev_instant.elapsed()));
            }
        }
    }

    if let Some(client) = client_slot.as_mut() {
        if fingerprint.cleared {
            // Match Spotify behavior: clear presence on pause so Discord never renders a ticking
            // elapsed timer derived from activity.created_at when timestamps are omitted.
            if client.clear_activity().is_ok() {
                *last_sent = Some(fingerprint);
                *last_sent_at = Some(std::time::Instant::now());
            } else {
                let _ = client.close();
                *client_slot = None;
                *last_sent = None;
            }
            return;
        }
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

        let mut should_publish = false;
        let mut force_publish = false;
        let mut shutdown = false;

        let apply_cmd = |cmd: RpcCommand,
                         enabled: &mut bool,
                         latest_payload: &mut PresencePayload,
                         last_sent: &mut Option<PresenceFingerprint>,
                         client: &mut Option<DiscordIpcClient>,
                         should_publish: &mut bool,
                         force_publish: &mut bool,
                         shutdown: &mut bool| match cmd {
            RpcCommand::SetEnabled(next_enabled) => {
                if next_enabled != *enabled {
                    *enabled = next_enabled;
                    if *enabled {
                        *should_publish = true;
                        *force_publish = true;
                    } else {
                        *last_sent = None;
                        *should_publish = false;
                        disconnect_client(client);
                    }
                }
            }
            RpcCommand::UpdatePresence(payload) => {
                *latest_payload = payload;
                if *enabled {
                    *should_publish = true;
                }
            }
            RpcCommand::Shutdown => {
                *shutdown = true;
            }
        };

        match event {
            Ok(cmd) => {
                apply_cmd(
                    cmd,
                    &mut enabled,
                    &mut latest_payload,
                    &mut last_sent,
                    &mut client,
                    &mut should_publish,
                    &mut force_publish,
                    &mut shutdown,
                );
                // Coalesce bursty queued commands so the newest play/pause/seek state always wins.
                while !shutdown {
                    match rx.try_recv() {
                        Ok(next_cmd) => apply_cmd(
                            next_cmd,
                            &mut enabled,
                            &mut latest_payload,
                            &mut last_sent,
                            &mut client,
                            &mut should_publish,
                            &mut force_publish,
                            &mut shutdown,
                        ),
                        Err(_) => break,
                    }
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                shutdown = true;
            }
            Err(RecvTimeoutError::Timeout) => {
                if enabled && client.is_none() {
                    should_publish = true;
                    force_publish = true;
                }
            }
        }

        if shutdown {
            disconnect_client(&mut client);
            break;
        }

        if should_publish && enabled {
            try_connect_and_publish(
                &mut client,
                &latest_payload,
                &mut last_sent,
                &mut last_sent_at,
                &mut nonce,
                force_publish,
            );
        }
    }
}

#[tauri::command]
pub fn set_discord_rpc_enabled(enabled: bool, state: State<'_, DiscordRpcState>) {
    state.set_enabled(enabled);
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn update_discord_rpc_presence(
    is_playing: bool,
    track_title: Option<String>,
    track_artist: Option<String>,
    track_album: Option<String>,
    artwork_url: Option<String>,
    track_url: Option<String>,
    artist_url: Option<String>,
    party_url: Option<String>,
    party_id: Option<String>,
    party_size: Option<u32>,
    party_max: Option<u32>,
    listener_name: Option<String>,
    display_mode: Option<String>,
    clear_on_pause: Option<bool>,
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
        artist_url,
        party_url,
        party_id,
        party_size,
        party_max,
        listener_name,
        display_mode,
        clear_on_pause: clear_on_pause.unwrap_or(true),
        position_sec,
        duration_sec,
    });
}
