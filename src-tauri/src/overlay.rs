//! Platform hooks for keeping the overlay above everything else, fullscreen included.
//!
//! Everything that is the same on both platforms (transparent, undecorated, always-on-top,
//! no taskbar entry, no focus) is declared in `tauri.conf.json`. This module only holds the
//! part each OS has to do its own way.

use tauri::WebviewWindow;

#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
    panel!(OverlayPanel {
        config: {
            can_become_key_window: false,
            is_floating_panel: true
        }
    })
}

/// Marks the window as a non-activating, non-enumerated topmost window.
#[cfg(windows)]
pub fn apply(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, GWL_EXSTYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SetWindowLongPtrW, SetWindowPos, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };

    unsafe {
        // WS_EX_TOOLWINDOW keeps the overlay out of Alt-Tab, WS_EX_NOACTIVATE stops it
        // taking focus from the game when the user clicks through it.
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(
            hwnd,
            GWL_EXSTYLE,
            ex_style | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize,
        );

        // Re-assert topmost: `alwaysOnTop` in the config only applies at creation, and
        // exclusive-fullscreen games will have clobbered the z-order since then.
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

/// Converts the window into a non-activating `NSPanel` that joins every Space and floats
/// above fullscreen Spaces. A plain `NSWindow` is never composited over another app's
/// fullscreen Space, regardless of level or collection behaviour.
#[cfg(target_os = "macos")]
pub fn apply(window: &WebviewWindow) {
    use tauri_nspanel::{CollectionBehavior, PanelLevel, StyleMask, WebviewWindowExt};

    let Ok(panel) = window.to_panel::<OverlayPanel>() else {
        return;
    };

    panel.set_level(PanelLevel::Status.value());
    let _ = panel.add_style_mask(StyleMask::empty().nonactivating_panel().into());
    panel.set_collection_behavior(
        CollectionBehavior::new()
            .can_join_all_spaces()
            .full_screen_auxiliary()
            .stationary()
            .ignores_cycle()
            .into(),
    );
}

/// Re-asserts the window level, which other apps can displace.
#[cfg(target_os = "macos")]
pub fn refresh(window: &WebviewWindow) {
    use tauri::Manager;
    use tauri_nspanel::{ManagerExt, PanelLevel};

    if let Ok(panel) = window.app_handle().get_webview_panel(window.label()) {
        panel.set_level(PanelLevel::Status.value());
    }
}

#[cfg(windows)]
pub fn refresh(window: &WebviewWindow) {
    apply(window);
}

/// Linux relies on the WM honouring `alwaysOnTop`; nothing extra to do.
#[cfg(not(any(windows, target_os = "macos")))]
pub fn apply(_window: &WebviewWindow) {}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn refresh(_window: &WebviewWindow) {}
