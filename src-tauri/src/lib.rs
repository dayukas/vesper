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
    AppHandle, Emitter, Manager, State, WindowEvent, Wry,
};

#[cfg(desktop)]
const TRAY_ID: &str = "vesper-tray";
#[cfg(desktop)]
const TRAY_ACTION_EVENT: &str = "vesper://tray-action";

#[cfg(desktop)]
struct CloseToTrayState(AtomicBool);

#[cfg(desktop)]
struct TrayControlsState {
    play_pause_item: Mutex<Option<MenuItem<Wry>>>,
    tray_icon: Mutex<Option<TrayIcon<Wry>>>,
}

#[cfg(desktop)]
fn show_main_window(app: &AppHandle) {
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_process::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(CloseToTrayState(AtomicBool::new(true)))
        .manage(TrayControlsState {
            play_pause_item: Mutex::new(None),
            tray_icon: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            set_close_to_tray,
            update_tray_playback_state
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
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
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
            }
        });

    builder
        .run(tauri::generate_context!())
        .expect("error while running Vesper");
}
