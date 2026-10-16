mod overlay;
mod stats;

use tauri::Manager;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Label of the overlay window. Must match `tauri.conf.json`.
const OVERLAY_LABEL: &str = "overlay";

/// Quit, i.e. Ctrl+Shift+Q.
///
/// An accessory app has no Dock icon and no menu bar, so Cmd+Q is unavailable, and the
/// window is undecorated so there is nothing to close either. Without a shortcut the
/// overlay could only be killed from Activity Monitor.
const QUIT: (Modifiers, Code) = (Modifiers::CONTROL.union(Modifiers::SHIFT), Code::KeyQ);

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
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(stats::start())
        .invoke_handler(tauri::generate_handler![stats::system_stats])
        .setup(|app| {
            // macOS: run as an accessory (no Dock icon, no menu bar). A regular app's window
            // is generally not composited over another app's fullscreen Space, no matter
            // what collection behaviour it sets.
            #[cfg(target_os = "macos")]
            app.handle()
                .set_activation_policy(tauri::ActivationPolicy::Accessory)?;

            let window = app
                .get_webview_window(OVERLAY_LABEL)
                .expect("the `overlay` window is declared in tauri.conf.json");

            overlay::apply(&window);

            // Games re-assert their own z-order constantly, so topmost has to be refreshed.
            // `overlay::apply` must run on the main thread. Using it instead of
            // `set_always_on_top` matters on macOS, where that call resets the window level.
            let topmost = window.clone();
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    let target = topmost.clone();
                    let _ = topmost.run_on_main_thread(move || overlay::refresh(&target));
                }
            });

            app.global_shortcut()
                .on_shortcut(shortcut(QUIT), move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        app.exit(0);
                    }
                })?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
