use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

#[cfg(not(target_os = "macos"))]
use enigo::{Button, Coordinate};
use enigo::{Axis, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use serde::Deserialize;

const GRID: f64 = 1000.0;
const MAX_TEXT_CHARS: usize = 2000;
const MAX_PASTE_CHARS: usize = 20_000;
pub const MAX_CLIPBOARD_READ_CHARS: usize = 4000;
const MAX_SCROLL: i32 = 50;
const MAX_APP_NAME_CHARS: usize = 64;
const STOP_COOLDOWN: Duration = Duration::from_secs(6);
const DIRECT_MOVE_THRESHOLD: f64 = 12.0;
const MOVE_STEP_DELAY: Duration = Duration::from_millis(8);
const DRAG_STEP_DELAY: Duration = Duration::from_millis(8);
const SETTLE_POLL_DELAY: Duration = Duration::from_millis(6);
const MAX_SETTLE_ATTEMPTS: usize = 10;
#[cfg(not(target_os = "macos"))]
const CURSOR_TOLERANCE_PX: i32 = 1;
const CLICK_HOVER_SETTLE: Duration = Duration::from_millis(25);
const CLICK_HOLD_DURATION: Duration = Duration::from_millis(25);
const MULTI_CLICK_INTERVAL: Duration = Duration::from_millis(45);
const POST_ACTION_SETTLE: Duration = Duration::from_millis(20);

static STOPPED_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    MoveMouse {
        x: f64,
        y: f64,
    },
    Click {
        x: f64,
        y: f64,
        #[serde(default)]
        button: ClickButton,
        #[serde(default)]
        double: bool,
        #[serde(default)]
        clicks: Option<u8>,
    },
    Drag {
        from_x: f64,
        from_y: f64,
        to_x: f64,
        to_y: f64,
    },
    TypeText {
        text: String,
        #[serde(default)]
        press_return: bool,
    },
    Press {
        keys: String,
    },
    Scroll {
        amount: i32,
        #[serde(default)]
        direction: ScrollDirection,
        x: Option<f64>,
        y: Option<f64>,
    },
    OpenUrl {
        url: String,
    },
    OpenApp {
        name: String,
    },
    /// Put `text` on the clipboard and paste it: far faster than typing for long text, and
    /// immune to keyboard-layout and autocomplete quirks. The previous clipboard is restored.
    PasteText {
        text: String,
        #[serde(default)]
        press_return: bool,
    },
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum ClickButton {
    #[default]
    Left,
    Right,
    Middle,
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum ScrollDirection {
    Up,
    #[default]
    Down,
    Left,
    Right,
}

#[cfg(not(target_os = "macos"))]
impl From<ClickButton> for Button {
    fn from(value: ClickButton) -> Self {
        match value {
            ClickButton::Left => Button::Left,
            ClickButton::Right => Button::Right,
            ClickButton::Middle => Button::Middle,
        }
    }
}

pub fn trigger_stop() {
    if let Ok(mut guard) = STOPPED_UNTIL.lock() {
        *guard = Some(Instant::now() + STOP_COOLDOWN);
    }
}

pub fn clear_stop() {
    if let Ok(mut guard) = STOPPED_UNTIL.lock() {
        *guard = None;
    }
}

pub fn is_stopped() -> bool {
    let Ok(guard) = STOPPED_UNTIL.lock() else {
        return false;
    };
    guard.is_some_and(|until| Instant::now() < until)
}

fn ensure_not_stopped() -> Result<(), String> {
    if is_stopped() {
        Err("computer control was stopped by the user".into())
    } else {
        Ok(())
    }
}

fn new_enigo() -> Result<Enigo, String> {
    Enigo::new(&Settings::default()).map_err(|error| error.to_string())
}

#[cfg(not(target_os = "macos"))]
fn new_enigo_silent() -> Result<Enigo, String> {
    Enigo::new(&Settings {
        open_prompt_to_get_permissions: false,
        ..Settings::default()
    })
    .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn scale_axis_f64(value: f64, extent: f64) -> f64 {
    if extent <= 1.0 {
        return 0.0;
    }
    let max_coord = extent - 1.0;
    let clamped = if value.is_finite() {
        value.clamp(0.0, GRID)
    } else {
        0.0
    };
    (clamped / GRID) * max_coord
}

#[cfg(target_os = "macos")]
fn screen_to_grid_axis_f64(coord: f64, extent: f64) -> f64 {
    if extent <= 1.0 {
        return 0.0;
    }
    let max_coord = extent - 1.0;
    ((coord / max_coord) * GRID).clamp(0.0, GRID)
}

#[cfg(any(test, not(target_os = "macos")))]
fn scale_axis(value: f64, extent: i32) -> i32 {
    if extent <= 1 {
        return 0;
    }
    let max_coord = extent - 1;
    let clamped = if value.is_finite() {
        value.clamp(0.0, GRID)
    } else {
        0.0
    };
    ((clamped / GRID) * f64::from(max_coord)).round() as i32
}

#[cfg(any(test, not(target_os = "macos")))]
fn screen_to_grid_axis(coord: i32, extent: i32) -> f64 {
    if extent <= 1 {
        return 0.0;
    }
    let max_coord = extent - 1;
    ((f64::from(coord) / f64::from(max_coord)) * GRID).clamp(0.0, GRID)
}

#[cfg(not(target_os = "macos"))]
fn grid_to_screen(enigo: &Enigo, x: f64, y: f64) -> Result<(i32, i32), String> {
    let (width, height) = enigo.main_display().map_err(|error| error.to_string())?;
    Ok((scale_axis(x, width), scale_axis(y, height)))
}

fn ease_out_point(start: (i32, i32), end: (i32, i32), progress: f64) -> (i32, i32) {
    let p = progress.clamp(0.0, 1.0);
    let eased = 1.0 - (1.0 - p).powi(3);
    let x = f64::from(start.0) + f64::from(end.0 - start.0) * eased;
    let y = f64::from(start.1) + f64::from(end.1 - start.1) * eased;
    (x.round() as i32, y.round() as i32)
}

#[cfg(any(test, not(target_os = "macos")))]
fn is_within_tolerance(actual: (i32, i32), target: (i32, i32), tolerance: i32) -> bool {
    (actual.0 - target.0).abs() <= tolerance && (actual.1 - target.1).abs() <= tolerance
}

fn build_interpolated_path(
    start: (i32, i32),
    end: (i32, i32),
    step_divisor: f64,
    min_steps: f64,
    max_steps: f64,
    direct_threshold: f64,
) -> Vec<(i32, i32)> {
    let dist = f64::from(end.0 - start.0).hypot(f64::from(end.1 - start.1));
    if dist <= direct_threshold {
        return vec![end];
    }

    let steps = (dist / step_divisor)
        .ceil()
        .clamp(min_steps, max_steps) as i32;
    let mut points = Vec::with_capacity(steps as usize);
    let mut prev = start;

    for step in 1..steps {
        let point = ease_out_point(start, end, f64::from(step) / f64::from(steps));
        if point != prev && point != end {
            points.push(point);
            prev = point;
        }
    }

    points.push(end);
    points
}

/// Frame interval for visible cursor travel; matches `MOVE_STEP_DELAY`.
const GLIDE_FRAME_MS: u64 = 8;

/// Eased quadratic-bezier path for visible cursor travel, ported from roso. Kept in sync with
/// `glidePath` in `src/features/assistant/glide.ts`, so the drawn AI cursor and the real cursor
/// trace the same arc at the same pace instead of the real one teleporting ahead.
#[derive(Debug, Clone, Copy)]
pub struct GlidePath {
    start: (f64, f64),
    control: (f64, f64),
    end: (f64, f64),
    distance: f64,
}

impl GlidePath {
    pub fn new(start: (f64, f64), end: (f64, f64)) -> Self {
        let (dx, dy) = (end.0 - start.0, end.1 - start.1);
        let distance = dx.hypot(dy);
        let (mx, my) = ((start.0 + end.0) * 0.5, (start.1 + end.1) * 0.5);
        let bend = (distance * 0.16).min(90.0);
        let control = if distance > 0.0 {
            (mx + (-dy / distance) * bend, my + (dx / distance) * bend)
        } else {
            (mx, my)
        };
        Self { start, control, end, distance }
    }

    /// Travel time in ms: short hops are quick, long sweeps stay under half a second.
    pub fn duration_ms(&self) -> u64 {
        if self.distance < DIRECT_MOVE_THRESHOLD {
            return 0;
        }
        (180.0 + self.distance * 0.22).clamp(220.0, 480.0) as u64
    }

    pub fn step_count(&self) -> u32 {
        ((self.duration_ms() / GLIDE_FRAME_MS) as u32).max(1)
    }

    /// Point at linear progress `t` in [0, 1], with cubic ease-in-out applied.
    pub fn point_at(&self, t: f64) -> (f64, f64) {
        let t = t.clamp(0.0, 1.0);
        let e = if t < 0.5 {
            4.0 * t * t * t
        } else {
            1.0 - (-2.0 * t + 2.0).powi(3) / 2.0
        };
        let u = 1.0 - e;
        (
            u * u * self.start.0 + 2.0 * u * e * self.control.0 + e * e * self.end.0,
            u * u * self.start.1 + 2.0 * u * e * self.control.1 + e * e * self.end.1,
        )
    }

    /// Every frame of the glide, ending exactly on `end`.
    pub fn points(&self) -> Vec<(f64, f64)> {
        let steps = self.step_count();
        let mut points: Vec<(f64, f64)> = (1..steps)
            .map(|i| self.point_at(f64::from(i) / f64::from(steps)))
            .collect();
        points.push(self.end);
        points
    }
}

#[cfg(any(test, not(target_os = "macos")))]
fn build_move_path(start: (i32, i32), end: (i32, i32)) -> Vec<(i32, i32)> {
    let glide = GlidePath::new(
        (f64::from(start.0), f64::from(start.1)),
        (f64::from(end.0), f64::from(end.1)),
    );
    let mut path: Vec<(i32, i32)> = Vec::new();
    for (x, y) in glide.points() {
        let point = (x.round() as i32, y.round() as i32);
        if point != start && path.last() != Some(&point) {
            path.push(point);
        }
    }
    if path.last() != Some(&end) {
        path.push(end);
    }
    path
}

fn build_drag_path(start: (i32, i32), end: (i32, i32)) -> Vec<(i32, i32)> {
    build_interpolated_path(start, end, 60.0, 6.0, 18.0, 0.0)
}

fn resolve_click_count(double: bool, clicks: Option<u8>) -> u8 {
    match clicks {
        Some(count) => count.clamp(1, 3),
        None => {
            if double {
                2
            } else {
                1
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn settle_cursor_at(enigo: &mut Enigo, target_x: i32, target_y: i32) -> Result<(), String> {
    let target = (target_x, target_y);
    for attempt in 0..MAX_SETTLE_ATTEMPTS {
        ensure_not_stopped()?;
        match enigo.location() {
            Ok(actual) => {
                if is_within_tolerance(actual, target, 0) {
                    return Ok(());
                }
                if attempt >= 2 && is_within_tolerance(actual, target, CURSOR_TOLERANCE_PX) {
                    return Ok(());
                }
            }
            Err(_) => {
                if attempt > 0 {
                    return Ok(());
                }
            }
        }
        enigo
            .move_mouse(target_x, target_y, Coordinate::Abs)
            .map_err(|error| error.to_string())?;
        std::thread::sleep(SETTLE_POLL_DELAY);
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn move_mouse_accurately(enigo: &mut Enigo, target_x: i32, target_y: i32) -> Result<(), String> {
    let path = match enigo.location() {
        Ok(start) => build_move_path(start, (target_x, target_y)),
        Err(_) => vec![(target_x, target_y)],
    };

    let last_index = path.len().saturating_sub(1);
    for (index, &(ix, iy)) in path.iter().enumerate() {
        ensure_not_stopped()?;
        enigo
            .move_mouse(ix, iy, Coordinate::Abs)
            .map_err(|error| error.to_string())?;
        if index < last_index {
            std::thread::sleep(MOVE_STEP_DELAY);
        }
    }

    std::thread::sleep(SETTLE_POLL_DELAY);
    settle_cursor_at(enigo, target_x, target_y)
}

#[cfg(target_os = "macos")]
mod macos_mouse {
    use std::ffi::c_void;

    use super::{
        CLICK_HOLD_DURATION, CLICK_HOVER_SETTLE, ClickButton, DRAG_STEP_DELAY, MAX_SETTLE_ATTEMPTS,
        MOVE_STEP_DELAY, MULTI_CLICK_INTERVAL, POST_ACTION_SETTLE, SETTLE_POLL_DELAY,
        GlidePath, build_drag_path, ensure_not_stopped, is_stopped, scale_axis_f64,
        screen_to_grid_axis_f64,
    };

    const K_CG_EVENT_LEFT_MOUSE_DOWN: u32 = 1;
    const K_CG_EVENT_LEFT_MOUSE_UP: u32 = 2;
    const K_CG_EVENT_RIGHT_MOUSE_DOWN: u32 = 3;
    const K_CG_EVENT_RIGHT_MOUSE_UP: u32 = 4;
    const K_CG_EVENT_MOUSE_MOVED: u32 = 5;
    const K_CG_EVENT_LEFT_MOUSE_DRAGGED: u32 = 6;
    const K_CG_EVENT_OTHER_MOUSE_DOWN: u32 = 25;
    const K_CG_EVENT_OTHER_MOUSE_UP: u32 = 26;

    const K_CG_MOUSE_BUTTON_LEFT: u32 = 0;
    const K_CG_MOUSE_BUTTON_RIGHT: u32 = 1;
    const K_CG_MOUSE_BUTTON_CENTER: u32 = 2;

    const K_CG_HID_EVENT_TAP: u32 = 0;
    const K_CG_MOUSE_EVENT_CLICK_STATE: u32 = 1;
    const K_CG_MOUSE_EVENT_DELTA_X: u32 = 4;
    const K_CG_MOUSE_EVENT_DELTA_Y: u32 = 5;
    const K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE: i32 = 1;
    const CURSOR_TOLERANCE_PT: f64 = 0.5;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGMainDisplayID() -> u32;
        fn CGDisplayBounds(display: u32) -> CGRect;
        fn CGWarpMouseCursorPosition(new_cursor_position: CGPoint) -> i32;
        fn CGAssociateMouseAndMouseCursorPosition(connected: u32) -> i32;
        fn CGEventSourceCreate(state_id: i32) -> *mut c_void;
        fn CGEventSourceSetLocalEventsSuppressionInterval(source: *mut c_void, seconds: f64);
        fn CGEventCreate(source: *mut c_void) -> *mut c_void;
        fn CGEventGetLocation(event: *mut c_void) -> CGPoint;
        fn CGEventCreateMouseEvent(
            source: *mut c_void,
            mouse_type: u32,
            mouse_cursor_position: CGPoint,
            mouse_button: u32,
        ) -> *mut c_void;
        fn CGEventSetIntegerValueField(event: *mut c_void, field: u32, value: i64);
        fn CGEventPost(tap: u32, event: *mut c_void);
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: *mut c_void);
    }

    struct EventSource(*mut c_void);

    impl EventSource {
        fn new() -> Self {
            unsafe {
                let source = CGEventSourceCreate(K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE);
                if !source.is_null() {
                    CGEventSourceSetLocalEventsSuppressionInterval(source, 0.0);
                }
                Self(source)
            }
        }

        fn as_ptr(&self) -> *mut c_void {
            self.0
        }
    }

    impl Drop for EventSource {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CFRelease(self.0);
                }
            }
        }
    }

    fn main_display_bounds() -> CGRect {
        unsafe { CGDisplayBounds(CGMainDisplayID()) }
    }

    pub fn grid_to_screen(x: f64, y: f64) -> Result<(f64, f64), String> {
        let bounds = main_display_bounds();
        if bounds.size.width <= 0.0 || bounds.size.height <= 0.0 {
            return Err("invalid display bounds".into());
        }
        Ok((
            bounds.origin.x + scale_axis_f64(x, bounds.size.width),
            bounds.origin.y + scale_axis_f64(y, bounds.size.height),
        ))
    }

    pub fn current_location() -> Option<(f64, f64)> {
        unsafe {
            let event = CGEventCreate(std::ptr::null_mut());
            if event.is_null() {
                return None;
            }
            let pt = CGEventGetLocation(event);
            CFRelease(event);
            Some((pt.x, pt.y))
        }
    }

    pub fn cursor_grid_position() -> Option<(f64, f64)> {
        let (x, y) = current_location()?;
        let bounds = main_display_bounds();
        if bounds.size.width <= 0.0 || bounds.size.height <= 0.0 {
            return None;
        }
        let rel_x = x - bounds.origin.x;
        let rel_y = y - bounds.origin.y;
        Some((
            screen_to_grid_axis_f64(rel_x, bounds.size.width),
            screen_to_grid_axis_f64(rel_y, bounds.size.height),
        ))
    }

    fn post_mouse_event(
        source: &EventSource,
        event_type: u32,
        point: CGPoint,
        button: u32,
        click_state: Option<i64>,
        delta: Option<(f64, f64)>,
    ) -> Result<(), String> {
        unsafe {
            let event = CGEventCreateMouseEvent(source.as_ptr(), event_type, point, button);
            if event.is_null() {
                return Err("failed to create mouse event".into());
            }
            if let Some(state) = click_state {
                CGEventSetIntegerValueField(event, K_CG_MOUSE_EVENT_CLICK_STATE, state);
            }
            if let Some((dx, dy)) = delta {
                CGEventSetIntegerValueField(event, K_CG_MOUSE_EVENT_DELTA_X, dx.round() as i64);
                CGEventSetIntegerValueField(event, K_CG_MOUSE_EVENT_DELTA_Y, dy.round() as i64);
            }
            CGEventPost(K_CG_HID_EVENT_TAP, event);
            CFRelease(event);
        }
        Ok(())
    }

    fn warp_cursor(point: CGPoint) {
        unsafe {
            CGWarpMouseCursorPosition(point);
            CGAssociateMouseAndMouseCursorPosition(1);
        }
    }

    fn is_within_pt(actual: (f64, f64), target: (f64, f64), tolerance: f64) -> bool {
        (actual.0 - target.0).abs() <= tolerance && (actual.1 - target.1).abs() <= tolerance
    }

    fn settle_cursor_at(source: &EventSource, target_x: f64, target_y: f64) -> Result<(), String> {
        let target = (target_x, target_y);
        let pt = CGPoint {
            x: target_x,
            y: target_y,
        };
        for attempt in 0..MAX_SETTLE_ATTEMPTS {
            ensure_not_stopped()?;
            if let Some(actual) = current_location() {
                if is_within_pt(actual, target, CURSOR_TOLERANCE_PT) {
                    return Ok(());
                }
                if attempt >= 2 && is_within_pt(actual, target, 1.0) {
                    return Ok(());
                }
            } else if attempt > 0 {
                return Ok(());
            }
            if attempt >= 2 {
                warp_cursor(pt);
            }
            post_mouse_event(
                source,
                K_CG_EVENT_MOUSE_MOVED,
                pt,
                K_CG_MOUSE_BUTTON_LEFT,
                None,
                None,
            )?;
            std::thread::sleep(SETTLE_POLL_DELAY);
        }
        Ok(())
    }

    fn move_mouse_with_source(
        source: &EventSource,
        target_x: f64,
        target_y: f64,
    ) -> Result<(), String> {
        let start = current_location();
        let path = match start {
            Some(from) => GlidePath::new(from, (target_x, target_y)).points(),
            None => vec![(target_x, target_y)],
        };
        let mut prev = start.unwrap_or((target_x, target_y));
        let last_index = path.len().saturating_sub(1);
        for (index, &(px, py)) in path.iter().enumerate() {
            ensure_not_stopped()?;
            let pt = CGPoint { x: px, y: py };
            post_mouse_event(
                source,
                K_CG_EVENT_MOUSE_MOVED,
                pt,
                K_CG_MOUSE_BUTTON_LEFT,
                None,
                Some((px - prev.0, py - prev.1)),
            )?;
            prev = (px, py);
            if index < last_index {
                std::thread::sleep(MOVE_STEP_DELAY);
            }
        }
        std::thread::sleep(SETTLE_POLL_DELAY);
        settle_cursor_at(source, target_x, target_y)
    }

    pub fn move_mouse(target_x: f64, target_y: f64) -> Result<(), String> {
        let source = EventSource::new();
        move_mouse_with_source(&source, target_x, target_y)
    }

    fn button_events(button: ClickButton) -> (u32, u32, u32) {
        match button {
            ClickButton::Left => (
                K_CG_EVENT_LEFT_MOUSE_DOWN,
                K_CG_EVENT_LEFT_MOUSE_UP,
                K_CG_MOUSE_BUTTON_LEFT,
            ),
            ClickButton::Right => (
                K_CG_EVENT_RIGHT_MOUSE_DOWN,
                K_CG_EVENT_RIGHT_MOUSE_UP,
                K_CG_MOUSE_BUTTON_RIGHT,
            ),
            ClickButton::Middle => (
                K_CG_EVENT_OTHER_MOUSE_DOWN,
                K_CG_EVENT_OTHER_MOUSE_UP,
                K_CG_MOUSE_BUTTON_CENTER,
            ),
        }
    }

    pub fn click(target_x: f64, target_y: f64, button: ClickButton, count: u8) -> Result<(), String> {
        let source = EventSource::new();
        move_mouse_with_source(&source, target_x, target_y)?;
        std::thread::sleep(CLICK_HOVER_SETTLE);

        let pt = CGPoint {
            x: target_x,
            y: target_y,
        };
        let (down_type, up_type, cg_button) = button_events(button);

        for index in 0..count {
            ensure_not_stopped()?;
            let click_state = i64::from(index + 1);
            post_mouse_event(&source, down_type, pt, cg_button, Some(click_state), None)?;
            std::thread::sleep(CLICK_HOLD_DURATION);
            post_mouse_event(&source, up_type, pt, cg_button, Some(click_state), None)?;
            if index + 1 < count {
                std::thread::sleep(MULTI_CLICK_INTERVAL);
            }
        }
        std::thread::sleep(POST_ACTION_SETTLE);
        Ok(())
    }

    pub fn drag(sx: f64, sy: f64, ex: f64, ey: f64) -> Result<(), String> {
        let source = EventSource::new();
        let saved = current_location();
        move_mouse_with_source(&source, sx, sy)?;
        std::thread::sleep(CLICK_HOVER_SETTLE);

        let start_pt = CGPoint { x: sx, y: sy };
        post_mouse_event(
            &source,
            K_CG_EVENT_LEFT_MOUSE_DOWN,
            start_pt,
            K_CG_MOUSE_BUTTON_LEFT,
            Some(1),
            None,
        )?;
        std::thread::sleep(CLICK_HOLD_DURATION);

        let path = build_drag_path(
            (sx.round() as i32, sy.round() as i32),
            (ex.round() as i32, ey.round() as i32),
        );
        let last_index = path.len().saturating_sub(1);
        let mut prev = (sx, sy);
        for (index, &(ix, iy)) in path.iter().enumerate() {
            let (px, py) = if index == last_index {
                (ex, ey)
            } else {
                (f64::from(ix), f64::from(iy))
            };
            let pt = CGPoint { x: px, y: py };
            if is_stopped() {
                let _ = post_mouse_event(
                    &source,
                    K_CG_EVENT_LEFT_MOUSE_UP,
                    pt,
                    K_CG_MOUSE_BUTTON_LEFT,
                    Some(1),
                    None,
                );
                if let Some((rx, ry)) = saved {
                    warp_cursor(CGPoint { x: rx, y: ry });
                }
                return Err("computer control was stopped by the user".into());
            }
            if let Err(error) = post_mouse_event(
                &source,
                K_CG_EVENT_LEFT_MOUSE_DRAGGED,
                pt,
                K_CG_MOUSE_BUTTON_LEFT,
                None,
                Some((px - prev.0, py - prev.1)),
            ) {
                let _ = post_mouse_event(
                    &source,
                    K_CG_EVENT_LEFT_MOUSE_UP,
                    pt,
                    K_CG_MOUSE_BUTTON_LEFT,
                    Some(1),
                    None,
                );
                return Err(error);
            }
            prev = (px, py);
            std::thread::sleep(DRAG_STEP_DELAY);
        }

        let end_pt = CGPoint { x: ex, y: ey };
        std::thread::sleep(CLICK_HOLD_DURATION);
        let release_res = post_mouse_event(
            &source,
            K_CG_EVENT_LEFT_MOUSE_UP,
            end_pt,
            K_CG_MOUSE_BUTTON_LEFT,
            Some(1),
            None,
        );
        std::thread::sleep(POST_ACTION_SETTLE);
        release_res
    }
}

pub fn cursor_grid_position() -> Option<(f64, f64)> {
    #[cfg(target_os = "macos")]
    {
        macos_mouse::cursor_grid_position()
    }
    #[cfg(not(target_os = "macos"))]
    {
        let enigo = new_enigo_silent().ok()?;
        let (x, y) = enigo.location().ok()?;
        let (width, height) = enigo.main_display().ok()?;
        if width <= 0 || height <= 0 {
            return None;
        }
        Some((
            screen_to_grid_axis(x, width),
            screen_to_grid_axis(y, height),
        ))
    }
}

fn normalize_chord(chord: &str) -> String {
    chord
        .split('+')
        .map(|part| match part.trim().to_lowercase().as_str() {
            "command" | "meta" | "super" | "win" => "cmd".to_string(),
            "control" => "ctrl".to_string(),
            "alt" => "option".to_string(),
            "escape" => "esc".to_string(),
            other => other.to_string(),
        })
        .collect::<Vec<_>>()
        .join("+")
}

fn is_refused_chord(chord: &str) -> bool {
    matches!(
        normalize_chord(chord).as_str(),
        "cmd+shift+q" | "cmd+option+shift+q" | "ctrl+cmd+q" | "cmd+option+esc"
    )
}

#[cfg(target_os = "macos")]
fn macos_virtual_keycode(token: &str) -> Option<u32> {
    let code = match token {
        "a" => 0,
        "s" => 1,
        "d" => 2,
        "f" => 3,
        "h" => 4,
        "g" => 5,
        "z" => 6,
        "x" => 7,
        "c" => 8,
        "v" => 9,
        "b" => 11,
        "q" => 12,
        "w" => 13,
        "e" => 14,
        "r" => 15,
        "y" => 16,
        "t" => 17,
        "1" => 18,
        "2" => 19,
        "3" => 20,
        "4" => 21,
        "6" => 22,
        "5" => 23,
        "=" | "equal" | "plus" => 24,
        "9" => 25,
        "7" => 26,
        "-" | "minus" => 27,
        "8" => 28,
        "0" => 29,
        "]" => 30,
        "o" => 31,
        "u" => 32,
        "[" => 33,
        "i" => 34,
        "p" => 35,
        "l" => 37,
        "j" => 38,
        "'" => 39,
        "k" => 40,
        ";" => 41,
        "\\" => 42,
        "," => 43,
        "/" => 44,
        "n" => 45,
        "m" => 46,
        "." => 47,
        "`" => 50,
        "f1" => 122,
        "f2" => 120,
        "f3" => 99,
        "f4" => 118,
        "f5" => 96,
        "f6" => 97,
        "f7" => 98,
        "f8" => 100,
        "f9" => 101,
        "f10" => 109,
        "f11" => 103,
        "f12" => 111,
        "home" => 115,
        "pageup" => 116,
        "end" => 119,
        "pagedown" => 121,
        _ => return None,
    };
    Some(code)
}

fn parse_key(token: &str) -> Result<Key, String> {
    let lowered = token.trim().to_lowercase();
    let key = match lowered.as_str() {
        "cmd" | "command" | "meta" | "super" | "win" => Key::Meta,
        "ctrl" | "control" => Key::Control,
        "alt" | "option" => Key::Alt,
        "shift" => Key::Shift,
        "enter" | "return" => Key::Return,
        "tab" => Key::Tab,
        "esc" | "escape" => Key::Escape,
        "space" => Key::Space,
        "backspace" => Key::Backspace,
        "delete" => Key::Delete,
        "up" => Key::UpArrow,
        "down" => Key::DownArrow,
        "left" => Key::LeftArrow,
        "right" => Key::RightArrow,
        other => {
            #[cfg(target_os = "macos")]
            if let Some(code) = macos_virtual_keycode(other) {
                return Ok(Key::Other(code));
            }
            if other.chars().count() == 1 {
                Key::Unicode(other.chars().next().unwrap_or(' '))
            } else {
                return Err(format!("unsupported key: {other}"));
            }
        }
    };
    Ok(key)
}

fn press_chord(enigo: &mut Enigo, chord: &str) -> Result<(), String> {
    if is_refused_chord(chord) {
        return Err("refused shortcut that logs out, locks, or force-quits".into());
    }

    let mut keys = chord
        .split('+')
        .map(parse_key)
        .collect::<Result<Vec<_>, _>>()?;
    let Some(last) = keys.pop() else {
        return Err("empty key chord".into());
    };

    for modifier in &keys {
        enigo
            .key(*modifier, Direction::Press)
            .map_err(|error| error.to_string())?;
    }
    if !keys.is_empty() {
        std::thread::sleep(Duration::from_millis(10));
    }
    let press_res = enigo
        .key(last, Direction::Press)
        .map_err(|error| error.to_string());
    std::thread::sleep(Duration::from_millis(15));
    let release_res = enigo
        .key(last, Direction::Release)
        .map_err(|error| error.to_string());
    if !keys.is_empty() {
        std::thread::sleep(Duration::from_millis(10));
    }
    for modifier in keys.iter().rev() {
        let _ = enigo.key(*modifier, Direction::Release);
    }
    std::thread::sleep(Duration::from_millis(15));
    press_res.and(release_res)
}

fn is_safe_app_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().count() <= MAX_APP_NAME_CHARS
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '.' | '-' | '_'))
}

fn open_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("empty url".into());
    }
    let normalized = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    if !(normalized.starts_with("https://") || normalized.starts_with("http://")) {
        return Err("only http(s) urls can be opened".into());
    }
    tauri_plugin_opener::open_url(&normalized, None::<&str>).map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn find_installed_app_bundle(query: &str) -> Option<std::path::PathBuf> {
    let wanted = query
        .trim()
        .trim_end_matches(".app")
        .trim()
        .to_lowercase();
    if wanted.is_empty() {
        return None;
    }

    let mut dirs = vec![
        std::path::PathBuf::from("/Applications"),
        std::path::PathBuf::from("/Applications/Utilities"),
        std::path::PathBuf::from("/System/Applications"),
        std::path::PathBuf::from("/System/Applications/Utilities"),
    ];
    if let Ok(home) = std::env::var("HOME") {
        dirs.push(std::path::PathBuf::from(home).join("Applications"));
    }

    let mut candidates = Vec::new();
    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) == Some("app") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    candidates.push((stem.to_lowercase(), path));
                }
            }
        }
    }

    if let Some((_, exact)) = candidates.iter().find(|(stem, _)| *stem == wanted) {
        return Some(exact.clone());
    }
    if let Some((_, prefix)) = candidates
        .iter()
        .find(|(stem, _)| stem.starts_with(&wanted))
    {
        return Some(prefix.clone());
    }
    candidates
        .into_iter()
        .find(|(stem, _)| stem.contains(&wanted))
        .map(|(_, path)| path)
}

#[cfg(target_os = "macos")]
fn open_app(name: &str) -> Result<(), String> {
    let cleaned = name.trim().trim_end_matches(".app").trim();
    if !is_safe_app_name(cleaned) {
        return Err("invalid application name".into());
    }

    if let Some(bundle_path) = find_installed_app_bundle(cleaned) {
        let status = std::process::Command::new("open")
            .arg(&bundle_path)
            .status()
            .map_err(|error| error.to_string())?;
        if status.success() {
            return Ok(());
        }
    }

    let status = std::process::Command::new("open")
        .arg("-a")
        .arg(cleaned)
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("could not open {cleaned}"))
    }
}

#[cfg(not(target_os = "macos"))]
fn open_app(name: &str) -> Result<(), String> {
    if !is_safe_app_name(name) {
        return Err("invalid application name".into());
    }
    Err("opening applications is only supported on macOS".into())
}

#[cfg(target_os = "macos")]
pub fn read_clipboard_text() -> Result<String, String> {
    let output = std::process::Command::new("/usr/bin/pbpaste")
        .output()
        .map_err(|error| error.to_string())?;
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

#[cfg(not(target_os = "macos"))]
pub fn read_clipboard_text() -> Result<String, String> {
    Err("reading the clipboard is only supported on macOS".into())
}

#[cfg(target_os = "macos")]
fn write_clipboard_text(text: &str) -> Result<(), String> {
    use std::io::Write;
    let mut child = std::process::Command::new("/usr/bin/pbcopy")
        .stdin(std::process::Stdio::piped())
        .spawn()
        .map_err(|error| error.to_string())?;
    child
        .stdin
        .take()
        .ok_or("pbcopy has no stdin")?
        .write_all(text.as_bytes())
        .map_err(|error| error.to_string())?;
    let status = child.wait().map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("pbcopy failed".into())
    }
}

#[cfg(target_os = "macos")]
fn paste_text(text: &str, press_return: bool) -> Result<(), String> {
    if text.chars().count() > MAX_PASTE_CHARS {
        return Err("text is too long to paste".into());
    }
    let previous = read_clipboard_text().ok();
    write_clipboard_text(text)?;
    std::thread::sleep(Duration::from_millis(40));
    let mut enigo = new_enigo()?;
    let result = press_chord(&mut enigo, "cmd+v");
    // The target app reads the pasteboard asynchronously; restoring too early pastes the old text.
    std::thread::sleep(Duration::from_millis(180));
    if result.is_ok() && press_return {
        press_chord(&mut enigo, "return")?;
    }
    if let Some(previous) = previous {
        let _ = write_clipboard_text(&previous);
    }
    result
}

#[cfg(not(target_os = "macos"))]
fn paste_text(_text: &str, _press_return: bool) -> Result<(), String> {
    Err("pasting is only supported on macOS; use type_text".into())
}

pub fn perform(action: Action) -> Result<(), String> {
    ensure_not_stopped()?;

    match action {
        Action::OpenUrl { url } => open_url(&url),
        Action::OpenApp { name } => open_app(&name),
        Action::PasteText { text, press_return } => paste_text(&text, press_return),
        Action::MoveMouse { x, y } => {
            #[cfg(target_os = "macos")]
            {
                let (sx, sy) = macos_mouse::grid_to_screen(x, y)?;
                macos_mouse::move_mouse(sx, sy)?;
                std::thread::sleep(POST_ACTION_SETTLE);
                Ok(())
            }
            #[cfg(not(target_os = "macos"))]
            {
                let mut enigo = new_enigo()?;
                let (sx, sy) = grid_to_screen(&enigo, x, y)?;
                move_mouse_accurately(&mut enigo, sx, sy)?;
                std::thread::sleep(POST_ACTION_SETTLE);
                Ok(())
            }
        }
        Action::Click {
            x,
            y,
            button,
            double,
            clicks,
        } => {
            let count = resolve_click_count(double, clicks);
            #[cfg(target_os = "macos")]
            {
                let (sx, sy) = macos_mouse::grid_to_screen(x, y)?;
                macos_mouse::click(sx, sy, button, count)
            }
            #[cfg(not(target_os = "macos"))]
            {
                let mut enigo = new_enigo()?;
                let (sx, sy) = grid_to_screen(&enigo, x, y)?;
                move_mouse_accurately(&mut enigo, sx, sy)?;
                std::thread::sleep(CLICK_HOVER_SETTLE);
                let btn: Button = button.into();
                for index in 0..count {
                    ensure_not_stopped()?;
                    settle_cursor_at(&mut enigo, sx, sy)?;
                    enigo
                        .button(btn, Direction::Press)
                        .map_err(|error| error.to_string())?;
                    std::thread::sleep(CLICK_HOLD_DURATION);
                    enigo
                        .button(btn, Direction::Release)
                        .map_err(|error| error.to_string())?;
                    if index + 1 < count {
                        std::thread::sleep(MULTI_CLICK_INTERVAL);
                    }
                }
                std::thread::sleep(POST_ACTION_SETTLE);
                Ok(())
            }
        }
        Action::Drag {
            from_x,
            from_y,
            to_x,
            to_y,
        } => {
            #[cfg(target_os = "macos")]
            {
                let (sx, sy) = macos_mouse::grid_to_screen(from_x, from_y)?;
                let (ex, ey) = macos_mouse::grid_to_screen(to_x, to_y)?;
                macos_mouse::drag(sx, sy, ex, ey)
            }
            #[cfg(not(target_os = "macos"))]
            {
                let mut enigo = new_enigo()?;
                let saved = enigo.location().ok();
                let (sx, sy) = grid_to_screen(&enigo, from_x, from_y)?;
                let (ex, ey) = grid_to_screen(&enigo, to_x, to_y)?;
                move_mouse_accurately(&mut enigo, sx, sy)?;
                std::thread::sleep(CLICK_HOVER_SETTLE);
                settle_cursor_at(&mut enigo, sx, sy)?;
                enigo
                    .button(Button::Left, Direction::Press)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(CLICK_HOLD_DURATION);
                let path = build_drag_path((sx, sy), (ex, ey));
                for (ix, iy) in path {
                    if is_stopped() {
                        let _ = enigo.button(Button::Left, Direction::Release);
                        if let Some((rx, ry)) = saved {
                            let _ = enigo.move_mouse(rx, ry, Coordinate::Abs);
                        }
                        return Err("computer control was stopped by the user".into());
                    }
                    if let Err(error) = enigo.move_mouse(ix, iy, Coordinate::Abs) {
                        let _ = enigo.button(Button::Left, Direction::Release);
                        return Err(error.to_string());
                    }
                    std::thread::sleep(DRAG_STEP_DELAY);
                }
                if let Err(error) = settle_cursor_at(&mut enigo, ex, ey) {
                    let _ = enigo.button(Button::Left, Direction::Release);
                    return Err(error);
                }
                std::thread::sleep(CLICK_HOLD_DURATION);
                let release_res = enigo
                    .button(Button::Left, Direction::Release)
                    .map_err(|error| error.to_string());
                std::thread::sleep(POST_ACTION_SETTLE);
                release_res
            }
        }
        Action::TypeText { text, press_return } => {
            if text.chars().count() > MAX_TEXT_CHARS {
                return Err("text is too long".into());
            }
            let mut enigo = new_enigo()?;
            enigo.text(&text).map_err(|error| error.to_string())?;
            std::thread::sleep(Duration::from_millis(15));
            if press_return {
                enigo
                    .key(Key::Return, Direction::Press)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(Duration::from_millis(15));
                enigo
                    .key(Key::Return, Direction::Release)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(Duration::from_millis(15));
            }
            Ok(())
        }
        Action::Press { keys } => press_chord(&mut new_enigo()?, &keys),
        Action::Scroll {
            amount,
            direction,
            x,
            y,
        } => {
            let mut enigo = new_enigo()?;
            if let (Some(gx), Some(gy)) = (x, y) {
                #[cfg(target_os = "macos")]
                {
                    let (sx, sy) = macos_mouse::grid_to_screen(gx, gy)?;
                    macos_mouse::move_mouse(sx, sy)?;
                }
                #[cfg(not(target_os = "macos"))]
                {
                    let (sx, sy) = grid_to_screen(&enigo, gx, gy)?;
                    move_mouse_accurately(&mut enigo, sx, sy)?;
                }
                std::thread::sleep(CLICK_HOVER_SETTLE);
            }
            let magnitude = amount.abs().clamp(1, MAX_SCROLL);
            let (length, axis) = match direction {
                ScrollDirection::Up => (-magnitude, Axis::Vertical),
                ScrollDirection::Down => (magnitude, Axis::Vertical),
                ScrollDirection::Left => (-magnitude, Axis::Horizontal),
                ScrollDirection::Right => (magnitude, Axis::Horizontal),
            };
            let result = enigo
                .scroll(length, axis)
                .map_err(|error| error.to_string());
            std::thread::sleep(Duration::from_millis(15));
            result
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsafe_app_names() {
        assert!(!is_safe_app_name("Safari; rm -rf /"));
        assert!(!is_safe_app_name(""));
        assert!(is_safe_app_name("Google Chrome"));
    }

    #[test]
    fn rejects_non_http_urls() {
        assert!(open_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn parses_modifier_aliases() {
        assert!(matches!(parse_key("CMD"), Ok(Key::Meta)));
        assert!(parse_key("a").is_ok());
        assert!(parse_key("f5").is_ok());
        assert!(parse_key("nonsense").is_err());
    }

    #[test]
    fn refuses_dangerous_shortcuts() {
        assert!(is_refused_chord("cmd+shift+q"));
        assert!(is_refused_chord("Command + Option + Escape"));
        assert!(!is_refused_chord("cmd+c"));
    }

    #[test]
    fn stop_flag_blocks_and_clears() {
        trigger_stop();
        assert!(is_stopped());
        clear_stop();
        assert!(!is_stopped());
    }

    #[test]
    fn scale_axis_stays_inside_display_bounds() {
        assert_eq!(scale_axis(0.0, 1920), 0);
        assert_eq!(scale_axis(1000.0, 1920), 1919);
        assert_eq!(scale_axis(1500.0, 1920), 1919);
        assert_eq!(scale_axis(-50.0, 1920), 0);
        assert_eq!(scale_axis(f64::NAN, 1920), 0);
    }

    #[test]
    fn ease_out_point_reaches_endpoints() {
        assert_eq!(ease_out_point((10, 20), (110, 220), 0.0), (10, 20));
        assert_eq!(ease_out_point((10, 20), (110, 220), 1.0), (110, 220));
        let mid = ease_out_point((0, 0), (100, 0), 0.5);
        assert!(mid.0 > 50 && mid.0 < 100);
    }

    #[test]
    fn resolves_click_counts() {
        assert_eq!(resolve_click_count(false, None), 1);
        assert_eq!(resolve_click_count(true, None), 2);
        assert_eq!(resolve_click_count(false, Some(3)), 3);
        assert_eq!(resolve_click_count(false, Some(9)), 3);
        assert_eq!(resolve_click_count(false, Some(0)), 1);
    }

    #[test]
    fn screen_to_grid_round_trips_every_pixel() {
        for extent in [1_i32, 2, 1440, 1920] {
            for coord in [0, extent / 4, extent / 2, extent.saturating_sub(1)] {
                let grid = screen_to_grid_axis(coord, extent);
                assert_eq!(scale_axis(grid, extent), coord);
            }
        }
        assert_eq!(screen_to_grid_axis(0, 1920), 0.0);
        assert_eq!(screen_to_grid_axis(1919, 1920), 1000.0);
        assert_eq!(screen_to_grid_axis(2500, 1920), 1000.0);
        assert_eq!(screen_to_grid_axis(-10, 1920), 0.0);
    }

    #[test]
    fn build_move_path_snaps_short_moves_and_deduplicates_long_moves() {
        assert_eq!(build_move_path((100, 100), (105, 104)), vec![(105, 104)]);
        let path = build_move_path((0, 0), (600, 400));
        assert!(path.len() >= 2);
        assert_eq!(path.last(), Some(&(600, 400)));
        assert_ne!(path.first(), Some(&(0, 0)));
        for pair in path.windows(2) {
            assert_ne!(pair[0], pair[1]);
        }
    }

    #[test]
    fn glide_path_starts_and_ends_on_its_endpoints_and_bends() {
        let path = GlidePath::new((100.0, 100.0), (700.0, 400.0));
        assert_eq!(path.point_at(0.0), (100.0, 100.0));
        let end = path.point_at(1.0);
        assert!((end.0 - 700.0).abs() < 1e-9 && (end.1 - 400.0).abs() < 1e-9);
        // The midpoint sits off the straight line: the arc bends.
        let mid = path.point_at(0.5);
        let on_line_y = 100.0 + (mid.0 - 100.0) * (300.0 / 600.0);
        assert!((mid.1 - on_line_y).abs() > 5.0);
        let duration = path.duration_ms();
        assert!((220..=480).contains(&duration));
        assert_eq!(path.points().last(), Some(&(700.0, 400.0)));
    }

    #[test]
    fn glide_path_skips_travel_for_tiny_moves() {
        let path = GlidePath::new((10.0, 10.0), (11.0, 11.0));
        assert_eq!(path.duration_ms(), 0);
        assert_eq!(path.points(), vec![(11.0, 11.0)]);
    }

    #[test]
    fn build_drag_path_always_ends_at_target() {
        let path = build_drag_path((10, 20), (310, 220));
        assert!(path.len() >= 2);
        assert_eq!(path.last(), Some(&(310, 220)));
        for pair in path.windows(2) {
            assert_ne!(pair[0], pair[1]);
        }
    }

    #[test]
    fn tolerance_check_respects_bounds() {
        assert!(is_within_tolerance((100, 200), (100, 200), 0));
        assert!(!is_within_tolerance((101, 200), (100, 200), 0));
        assert!(is_within_tolerance((101, 199), (100, 200), 1));
        assert!(!is_within_tolerance((102, 200), (100, 200), 1));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn f64_axis_scaling_round_trips_subpoint_coordinates() {
        for extent in [1440.0_f64, 1512.0, 1728.0, 1920.0] {
            for grid in [0.0_f64, 125.5, 500.0, 777.25, 1000.0] {
                let pt = scale_axis_f64(grid, extent);
                assert!(pt >= 0.0 && pt <= extent - 1.0);
                let back = screen_to_grid_axis_f64(pt, extent);
                assert!((back - grid).abs() < 1e-9);
            }
        }
        assert_eq!(scale_axis_f64(-10.0, 1512.0), 0.0);
        assert_eq!(scale_axis_f64(1500.0, 1512.0), 1511.0);
        assert_eq!(scale_axis_f64(f64::NAN, 1512.0), 0.0);
    }
}
