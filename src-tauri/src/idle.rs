//! How long since the user last touched the machine.
//!
//! [`input_idle_seconds`] reports seconds since the last input event — keyboard or mouse,
//! anywhere in the session — as the OS counts it. Three things are worth stating up front:
//!
//! - **The number is raw elapsed seconds.** Every threshold lives in TypeScript, in the pure
//!   module `src/features/pet/presence.ts` (`AWAY_AFTER_S` and the other taste knobs), where
//!   `pnpm test` can cover it. That is the reason this returns a number instead of a boolean:
//!   the policy module owns the cut-off and Rust decides nothing. No threshold belongs here.
//! - **`None` means "cannot be read, treat the user as active"** — never "away". A platform
//!   with no implementation returns `None`, so the feature degrades to the behaviour it had
//!   before (the pet stays parked) rather than to a guess.
//! - **Privacy.** The signal is *how long ago* the last input was. It reads no key codes, no
//!   cursor coordinates and no content, nothing is stored, and nothing leaves this process —
//!   it is never logged and never sent anywhere. It is the same class of information as a
//!   screensaver's idle timer.
//!
//! The spec behind this is §4.2 of `docs/superpowers/specs/2026-10-17-pet-presence-and-wander-design.md`.

/// Seconds since the last input event, or `None` where it cannot be read.
///
/// The command reads an OS counter and returns it unchanged; the caller compares it against
/// the thresholds in `presence.ts`.
#[tauri::command]
pub fn input_idle_seconds() -> Option<f64> {
    platform::idle_seconds()
}

#[cfg(target_os = "macos")]
mod platform {
    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state_id: u32, event_type: u32) -> f64;
    }

    // `kCGEventSourceStateCombinedSessionState`: the hardware state the whole session shares.
    const COMBINED_SESSION_STATE: u32 = 0;
    // `kCGAnyInputEventType`: a raw `UINT32_MAX`, valid only for the `CGEventSource` timing
    // calls. It covers keyboard and mouse together, which is what "not away" means here —
    // a motionless cursor with someone typing is not idle.
    const ANY_INPUT_EVENT_TYPE: u32 = 0xFFFF_FFFF;

    pub(super) fn idle_seconds() -> Option<f64> {
        // Plain elapsed seconds that grows while the user idles: there is no sentinel value to
        // special-case, so the only unreadable answer is a non-finite one.
        let seconds = unsafe {
            CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION_STATE, ANY_INPUT_EVENT_TYPE)
        };
        seconds.is_finite().then_some(seconds)
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    pub(super) fn idle_seconds() -> Option<f64> {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // Fails only on a wrong `cbSize`, which cannot happen here — but a failed call is an
        // unreadable idle time, not a zero one, so it returns `None` and not `Some(0.0)`.
        if !unsafe { GetLastInputInfo(&mut info) }.as_bool() {
            return None;
        }
        // `dwTime` is not guaranteed monotonic, so it can sit *ahead* of the current tick
        // count. A wrapping subtraction would turn that into a ~49-day idle time, i.e.
        // "definitely away" — saturating gives 0, and §4.2 reads a zero as "just now".
        let millis = unsafe { GetTickCount() }.saturating_sub(info.dwTime);
        Some(millis as f64 / 1000.0)
    }
}

/// No implementation: an unreadable idle time, which the policy reads as an active user.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    pub(super) fn idle_seconds() -> Option<f64> {
        None
    }
}
