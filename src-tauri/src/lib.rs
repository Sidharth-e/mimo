mod assistant;
mod ax;
mod browser;
mod control;
mod credentials;
mod idle;
mod overlay;
mod stats;

use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Label of the fullscreen, click-through assistant window. Must match `tauri.conf.json`.
pub(crate) const ASSISTANT_LABEL: &str = "assistant";

/// Quit, i.e. Ctrl+Shift+Q.
///
/// An accessory app has no Dock icon and no menu bar, so Cmd+Q is unavailable, and the
/// window is undecorated so there is nothing to close either. Without a shortcut the
/// overlay could only be killed from Activity Monitor.
const QUIT: (Modifiers, Code) = (Modifiers::CONTROL.union(Modifiers::SHIFT), Code::KeyQ);
const CTRL_ALT: Modifiers = Modifiers::CONTROL.union(Modifiers::ALT);

const TOGGLE_ASSISTANT: (Modifiers, Code) = (Modifiers::ALT, Code::Space);
const TOGGLE_ASSISTANT_ALT: (Modifiers, Code) = (CTRL_ALT, Code::Space);
const POINT_HERE: (Modifiers, Code) = (CTRL_ALT, Code::KeyP);
const FOLLOW_MOUSE: (Modifiers, Code) = (CTRL_ALT, Code::KeyF);
const GO_HOME: (Modifiers, Code) = (CTRL_ALT, Code::KeyD);
const TALK_TEST: (Modifiers, Code) = (CTRL_ALT, Code::KeyT);
const TOGGLE_CURSOR: (Modifiers, Code) = (CTRL_ALT, Code::KeyH);
const STOP_ACTIONS: (Modifiers, Code) = (CTRL_ALT, Code::KeyS);

const TOGGLE_ASSISTANT_EVENT: &str = "assistant://toggle";
const POINT_HERE_EVENT: &str = "assistant://point-here";
const FOLLOW_MOUSE_EVENT: &str = "assistant://follow-mouse";
const GO_HOME_EVENT: &str = "assistant://go-home";
const TALK_TEST_EVENT: &str = "assistant://talk-test";
const TOGGLE_CURSOR_EVENT: &str = "assistant://toggle-cursor";
const STOP_ACTIONS_EVENT: &str = "assistant://stop";

fn fit_to_primary_monitor(window: &tauri::WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let _ = window.set_position(*monitor.position());
        let _ = window.set_size(*monitor.size());
    }
}

fn shortcut(binding: (Modifiers, Code)) -> Shortcut {
    Shortcut::new(Some(binding.0), binding.1)
}

fn emit_to_assistant(app: &tauri::AppHandle, event_name: &'static str) {
    if let Some(window) = app.get_webview_window(ASSISTANT_LABEL) {
        let _ = window.emit(event_name, ());
    } else {
        let _ = app.emit(event_name, ());
    }
}

fn bind_emit(
    app: &tauri::App,
    binding: (Modifiers, Code),
    event_name: &'static str,
) -> Result<(), tauri_plugin_global_shortcut::Error> {
    app.global_shortcut()
        .on_shortcut(shortcut(binding), move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                emit_to_assistant(app, event_name);
            }
        })
}

fn try_bind_emit(app: &tauri::App, binding: (Modifiers, Code), event_name: &'static str, label: &str) {
    if let Err(error) = bind_emit(app, binding, event_name) {
        eprintln!("mimo: failed to register shortcut {label}: {error}");
    }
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
        .invoke_handler(tauri::generate_handler![
            stats::system_stats,
            assistant::capture_screen,
            assistant::capture_region,
            assistant::cursor_position,
            assistant::perform_action,
            assistant::resume_actions,
            assistant::stop_actions,
            assistant::wait_screen_stable,
            assistant::settle_and_capture,
            assistant::screen_baseline,
            assistant::screen_change,
            assistant::ui_snapshot,
            assistant::window_control,
            assistant::read_clipboard,
            assistant::read_window_text,
            assistant::save_text_file,
            assistant::browser_tabs,
            assistant::set_interactive,
            assistant::set_hit_testing,
            credentials::ollama_api_key,
            credentials::save_ollama_api_key,
            credentials::clear_ollama_api_key,
            idle::input_idle_seconds
        ])
        .setup(|app| {
            // macOS: run as an accessory (no Dock icon, no menu bar). A regular app's window
            // is generally not composited over another app's fullscreen Space, no matter
            // what collection behaviour it sets.
            #[cfg(target_os = "macos")]
            app.handle()
                .set_activation_policy(tauri::ActivationPolicy::Accessory)?;

            let assistant = app
                .get_webview_window(ASSISTANT_LABEL)
                .expect("the `assistant` window is declared in tauri.conf.json");

            overlay::apply(&assistant);
            fit_to_primary_monitor(&assistant);
            assistant.set_ignore_cursor_events(true)?;
            // Keep the pet, AI cursor and panels out of screen captures (NSWindowSharingNone on
            // macOS, WDA_EXCLUDEFROMCAPTURE on Windows), as roso does for its HUD. Without it the
            // stability poll would see the pet's own animation as the screen never settling.
            let _ = assistant.set_content_protected(true);

            // Games re-assert their own z-order constantly, so topmost has to be refreshed.
            // `overlay::apply` must run on the main thread. Using it instead of
            // `set_always_on_top` matters on macOS, where that call resets the window level.
            let windows = vec![assistant];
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

            try_bind_emit(app, TOGGLE_ASSISTANT, TOGGLE_ASSISTANT_EVENT, "Option+Space");
            try_bind_emit(
                app,
                TOGGLE_ASSISTANT_ALT,
                TOGGLE_ASSISTANT_EVENT,
                "Ctrl+Option+Space",
            );
            try_bind_emit(app, FOLLOW_MOUSE, FOLLOW_MOUSE_EVENT, "Ctrl+Option+F");
            try_bind_emit(app, GO_HOME, GO_HOME_EVENT, "Ctrl+Option+D");
            try_bind_emit(app, TALK_TEST, TALK_TEST_EVENT, "Ctrl+Option+T");
            try_bind_emit(app, TOGGLE_CURSOR, TOGGLE_CURSOR_EVENT, "Ctrl+Option+H");

            app.global_shortcut()
                .on_shortcut(shortcut(POINT_HERE), move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = app.emit(POINT_HERE_EVENT, assistant::current_cursor_point());
                    }
                })?;

            app.global_shortcut()
                .on_shortcut(shortcut(STOP_ACTIONS), move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        control::trigger_stop();
                        let _ = app.emit(STOP_ACTIONS_EVENT, ());
                    }
                })?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
