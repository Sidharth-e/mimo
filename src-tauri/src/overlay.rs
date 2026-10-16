//! Platform hooks for keeping the overlay above everything else, fullscreen included.
//!
//! Everything that is the same on both platforms (transparent, undecorated, always-on-top,
//! no taskbar entry, no focus) is declared in `tauri.conf.json`. This module only holds the
//! part each OS has to do its own way.

use tauri::WebviewWindow;

/// Window level macOS needs to sit above normal windows without becoming an alert.
#[cfg(target_os = "macos")]
use objc2_app_kit::NSStatusWindowLevel;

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

/// Joins every Space and floats above fullscreen Spaces.
#[cfg(target_os = "macos")]
pub fn apply(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior as Behavior};

    let Ok(ptr) = window.ns_window() else {
        return;
    };

    // SAFETY: `setup` runs on the main thread, which is what `NSWindow` is confined to
    // (`#[thread_kind = MainThreadOnly]` is why this needs `unsafe` at all). The pointer is
    // the live NSWindow tao owns for the lifetime of the window, and we only call two
    // setters on it without retaining it, so the borrow cannot outlive the window.
    let ns_window: &NSWindow = unsafe { &*(ptr as *mut NSWindow) };

    ns_window.setLevel(NSStatusWindowLevel);
    ns_window.setCollectionBehavior(
        Behavior::CanJoinAllSpaces
            | Behavior::FullScreenAuxiliary
            | Behavior::Stationary
            | Behavior::IgnoresCycle,
    );
}

/// Linux relies on the WM honouring `alwaysOnTop`; nothing extra to do.
#[cfg(not(any(windows, target_os = "macos")))]
pub fn apply(_window: &WebviewWindow) {}
