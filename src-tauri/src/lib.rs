extern crate serde_json;

#[cfg(desktop)]
use std::path::PathBuf;
#[cfg(desktop)]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
#[cfg(desktop)]
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(desktop)]
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Position, Size,
    State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
};

#[cfg(desktop)]
const TRAY_ID: &str = "vesper-tray";
#[cfg(desktop)]
const TRAY_ACTION_EVENT: &str = "vesper://tray-action";
#[cfg(desktop)]
const MINI_PLAYER_LABEL: &str = "miniplayer";
#[cfg(desktop)]
const MINI_PLAYER_CLOSED_EVENT: &str = "vesper://miniplayer-closed";
#[cfg(desktop)]
const MINI_PLAYER_CLICK_THROUGH_EVENT: &str = "vesper://miniplayer-click-through";
#[cfg(desktop)]
const WINDOW_STATE_FILE: &str = "window-state.json";

#[cfg(desktop)]
#[derive(Clone)]
struct SavedWindowBounds {
    width: u32,
    height: u32,
    x: Option<i32>,
    y: Option<i32>,
    maximized: bool,
    fullscreen: bool,
    last_write_ms: u128,
}

#[cfg(desktop)]
impl Default for SavedWindowBounds {
    fn default() -> Self {
        Self {
            width: 1280,
            height: 800,
            x: None,
            y: None,
            maximized: false,
            fullscreen: false,
            last_write_ms: 0,
        }
    }
}

#[cfg(desktop)]
struct MainWindowBoundsState {
    ready: AtomicBool,
    bounds: Mutex<SavedWindowBounds>,
}

#[cfg(desktop)]
struct CloseToTrayState(AtomicBool);

#[cfg(desktop)]
struct MiniPlayerOverlayState {
    click_through: AtomicBool,
}

#[cfg(desktop)]
struct TrayControlsState {
    play_pause_item: Mutex<Option<MenuItem<Wry>>>,
    mini_click_through_item: Mutex<Option<MenuItem<Wry>>>,
    tray_icon: Mutex<Option<TrayIcon<Wry>>>,
}

#[cfg(desktop)]
fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

#[cfg(desktop)]
fn window_state_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(WINDOW_STATE_FILE))
}

#[cfg(desktop)]
fn load_window_bounds(app: &AppHandle) -> Option<SavedWindowBounds> {
    let path = window_state_path(app)?;
    let raw = std::fs::read_to_string(path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let width = val
        .get("width")
        .and_then(|v| v.as_u64())
        .map(|w| w.clamp(720, 7680) as u32)
        .unwrap_or(1280);
    let height = val
        .get("height")
        .and_then(|v| v.as_u64())
        .map(|h| h.clamp(480, 4320) as u32)
        .unwrap_or(800);
    let x = val
        .get("x")
        .and_then(|v| v.as_i64())
        .filter(|v| v.abs() <= 10_000)
        .map(|v| v as i32);
    let y = val
        .get("y")
        .and_then(|v| v.as_i64())
        .filter(|v| v.abs() <= 10_000)
        .map(|v| v as i32);
    let maximized = val
        .get("maximized")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let fullscreen = val
        .get("fullscreen")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    Some(SavedWindowBounds {
        width,
        height,
        x,
        y,
        maximized,
        fullscreen,
        last_write_ms: 0,
    })
}

#[cfg(desktop)]
fn write_window_bounds_to_disk(app: &AppHandle, bounds: &SavedWindowBounds) {
    let Some(path) = window_state_path(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let payload = serde_json::json!({
        "width": bounds.width,
        "height": bounds.height,
        "x": bounds.x,
        "y": bounds.y,
        "maximized": bounds.maximized,
        "fullscreen": bounds.fullscreen,
    });
    if let Ok(json_text) = serde_json::to_string_pretty(&payload) {
        let _ = std::fs::write(path, json_text);
    }
}

#[cfg(desktop)]
fn apply_saved_window_bounds(window: &WebviewWindow, bounds: &SavedWindowBounds) {
    let _ = window.set_size(Size::Physical(PhysicalSize {
        width: bounds.width.clamp(720, 7680),
        height: bounds.height.clamp(480, 4320),
    }));
    if let (Some(x), Some(y)) = (bounds.x, bounds.y) {
        let _ = window.set_position(Position::Physical(PhysicalPosition { x, y }));
    }
    if bounds.fullscreen {
        let _ = window.set_fullscreen(true);
    } else if bounds.maximized {
        let _ = window.maximize();
    }
}

#[cfg(desktop)]
fn snapshot_main_window_bounds(window: &tauri::Window, force_write: bool) {
    let app = window.app_handle();
    let state = app.state::<MainWindowBoundsState>();
    if !state.ready.load(Ordering::Relaxed) {
        return;
    }
    if window.is_minimized().unwrap_or(false) {
        return;
    }

    let is_fullscreen = window.is_fullscreen().unwrap_or(false);
    let is_maximized = !is_fullscreen && window.is_maximized().unwrap_or(false);

    let to_write = {
        let Ok(mut guard) = state.bounds.lock() else {
            return;
        };
        guard.fullscreen = is_fullscreen;
        guard.maximized = is_maximized;

        // Only overwrite the remembered normal/half-screen geometry when NOT maximized/fullscreen.
        if !is_fullscreen && !is_maximized {
            if let Ok(size) = window.inner_size() {
                if size.width >= 720 && size.height >= 480 {
                    guard.width = size.width.clamp(720, 7680);
                    guard.height = size.height.clamp(480, 4320);
                }
            }
            if let Ok(pos) = window.outer_position() {
                if pos.x.abs() <= 10_000 && pos.y.abs() <= 10_000 {
                    guard.x = Some(pos.x);
                    guard.y = Some(pos.y);
                }
            }
        }

        let ts = now_ms();
        if !force_write && ts.saturating_sub(guard.last_write_ms) < 250 {
            None
        } else {
            guard.last_write_ms = ts;
            Some(guard.clone())
        }
    };

    if let Some(snapshot) = to_write {
        write_window_bounds_to_disk(app, &snapshot);
    }
}

#[cfg(desktop)]
mod desktop_auth;
#[cfg(desktop)]
mod desktop_canvas;
#[cfg(desktop)]
mod desktop_deezer;
#[cfg(desktop)]
mod desktop_spotify;
#[cfg(desktop)]
mod desktop_youtube;
#[cfg(desktop)]
mod discord_rpc;
#[cfg(desktop)]
mod miniplayer_win;

#[cfg(desktop)]
pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(desktop)]
fn clean_tray_text(raw: Option<&str>) -> Option<String> {
    raw.map(|s| {
        s.chars()
            .filter(|c| !c.is_control())
            .collect::<String>()
            .trim()
            .to_string()
    })
    .filter(|s| !s.is_empty())
}

#[cfg(desktop)]
fn build_tray_tooltip(is_playing: bool, track_title: Option<&str>, track_artist: Option<&str>) -> String {
    let title = clean_tray_text(track_title);
    let artist = clean_tray_text(track_artist);
    let full = match (is_playing, title.as_deref(), artist.as_deref()) {
        (true, Some(t), Some(a)) => format!("Vesper — {} · {}", t, a),
        (true, Some(t), None) => format!("Vesper — {}", t),
        _ => "Vesper".to_string(),
    };
    // Windows notification area tooltips safely cap at 127 characters
    if full.chars().count() > 120 {
        let truncated: String = full.chars().take(119).collect();
        format!("{}…", truncated.trim_end())
    } else {
        full
    }
}

#[cfg(desktop)]
#[tauri::command]
fn set_close_to_tray(enabled: bool, state: State<'_, CloseToTrayState>) {
    state.0.store(enabled, Ordering::Relaxed);
}

#[cfg(desktop)]
#[tauri::command]
fn update_tray_playback_state(
    is_playing: bool,
    track_title: Option<String>,
    track_artist: Option<String>,
    state: State<'_, TrayControlsState>,
) {
    let label = if is_playing { "Pause" } else { "Play" };
    if let Ok(guard) = state.play_pause_item.lock() {
        if let Some(item) = guard.as_ref() {
            let _ = item.set_text(label);
        }
    }
    let tooltip = build_tray_tooltip(
        is_playing,
        track_title.as_deref(),
        track_artist.as_deref(),
    );
    if let Ok(guard) = state.tray_icon.lock() {
        if let Some(tray) = guard.as_ref() {
            let _ = tray.set_tooltip(Some(tooltip.as_str()));
        }
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn open_mini_player_window(
    app: AppHandle,
    width: Option<f64>,
    height: Option<f64>,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(MINI_PLAYER_LABEL) {
        apply_mini_player_click_through(&app, false);
        miniplayer_win::capture_return_target(&app);
        let _ = existing.set_focusable(false);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_always_on_top(true);
        miniplayer_win::install_overlay_behavior(&existing);
        return Ok(());
    }
    miniplayer_win::capture_return_target(&app);
    apply_mini_player_click_through(&app, false);

    let safe_w = width
        .filter(|v| v.is_finite())
        .unwrap_or(344.0)
        .clamp(264.0, 620.0);
    let safe_h = height
        .filter(|v| v.is_finite())
        .unwrap_or(540.0)
        .clamp(148.0, 820.0);

    let builder = WebviewWindowBuilder::new(
        &app,
        MINI_PLAYER_LABEL,
        WebviewUrl::App("index.html?window=miniplayer".into()),
    )
    .title("Vesper Mini Player")
    .inner_size(safe_w, safe_h)
    .min_inner_size(264.0, 148.0)
    .max_inner_size(620.0, 820.0)
    .resizable(true)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .shadow(false)
    .focusable(false)
    .focused(false);

    #[cfg(target_os = "windows")]
    let builder = builder.additional_browser_args(
        "--autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    );

    let builder = match (x, y) {
        (Some(px), Some(py)) if px.is_finite() && py.is_finite() => builder.position(px, py),
        _ => builder,
    };

    let created = builder.build().map_err(|e| e.to_string())?;
    miniplayer_win::install_overlay_behavior(&created);
    Ok(())
}

#[cfg(desktop)]
fn sync_mini_player_click_through_tray_label(app: &AppHandle, locked: bool) {
    let label = if locked {
        "Unlock Lyrics (Click-Through)"
    } else {
        "Lock Lyrics (Click-Through)"
    };
    let controls = app.state::<TrayControlsState>();
    if let Ok(guard) = controls.mini_click_through_item.lock() {
        if let Some(item) = guard.as_ref() {
            let _ = item.set_text(label);
        }
    };
}

#[cfg(desktop)]
fn apply_mini_player_click_through(app: &AppHandle, enabled: bool) {
    let overlay_state = app.state::<MiniPlayerOverlayState>();
    let prev = overlay_state.click_through.swap(enabled, Ordering::Relaxed);
    sync_mini_player_click_through_tray_label(app, enabled);

    if let Some(window) = app.get_webview_window(MINI_PLAYER_LABEL) {
        // Only toggle WS_EX_TRANSPARENT when the boolean actually changes to avoid DWM flicker
        if prev != enabled {
            let _ = window.set_ignore_cursor_events(enabled);
        }
        if enabled {
            let _ = window.set_always_on_top(true);
        }
    }

    let _ = app.emit_to("main", MINI_PLAYER_CLICK_THROUGH_EVENT, enabled);
    let _ = app.emit_to(MINI_PLAYER_LABEL, MINI_PLAYER_CLICK_THROUGH_EVENT, enabled);
}

#[cfg(desktop)]
#[tauri::command]
fn close_mini_player_window(app: AppHandle) {
    apply_mini_player_click_through(&app, false);
    if let Some(window) = app.get_webview_window(MINI_PLAYER_LABEL) {
        let _ = window.close();
    }
}

#[cfg(desktop)]
#[tauri::command]
fn focus_main_window(app: AppHandle) {
    miniplayer_win::mark_allow_main_focus();
    show_main_window(&app);
}

#[cfg(desktop)]
#[tauri::command]
fn capture_mini_player_return_target(app: AppHandle) {
    miniplayer_win::capture_return_target(&app);
}

#[cfg(desktop)]
#[tauri::command]
fn restore_mini_player_return_target(app: AppHandle) {
    miniplayer_win::restore_return_target(&app);
}

#[cfg(desktop)]
#[tauri::command]
fn resize_mini_player_window(app: AppHandle, width: f64, height: f64) {
    if !width.is_finite() || !height.is_finite() {
        return;
    }
    if let Some(window) = app.get_webview_window(MINI_PLAYER_LABEL) {
        let clamped_w = width.clamp(264.0, 620.0);
        let clamped_h = height.clamp(148.0, 820.0);
        let _ = window.set_size(Size::Logical(LogicalSize::new(clamped_w, clamped_h)));
    }
}

#[cfg(desktop)]
#[tauri::command]
fn set_mini_player_always_on_top(app: AppHandle, enabled: bool) {
    if let Some(window) = app.get_webview_window(MINI_PLAYER_LABEL) {
        let _ = window.set_always_on_top(enabled);
    }
}

#[cfg(desktop)]
#[tauri::command]
fn set_mini_player_click_through(app: AppHandle, enabled: bool) {
    apply_mini_player_click_through(&app, enabled);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_DEFAULT_BACKGROUND_COLOR").is_none() {
        // Default WebView2 canvas to alpha 0 so transparent frameless windows
        // (Crystal Clear mini player) never flash or fall back to solid black/white.
        std::env::set_var("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "0");
    }

    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder
        // Register single-instance first so launching Vesper again focuses the existing window
        // (including when hidden in the system tray) instead of opening a duplicate process.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(MainWindowBoundsState {
            ready: AtomicBool::new(false),
            bounds: Mutex::new(SavedWindowBounds::default()),
        })
        .manage(CloseToTrayState(AtomicBool::new(true)))
        .manage(MiniPlayerOverlayState {
            click_through: AtomicBool::new(false),
        })
        .manage(TrayControlsState {
            play_pause_item: Mutex::new(None),
            mini_click_through_item: Mutex::new(None),
            tray_icon: Mutex::new(None),
        })
        .manage(desktop_auth::DesktopAuthState::default())
        .manage(discord_rpc::DiscordRpcState::default())
        .invoke_handler(tauri::generate_handler![
            set_close_to_tray,
            update_tray_playback_state,
            open_mini_player_window,
            close_mini_player_window,
            focus_main_window,
            capture_mini_player_return_target,
            restore_mini_player_return_target,
            resize_mini_player_window,
            set_mini_player_always_on_top,
            set_mini_player_click_through,
            desktop_auth::start_desktop_google_auth,
            desktop_auth::reopen_desktop_google_auth,
            desktop_auth::cancel_desktop_google_auth,
            desktop_canvas::desktop_canvas_public_fetch,
            desktop_deezer::desktop_deezer_public_get,
            desktop_spotify::desktop_spotify_public_fetch,
            desktop_youtube::desktop_youtube_innertube_request,
            discord_rpc::set_discord_rpc_enabled,
            discord_rpc::update_discord_rpc_presence
        ])
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Show Vesper", true, None::<&str>)?;
            let sep_top = PredefinedMenuItem::separator(app)?;
            let play_pause_item =
                MenuItem::with_id(app, "toggle_play", "Play", true, None::<&str>)?;
            let next_item = MenuItem::with_id(app, "next", "Next", true, None::<&str>)?;
            let sep_overlay = PredefinedMenuItem::separator(app)?;
            let mini_click_through_item = MenuItem::with_id(
                app,
                "toggle_mini_click_through",
                "Lock Lyrics (Click-Through)",
                true,
                None::<&str>,
            )?;
            let sep_bottom = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[
                    &show_item,
                    &sep_top,
                    &play_pause_item,
                    &next_item,
                    &sep_overlay,
                    &mini_click_through_item,
                    &sep_bottom,
                    &quit_item,
                ],
            )?;

            let tray_icon_image = Image::from_bytes(include_bytes!("../icons/tray-icon.png"))?;

            let tray = TrayIconBuilder::with_id(TRAY_ID)
                .icon(tray_icon_image)
                .tooltip("Vesper")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "toggle_play" => {
                        let _ = app.emit(TRAY_ACTION_EVENT, "toggle_play");
                    }
                    "next" => {
                        let _ = app.emit(TRAY_ACTION_EVENT, "next");
                    }
                    "toggle_mini_click_through" => {
                        let currently_locked = app
                            .state::<MiniPlayerOverlayState>()
                            .click_through
                            .load(Ordering::Relaxed);
                        if app.get_webview_window(MINI_PLAYER_LABEL).is_some() {
                            apply_mini_player_click_through(app, !currently_locked);
                        } else {
                            apply_mini_player_click_through(app, false);
                            let _ = app.emit(TRAY_ACTION_EVENT, "toggle_mini_click_through");
                        }
                    }
                    "quit" => {
                        app.state::<discord_rpc::DiscordRpcState>().shutdown();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                    | TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        ..
                    } => {
                        show_main_window(tray.app_handle());
                    }
                    _ => {}
                })
                .build(app)?;

            let controls = app.state::<TrayControlsState>();
            if let Ok(mut guard) = controls.play_pause_item.lock() {
                *guard = Some(play_pause_item);
            }
            if let Ok(mut guard) = controls.mini_click_through_item.lock() {
                *guard = Some(mini_click_through_item);
            }
            if let Ok(mut guard) = controls.tray_icon.lock() {
                *guard = Some(tray);
            }

            if let Some(main_window) = app.get_webview_window("main") {
                if let Some(saved) = load_window_bounds(app.handle()) {
                    if let Ok(mut guard) = app.state::<MainWindowBoundsState>().bounds.lock() {
                        *guard = saved.clone();
                    }
                    apply_saved_window_bounds(&main_window, &saved);
                }
            }
            app.state::<MainWindowBoundsState>()
                .ready
                .store(true, Ordering::Relaxed);

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            if label == "main" {
                match event {
                    WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                        snapshot_main_window_bounds(window, false);
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        snapshot_main_window_bounds(window, true);
                        let close_to_tray = window
                            .app_handle()
                            .state::<CloseToTrayState>()
                            .0
                            .load(Ordering::Relaxed);
                        if close_to_tray {
                            let _ = window.hide();
                            api.prevent_close();
                        }
                    }
                    WindowEvent::Destroyed => {
                        snapshot_main_window_bounds(window, true);
                        window
                            .app_handle()
                            .state::<discord_rpc::DiscordRpcState>()
                            .shutdown();
                        if let Some(mini) = window.app_handle().get_webview_window(MINI_PLAYER_LABEL)
                        {
                            let _ = mini.close();
                        }
                    }
                    _ => {}
                }
            } else if label == MINI_PLAYER_LABEL {
                match event {
                    WindowEvent::Focused(true) => {
                        let app = window.app_handle();
                        miniplayer_win::handle_mini_window_focused(app);
                    }
                    WindowEvent::Destroyed => {
                        let app = window.app_handle();
                        miniplayer_win::clear_overlay_state();
                        app.state::<MiniPlayerOverlayState>()
                            .click_through
                            .store(false, Ordering::Relaxed);
                        sync_mini_player_click_through_tray_label(app, false);
                        let _ = app.emit_to("main", MINI_PLAYER_CLICK_THROUGH_EVENT, false);
                        let _ = app.emit_to("main", MINI_PLAYER_CLOSED_EVENT, ());
                    }
                    _ => {}
                }
            }
        });

    builder
        .run(tauri::generate_context!())
        .expect("error while running Vesper");
}
