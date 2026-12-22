extern crate serde_json;

#[cfg(desktop)]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
#[cfg(desktop)]
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry,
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
struct CloseToTrayState(AtomicBool);

#[cfg(desktop)]
struct TrayControlsState {
    play_pause_item: Mutex<Option<MenuItem<Wry>>>,
    tray_icon: Mutex<Option<TrayIcon<Wry>>>,
}

#[cfg(desktop)]
mod desktop_auth;
#[cfg(desktop)]
mod desktop_youtube;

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
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_always_on_top(true);
        let _ = existing.set_focus();
        return Ok(());
    }

    let safe_w = width
        .filter(|v| v.is_finite())
        .unwrap_or(344.0)
        .clamp(264.0, 620.0);
    let safe_h = height
        .filter(|v| v.is_finite())
        .unwrap_or(540.0)
        .clamp(300.0, 820.0);

    let builder = WebviewWindowBuilder::new(
        &app,
        MINI_PLAYER_LABEL,
        WebviewUrl::App("index.html?window=miniplayer".into()),
    )
    .title("Vesper Mini Player")
    .inner_size(safe_w, safe_h)
    .min_inner_size(264.0, 300.0)
    .max_inner_size(620.0, 820.0)
    .resizable(true)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .shadow(false)
    .focused(true);

    #[cfg(target_os = "windows")]
    let builder = builder.additional_browser_args(
        "--autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    );

    let builder = match (x, y) {
        (Some(px), Some(py)) if px.is_finite() && py.is_finite() => builder.position(px, py),
        _ => builder,
    };

    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
fn close_mini_player_window(app: AppHandle) {
    if let Some(window) = app.get_webview_window(MINI_PLAYER_LABEL) {
        let _ = window.close();
    }
}

#[cfg(desktop)]
#[tauri::command]
fn focus_main_window(app: AppHandle) {
    show_main_window(&app);
}

#[cfg(desktop)]
#[tauri::command]
fn set_mini_player_always_on_top(app: AppHandle, enabled: bool) {
    if let Some(window) = app.get_webview_window(MINI_PLAYER_LABEL) {
        let _ = window.set_always_on_top(enabled);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_DEFAULT_BACKGROUND_COLOR").is_none() {
        // Default WebView2 canvas to alpha 0 so transparent frameless windows
        // (Crystal Clear mini player) never flash or fall back to solid black/white.
        std::env::set_var("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "0");
    }

    let builder = tauri::Builder::default().plugin(tauri_plugin_process::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(CloseToTrayState(AtomicBool::new(true)))
        .manage(TrayControlsState {
            play_pause_item: Mutex::new(None),
            tray_icon: Mutex::new(None),
        })
        .manage(desktop_auth::DesktopAuthState::default())
        .invoke_handler(tauri::generate_handler![
            set_close_to_tray,
            update_tray_playback_state,
            open_mini_player_window,
            close_mini_player_window,
            focus_main_window,
            set_mini_player_always_on_top,
            desktop_auth::start_desktop_google_auth,
            desktop_auth::reopen_desktop_google_auth,
            desktop_auth::cancel_desktop_google_auth,
            desktop_youtube::desktop_youtube_innertube_request
        ])
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Show Vesper", true, None::<&str>)?;
            let sep_top = PredefinedMenuItem::separator(app)?;
            let play_pause_item =
                MenuItem::with_id(app, "toggle_play", "Play", true, None::<&str>)?;
            let next_item = MenuItem::with_id(app, "next", "Next", true, None::<&str>)?;
            let sep_bottom = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[
                    &show_item,
                    &sep_top,
                    &play_pause_item,
                    &next_item,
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
                    "quit" => {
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
            if let Ok(mut guard) = controls.tray_icon.lock() {
                *guard = Some(tray);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            if label == "main" {
                match event {
                    WindowEvent::CloseRequested { api, .. } => {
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
                        if let Some(mini) = window.app_handle().get_webview_window(MINI_PLAYER_LABEL)
                        {
                            let _ = mini.close();
                        }
                    }
                    _ => {}
                }
            } else if label == MINI_PLAYER_LABEL {
                if let WindowEvent::Destroyed = event {
                    let _ = window
                        .app_handle()
                        .emit_to("main", MINI_PLAYER_CLOSED_EVENT, ());
                }
            }
        });

    builder
        .run(tauri::generate_context!())
        .expect("error while running Vesper");
}
