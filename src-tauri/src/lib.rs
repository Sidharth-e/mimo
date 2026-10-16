mod assistant;
mod control;
mod credentials;
mod overlay;
mod stats;

use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Label of the overlay window. Must match `tauri.conf.json`.
const OVERLAY_LABEL: &str = "overlay";

/// Label of the fullscreen, click-through assistant window. Must match `tauri.conf.json`.
const ASSISTANT_LABEL: &str = "assistant";

/// Quit, i.e. Ctrl+Shift+Q.
///
/// An accessory app has no Dock icon and no menu bar, so Cmd+Q is unavailable, and the
/// window is undecorated so there is nothing to close either. Without a shortcut the
/// overlay could only be killed from Activity Monitor.
const QUIT: (Modifiers, Code) = (Modifiers::CONTROL.union(Modifiers::SHIFT), Code::KeyQ);

const TOGGLE_ASSISTANT: (Modifiers, Code) = (Modifiers::ALT, Code::Space);
const TOGGLE_ASSISTANT_EVENT: &str = "assistant://toggle";

fn fit_to_primary_monitor(window: &tauri::WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let _ = window.set_position(*monitor.position());
        let _ = window.set_size(*monitor.size());
    }
}

fn shortcut(binding: (Modifiers, Code)) -> Shortcut {
    Shortcut::new(Some(binding.0), binding.1)
}


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_nspanel::init());

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(stats::start())
        .invoke_handler(tauri::generate_handler![stats::system_stats,
            assistant::capture_screen,
            assistant::perform_action,
            assistant::set_interactive,
            credentials::ollama_api_key,
            credentials::save_ollama_api_key,
            credentials::clear_ollama_api_key
        ])
        .setup(|app| {
            // macOS: run as an accessory (no Dock icon, no menu bar). A regular app's window
            // is generally not composited over another app's fullscreen Space, no matter
            // what collection behaviour it sets.
            #[cfg(target_os = "macos")]
            app.handle()
                .set_activation_policy(tauri::ActivationPolicy::Accessory)?;

            let hud = app
                .get_webview_window(OVERLAY_LABEL)
                .expect("the `overlay` window is declared in tauri.conf.json");
            let assistant = app
                .get_webview_window(ASSISTANT_LABEL)
                .expect("the `assistant` window is declared in tauri.conf.json");

            fit_to_primary_monitor(&assistant);
            assistant.set_ignore_cursor_events(true)?;
            overlay::apply(&hud);
            overlay::apply(&assistant);

            // Games re-assert their own z-order constantly, so topmost has to be refreshed.
            // `overlay::apply` must run on the main thread. Using it instead of
            // `set_always_on_top` matters on macOS, where that call resets the window level.
            let windows = vec![hud, assistant];
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    for window in &windows {
                        let target = window.clone();
                        let _ = window.run_on_main_thread(move || overlay::refresh(&target));
                    }
                }
            });

            app.global_shortcut()
                .on_shortcut(shortcut(QUIT), move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        app.exit(0);
                    }
                })?;

            app.global_shortcut()
                .on_shortcut(shortcut(TOGGLE_ASSISTANT), move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = app.emit(TOGGLE_ASSISTANT_EVENT, ());
                    }
                })?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
