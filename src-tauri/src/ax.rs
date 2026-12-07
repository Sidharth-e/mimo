//! What the agent can know about the screen without looking at pixels: the frontmost app, its
//! focused window (size, minimized, fullscreen) and the controls inside it, read from the macOS
//! Accessibility tree. Every rect is in the agent's 0-1000 grid, so the model can click an
//! element's centre directly instead of estimating it from a screenshot.
//!
//! Elements hidden inside a scroll area (scrolled out of its viewport) are reported too, with the
//! direction to scroll, which lets the harness bring a target into view before clicking it.

use serde::Serialize;

#[derive(Clone, Copy, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GridRect {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiElement {
    pub role: String,
    pub label: String,
    pub rect: GridRect,
    /// Inside the window and its scroll area's viewport.
    pub visible: bool,
    /// For an element scrolled out of view: which way to scroll to reach it.
    pub scroll_hint: Option<&'static str>,
    /// Index into `UiSnapshot::scroll_areas` of the innermost scroll area holding it.
    pub scroll_area: Option<usize>,
    pub enabled: bool,
    pub focused: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub title: String,
    pub rect: GridRect,
    pub minimized: bool,
    pub fullscreen: bool,
    /// Share of the screen the window covers, 0-1.
    pub coverage: f64,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSnapshot {
    /// False when mimo lacks the Accessibility permission; everything else is then empty.
    pub trusted: bool,
    pub app: String,
    pub pid: i32,
    pub window: Option<WindowInfo>,
    /// Windows of the frontmost app that are minimized to the Dock.
    pub minimized_windows: u32,
    pub elements: Vec<UiElement>,
    pub scroll_areas: Vec<GridRect>,
    /// The walk hit its node or time budget, so some controls may be missing.
    pub truncated: bool,
}

#[cfg(target_os = "macos")]
pub use mac::{frontmost_app_name, read_window_text, snapshot, window_control};

#[cfg(not(target_os = "macos"))]
pub fn frontmost_app_name() -> Option<String> {
    None
}

#[cfg(not(target_os = "macos"))]
pub fn snapshot() -> UiSnapshot {
    UiSnapshot::default()
}

#[cfg(not(target_os = "macos"))]
pub fn read_window_text(_max_chars: usize) -> Result<WindowText, String> {
    Err("reading window text is only supported on macOS".into())
}

/// All readable text of the focused window, in document order, including what is scrolled out of
/// view: web pages expose their whole document to Accessibility, so a long list can be read in one
/// call instead of being scrolled through and read off screenshots.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowText {
    pub app: String,
    pub title: String,
    pub text: String,
    /// Hit the character, node or time budget: the text stops early.
    pub truncated: bool,
}

#[cfg(not(target_os = "macos"))]
pub fn window_control(
    _action: &str,
    _work_area: Option<(f64, f64, f64, f64)>,
) -> Result<String, String> {
    Err("window control is only supported on macOS".into())
}

/// Roles worth acting on. Static text and headings are kept separately, for finding things.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn is_interactive_role(role: &str) -> bool {
    matches!(
        role,
        "AXButton"
            | "AXLink"
            | "AXTextField"
            | "AXTextArea"
            | "AXSearchField"
            | "AXCheckBox"
            | "AXRadioButton"
            | "AXPopUpButton"
            | "AXComboBox"
            | "AXMenuButton"
            | "AXMenuItem"
            | "AXSlider"
            | "AXIncrementor"
            | "AXDisclosureTriangle"
            | "AXTab"
            | "AXCell"
    )
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn is_text_role(role: &str) -> bool {
    matches!(role, "AXStaticText" | "AXHeading")
}

/// Roles whose children are never worth walking (text runs, image internals).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn is_leaf_role(role: &str) -> bool {
    matches!(
        role,
        "AXStaticText"
            | "AXImage"
            | "AXTextField"
            | "AXSearchField"
            | "AXSlider"
            | "AXIncrementor"
            | "AXMenuBar"
    )
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn clean_label(raw: &str) -> String {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(80).collect()
}

/// Rect in screen points, origin top-left.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
struct PtRect {
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
impl PtRect {
    fn intersect(&self, other: &PtRect) -> PtRect {
        PtRect {
            x0: self.x0.max(other.x0),
            y0: self.y0.max(other.y0),
            x1: self.x1.min(other.x1),
            y1: self.y1.min(other.y1),
        }
    }

    fn area(&self) -> f64 {
        (self.x1 - self.x0).max(0.0) * (self.y1 - self.y0).max(0.0)
    }

    fn center(&self) -> (f64, f64) {
        ((self.x0 + self.x1) / 2.0, (self.y0 + self.y1) / 2.0)
    }

    fn contains(&self, (x, y): (f64, f64)) -> bool {
        x >= self.x0 && x <= self.x1 && y >= self.y0 && y <= self.y1
    }

    /// Which way to scroll `self` (a viewport) to reach `point`.
    fn scroll_toward(&self, (x, y): (f64, f64)) -> Option<&'static str> {
        if y > self.y1 {
            Some("down")
        } else if y < self.y0 {
            Some("up")
        } else if x > self.x1 {
            Some("right")
        } else if x < self.x0 {
            Some("left")
        } else {
            None
        }
    }

    fn to_grid(self, screen: &PtRect) -> GridRect {
        let w = (screen.x1 - screen.x0 - 1.0).max(1.0);
        let h = (screen.y1 - screen.y0 - 1.0).max(1.0);
        let gx = |x: f64| {
            (((x - screen.x0) / w) * 1000.0)
                .round()
                .clamp(-2000.0, 3000.0)
        };
        let gy = |y: f64| {
            (((y - screen.y0) / h) * 1000.0)
                .round()
                .clamp(-2000.0, 3000.0)
        };
        GridRect {
            x0: gx(self.x0),
            y0: gy(self.y0),
            x1: gx(self.x1),
            y1: gy(self.y1),
        }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::collections::HashSet;
    use std::ffi::c_void;
    use std::sync::{Mutex, OnceLock};
    use std::time::{Duration, Instant};

    use super::{
        GridRect, PtRect, UiElement, UiSnapshot, WindowInfo, clean_label, is_interactive_role,
        is_leaf_role, is_text_role,
    };

    type CFTypeRef = *const c_void;

    const UTF8: u32 = 0x0800_0100;
    const AX_VALUE_CGPOINT: u32 = 1;
    const AX_VALUE_CGSIZE: u32 = 2;
    const AX_SUCCESS: i32 = 0;

    const NODE_BUDGET: usize = 2500;
    const TIME_BUDGET: Duration = Duration::from_millis(700);
    const MAX_DEPTH: usize = 40;
    const MAX_ELEMENTS: usize = 400;
    const MESSAGING_TIMEOUT_S: f32 = 0.35;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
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

    #[link(name = "ApplicationServices", kind = "framework")]
    unsafe extern "C" {
        fn AXIsProcessTrusted() -> u8;
        fn AXUIElementCreateSystemWide() -> CFTypeRef;
        fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
        fn AXUIElementCopyAttributeValue(
            el: CFTypeRef,
            attr: CFTypeRef,
            value: *mut CFTypeRef,
        ) -> i32;
        fn AXUIElementCopyMultipleAttributeValues(
            el: CFTypeRef,
            attrs: CFTypeRef,
            options: u32,
            values: *mut CFTypeRef,
        ) -> i32;
        fn AXUIElementSetAttributeValue(el: CFTypeRef, attr: CFTypeRef, value: CFTypeRef) -> i32;
        fn AXUIElementPerformAction(el: CFTypeRef, action: CFTypeRef) -> i32;
        fn AXUIElementGetPid(el: CFTypeRef, pid: *mut i32) -> i32;
        fn AXUIElementSetMessagingTimeout(el: CFTypeRef, timeout: f32) -> i32;
        fn AXValueCreate(the_type: u32, value_ptr: *const c_void) -> CFTypeRef;
        fn AXValueGetValue(value: CFTypeRef, the_type: u32, value_ptr: *mut c_void) -> u8;
        fn AXValueGetTypeID() -> usize;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        static kCFBooleanTrue: CFTypeRef;
        static kCFBooleanFalse: CFTypeRef;
        static kCFTypeArrayCallBacks: c_void;
        fn CFRelease(cf: *mut c_void);
        fn CFRetain(cf: CFTypeRef) -> CFTypeRef;
        fn CFGetTypeID(cf: CFTypeRef) -> usize;
        fn CFStringGetTypeID() -> usize;
        fn CFArrayGetTypeID() -> usize;
        fn CFBooleanGetTypeID() -> usize;
        fn CFBooleanGetValue(b: CFTypeRef) -> u8;
        fn CFStringCreateWithBytes(
            alloc: CFTypeRef,
            bytes: *const u8,
            len: isize,
            encoding: u32,
            external: u8,
        ) -> CFTypeRef;
        fn CFStringGetLength(s: CFTypeRef) -> isize;
        fn CFStringGetMaximumSizeForEncoding(len: isize, encoding: u32) -> isize;
        fn CFStringGetCString(s: CFTypeRef, buf: *mut i8, size: isize, encoding: u32) -> u8;
        fn CFArrayCreate(
            alloc: CFTypeRef,
            values: *const CFTypeRef,
            count: isize,
            callbacks: *const c_void,
        ) -> CFTypeRef;
        fn CFArrayGetCount(a: CFTypeRef) -> isize;
        fn CFArrayGetValueAtIndex(a: CFTypeRef, i: isize) -> CFTypeRef;
        fn CFDictionaryGetValue(dict: CFTypeRef, key: CFTypeRef) -> CFTypeRef;
        fn CFNumberGetValue(number: CFTypeRef, kind: isize, out: *mut c_void) -> u8;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGMainDisplayID() -> u32;
        fn CGDisplayBounds(display: u32) -> CGRect;
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> CFTypeRef;
    }

    /// An owned (+1) CoreFoundation reference.
    struct Cf(CFTypeRef);

    impl Cf {
        fn owned(ptr: CFTypeRef) -> Option<Cf> {
            (!ptr.is_null()).then_some(Cf(ptr))
        }

        fn retained(ptr: CFTypeRef) -> Option<Cf> {
            (!ptr.is_null()).then(|| Cf(unsafe { CFRetain(ptr) }))
        }

        fn ptr(&self) -> CFTypeRef {
            self.0
        }
    }

    impl Drop for Cf {
        fn drop(&mut self) {
            unsafe { CFRelease(self.0.cast_mut()) };
        }
    }

    // AX elements are plain IPC handles; the walk runs on one thread at a time.
    unsafe impl Send for Cf {}

    fn cfstr(s: &str) -> Cf {
        Cf(unsafe {
            CFStringCreateWithBytes(std::ptr::null(), s.as_ptr(), s.len() as isize, UTF8, 0)
        })
    }

    fn string_of(value: CFTypeRef) -> Option<String> {
        unsafe {
            if value.is_null() || CFGetTypeID(value) != CFStringGetTypeID() {
                return None;
            }
            let len = CFStringGetLength(value);
            let cap = CFStringGetMaximumSizeForEncoding(len, UTF8) + 1;
            let mut buf = vec![0i8; cap.max(1) as usize];
            if CFStringGetCString(value, buf.as_mut_ptr(), cap, UTF8) == 0 {
                return None;
            }
            let bytes: Vec<u8> = buf
                .iter()
                .take_while(|&&b| b != 0)
                .map(|&b| b as u8)
                .collect();
            Some(String::from_utf8_lossy(&bytes).into_owned())
        }
    }

    fn bool_of(value: CFTypeRef) -> Option<bool> {
        unsafe {
            (!value.is_null() && CFGetTypeID(value) == CFBooleanGetTypeID())
                .then(|| CFBooleanGetValue(value) != 0)
        }
    }

    fn ax_value<T: Default>(value: CFTypeRef, kind: u32) -> Option<T> {
        unsafe {
            if value.is_null() || CFGetTypeID(value) != AXValueGetTypeID() {
                return None;
            }
            let mut out = T::default();
            (AXValueGetValue(value, kind, (&mut out as *mut T).cast()) != 0).then_some(out)
        }
    }

    fn array_items(value: CFTypeRef) -> Vec<Cf> {
        unsafe {
            if value.is_null() || CFGetTypeID(value) != CFArrayGetTypeID() {
                return Vec::new();
            }
            (0..CFArrayGetCount(value))
                .filter_map(|i| Cf::retained(CFArrayGetValueAtIndex(value, i)))
                .collect()
        }
    }

    fn copy_attr(el: &Cf, name: &str) -> Option<Cf> {
        let attr = cfstr(name);
        let mut out: CFTypeRef = std::ptr::null();
        let err = unsafe { AXUIElementCopyAttributeValue(el.ptr(), attr.ptr(), &mut out) };
        if err == AX_SUCCESS {
            Cf::owned(out)
        } else {
            None
        }
    }

    fn set_attr(el: &Cf, name: &str, value: CFTypeRef) -> bool {
        let attr = cfstr(name);
        unsafe { AXUIElementSetAttributeValue(el.ptr(), attr.ptr(), value) == AX_SUCCESS }
    }

    fn perform(el: &Cf, action: &str) -> bool {
        let action = cfstr(action);
        unsafe { AXUIElementPerformAction(el.ptr(), action.ptr()) == AX_SUCCESS }
    }

    fn frame_of(pos: CFTypeRef, size: CFTypeRef) -> Option<PtRect> {
        let p: CGPoint = ax_value(pos, AX_VALUE_CGPOINT)?;
        let s: CGSize = ax_value(size, AX_VALUE_CGSIZE)?;
        Some(PtRect {
            x0: p.x,
            y0: p.y,
            x1: p.x + s.width,
            y1: p.y + s.height,
        })
    }

    fn element_frame(el: &Cf) -> Option<PtRect> {
        let pos = copy_attr(el, "AXPosition")?;
        let size = copy_attr(el, "AXSize")?;
        frame_of(pos.ptr(), size.ptr())
    }

    fn screen_rect() -> PtRect {
        let b = unsafe { CGDisplayBounds(CGMainDisplayID()) };
        PtRect {
            x0: b.origin.x,
            y0: b.origin.y,
            x1: b.origin.x + b.size.width,
            y1: b.origin.y + b.size.height,
        }
    }

    /// Chromium and Electron build their accessibility tree only when asked; once per process.
    fn enable_manual_accessibility(app: &Cf, pid: i32) {
        static ENABLED: OnceLock<Mutex<HashSet<i32>>> = OnceLock::new();
        let set = ENABLED.get_or_init(|| Mutex::new(HashSet::new()));
        let Ok(mut set) = set.lock() else { return };
        if set.insert(pid) {
            set_attr(app, "AXManualAccessibility", unsafe { kCFBooleanTrue });
        }
    }

    /// The pid owning the frontmost normal (layer 0) on-screen window, skipping mimo's own.
    fn front_window_pid() -> Option<i32> {
        const ON_SCREEN_ONLY: u32 = 1;
        const EXCLUDE_DESKTOP: u32 = 16;
        const SINT32: isize = 3;
        let list =
            Cf::owned(unsafe { CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | EXCLUDE_DESKTOP, 0) })?;
        let (layer_key, pid_key) = (cfstr("kCGWindowLayer"), cfstr("kCGWindowOwnerPID"));
        let own = std::process::id() as i32;
        let number = |dict: CFTypeRef, key: &Cf| -> Option<i32> {
            let value = unsafe { CFDictionaryGetValue(dict, key.ptr()) };
            let mut out = 0i32;
            (!value.is_null()
                && unsafe { CFNumberGetValue(value, SINT32, (&mut out as *mut i32).cast()) } != 0)
                .then_some(out)
        };
        let count = unsafe { CFArrayGetCount(list.ptr()) };
        (0..count).find_map(|i| {
            let dict = unsafe { CFArrayGetValueAtIndex(list.ptr(), i) };
            let pid = number(dict, &pid_key)?;
            (number(dict, &layer_key) == Some(0) && pid != own).then_some(pid)
        })
    }

    /// The app the user is working in, as `(app element, pid)`, skipping mimo's own overlay. The
    /// system-wide "focused application" is asked first; it fails now and then (`CannotComplete`),
    /// so the owner of the frontmost window is the fallback.
    fn frontmost_app() -> Option<(Cf, i32)> {
        let own = std::process::id() as i32;
        let from_ax = Cf::owned(unsafe { AXUIElementCreateSystemWide() }).and_then(|system| {
            unsafe { AXUIElementSetMessagingTimeout(system.ptr(), MESSAGING_TIMEOUT_S) };
            let app = copy_attr(&system, "AXFocusedApplication")?;
            let mut pid = 0;
            unsafe { AXUIElementGetPid(app.ptr(), &mut pid) };
            (pid > 0 && pid != own).then_some((app, pid))
        });
        let (app, pid) = from_ax.or_else(|| {
            let pid = front_window_pid()?;
            Some((
                Cf::owned(unsafe { AXUIElementCreateApplication(pid) })?,
                pid,
            ))
        })?;
        unsafe { AXUIElementSetMessagingTimeout(app.ptr(), MESSAGING_TIMEOUT_S) };
        Some((app, pid))
    }

    /// The frontmost app other than mimo itself, by its Accessibility title (e.g. "Google Chrome").
    pub fn frontmost_app_name() -> Option<String> {
        let (app, _pid) = frontmost_app()?;
        copy_attr(&app, "AXTitle").and_then(|t| string_of(t.ptr()))
    }

    fn focused_window(app: &Cf) -> Option<Cf> {
        copy_attr(app, "AXFocusedWindow")
            .or_else(|| copy_attr(app, "AXMainWindow"))
            .or_else(|| {
                let windows = copy_attr(app, "AXWindows")?;
                array_items(windows.ptr()).into_iter().find(|w| {
                    copy_attr(w, "AXMinimized").and_then(|v| bool_of(v.ptr())) != Some(true)
                })
            })
    }

    fn app_windows(app: &Cf) -> Vec<Cf> {
        copy_attr(app, "AXWindows")
            .map(|w| array_items(w.ptr()))
            .unwrap_or_default()
    }

    const NODE_ATTRS: [&str; 10] = [
        "AXRole",
        "AXChildren",
        "AXPosition",
        "AXSize",
        "AXTitle",
        "AXDescription",
        "AXValue",
        "AXPlaceholderValue",
        "AXEnabled",
        "AXFocused",
    ];

    struct Walker {
        attrs: Cf,
        screen: PtRect,
        deadline: Instant,
        visited: usize,
        truncated: bool,
        elements: Vec<UiElement>,
        scroll_areas: Vec<PtRect>,
    }

    impl Walker {
        fn new(screen: PtRect) -> Walker {
            let names: Vec<Cf> = NODE_ATTRS.iter().map(|n| cfstr(n)).collect();
            let ptrs: Vec<CFTypeRef> = names.iter().map(Cf::ptr).collect();
            let attrs = Cf(unsafe {
                CFArrayCreate(
                    std::ptr::null(),
                    ptrs.as_ptr(),
                    ptrs.len() as isize,
                    std::ptr::addr_of!(kCFTypeArrayCallBacks),
                )
            });
            Walker {
                attrs,
                screen,
                deadline: Instant::now() + TIME_BUDGET,
                visited: 0,
                truncated: false,
                elements: Vec::new(),
                scroll_areas: Vec::new(),
            }
        }

        fn walk(&mut self, el: &Cf, depth: usize, clip: PtRect, area: Option<usize>) {
            if self.visited >= NODE_BUDGET || Instant::now() >= self.deadline {
                self.truncated = true;
                return;
            }
            self.visited += 1;

            let mut raw: CFTypeRef = std::ptr::null();
            let err = unsafe {
                AXUIElementCopyMultipleAttributeValues(el.ptr(), self.attrs.ptr(), 0, &mut raw)
            };
            let Some(values) = (err == AX_SUCCESS).then(|| Cf::owned(raw)).flatten() else {
                return;
            };
            let get = |i: usize| unsafe {
                if CFArrayGetCount(values.ptr()) as usize > i {
                    CFArrayGetValueAtIndex(values.ptr(), i as isize)
                } else {
                    std::ptr::null()
                }
            };

            let role = string_of(get(0)).unwrap_or_default();
            let frame = frame_of(get(2), get(3));

            let (mut clip, mut area) = (clip, area);
            if role == "AXScrollArea"
                && let Some(f) = frame
            {
                clip = clip.intersect(&f);
                if clip.area() > 0.0 {
                    self.scroll_areas.push(clip);
                    area = Some(self.scroll_areas.len() - 1);
                }
            }

            let interactive = is_interactive_role(&role);
            if (interactive || is_text_role(&role))
                && self.elements.len() < MAX_ELEMENTS
                && let Some(f) = frame.filter(|f| f.area() > 4.0)
            {
                {
                    let label = [get(4), get(5), get(6), get(7)]
                        .into_iter()
                        .filter_map(string_of)
                        .map(|s| clean_label(&s))
                        .find(|s| !s.is_empty())
                        .unwrap_or_default();
                    let center = f.center();
                    let visible = clip.contains(center) && self.screen.contains(center);
                    let scroll_hint = if visible {
                        None
                    } else {
                        area.and_then(|_| clip.scroll_toward(center))
                    };
                    // Text without words is noise; hidden things are only useful when scrolling
                    // can reach them.
                    let keep =
                        (interactive || !label.is_empty()) && (visible || scroll_hint.is_some());
                    if keep {
                        self.elements.push(UiElement {
                            role: role.trim_start_matches("AX").to_string(),
                            label,
                            rect: f.to_grid(&self.screen),
                            visible,
                            scroll_hint,
                            scroll_area: area,
                            enabled: bool_of(get(8)).unwrap_or(true),
                            focused: bool_of(get(9)).unwrap_or(false),
                        });
                    }
                }
            }

            if depth >= MAX_DEPTH || is_leaf_role(&role) {
                return;
            }
            // Far outside the viewport (more than two screens): not worth the IPC.
            if let Some(f) = frame {
                let h = self.screen.y1 - self.screen.y0;
                if f.y0 > clip.y1 + 2.0 * h || f.y1 < clip.y0 - 2.0 * h {
                    return;
                }
            }
            for child in array_items(get(1)) {
                self.walk(&child, depth + 1, clip, area);
            }
        }
    }

    pub fn snapshot() -> UiSnapshot {
        if unsafe { AXIsProcessTrusted() } == 0 {
            return UiSnapshot::default();
        }
        let mut snap = UiSnapshot {
            trusted: true,
            ..UiSnapshot::default()
        };
        let Some((app, pid)) = frontmost_app() else {
            return snap;
        };
        enable_manual_accessibility(&app, pid);
        snap.pid = pid;
        snap.app = copy_attr(&app, "AXTitle")
            .and_then(|t| string_of(t.ptr()))
            .unwrap_or_default();

        let screen = screen_rect();
        snap.minimized_windows = app_windows(&app)
            .iter()
            .filter(|w| copy_attr(w, "AXMinimized").and_then(|v| bool_of(v.ptr())) == Some(true))
            .count() as u32;

        let Some(window) = focused_window(&app) else {
            return snap;
        };
        let minimized = copy_attr(&window, "AXMinimized")
            .and_then(|v| bool_of(v.ptr()))
            .unwrap_or(false);
        let frame = element_frame(&window);
        if let Some(frame) = frame {
            snap.window = Some(WindowInfo {
                title: copy_attr(&window, "AXTitle")
                    .and_then(|t| string_of(t.ptr()))
                    .map(|t| clean_label(&t))
                    .unwrap_or_default(),
                rect: frame.to_grid(&screen),
                minimized,
                fullscreen: copy_attr(&window, "AXFullScreen")
                    .and_then(|v| bool_of(v.ptr()))
                    .unwrap_or(false),
                coverage: (frame.intersect(&screen).area() / screen.area().max(1.0))
                    .clamp(0.0, 1.0),
            });
        }
        if minimized {
            return snap;
        }

        let mut walker = Walker::new(screen);
        let clip = frame.map(|f| f.intersect(&screen)).unwrap_or(screen);
        walker.walk(&window, 0, clip, None);
        snap.truncated = walker.truncated;
        snap.elements = walker.elements;
        snap.scroll_areas = walker
            .scroll_areas
            .iter()
            .map(|r| r.to_grid(&screen))
            .collect::<Vec<GridRect>>();
        snap
    }

    const TEXT_NODE_BUDGET: usize = 30_000;
    const TEXT_TIME_BUDGET: Duration = Duration::from_secs(4);
    const TEXT_ATTRS: [&str; 4] = ["AXRole", "AXChildren", "AXValue", "AXTitle"];

    struct TextWalker {
        attrs: Cf,
        deadline: Instant,
        visited: usize,
        max_chars: usize,
        out: String,
        truncated: bool,
    }

    impl TextWalker {
        fn push_line(&mut self, line: &str) {
            let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
            if line.is_empty() {
                return;
            }
            if self.out.len() + line.len() + 1 > self.max_chars {
                self.truncated = true;
                return;
            }
            self.out.push_str(&line);
            self.out.push('\n');
        }

        fn walk(&mut self, el: &Cf, depth: usize) {
            if self.truncated {
                return;
            }
            if self.visited >= TEXT_NODE_BUDGET || Instant::now() >= self.deadline {
                self.truncated = true;
                return;
            }
            self.visited += 1;
            let mut raw: CFTypeRef = std::ptr::null();
            let err = unsafe {
                AXUIElementCopyMultipleAttributeValues(el.ptr(), self.attrs.ptr(), 0, &mut raw)
            };
            let Some(values) = (err == AX_SUCCESS).then(|| Cf::owned(raw)).flatten() else {
                return;
            };
            let get = |i: usize| unsafe {
                if CFArrayGetCount(values.ptr()) as usize > i {
                    CFArrayGetValueAtIndex(values.ptr(), i as isize)
                } else {
                    std::ptr::null()
                }
            };
            let role = string_of(get(0)).unwrap_or_default();
            match role.as_str() {
                // Text runs carry their words in AXValue and have nothing below them.
                "AXStaticText" => {
                    if let Some(text) = string_of(get(2)) {
                        self.push_line(&text);
                    }
                    return;
                }
                "AXTextArea" | "AXTextField" => {
                    if let Some(text) = string_of(get(2)) {
                        self.push_line(&text);
                    }
                    return;
                }
                "AXImage" | "AXMenuBar" => return,
                _ => {}
            }
            if depth >= MAX_DEPTH {
                return;
            }
            for child in array_items(get(1)) {
                self.walk(&child, depth + 1);
            }
        }
    }

    pub fn read_window_text(max_chars: usize) -> Result<super::WindowText, String> {
        if unsafe { AXIsProcessTrusted() } == 0 {
            return Err("mimo needs the Accessibility permission to read window text".into());
        }
        let (app, pid) = frontmost_app().ok_or("no frontmost app found")?;
        enable_manual_accessibility(&app, pid);
        let window = focused_window(&app).ok_or("the frontmost app has no open window")?;
        let names: Vec<Cf> = TEXT_ATTRS.iter().map(|n| cfstr(n)).collect();
        let ptrs: Vec<CFTypeRef> = names.iter().map(Cf::ptr).collect();
        let attrs = Cf(unsafe {
            CFArrayCreate(
                std::ptr::null(),
                ptrs.as_ptr(),
                ptrs.len() as isize,
                std::ptr::addr_of!(kCFTypeArrayCallBacks),
            )
        });
        let mut walker = TextWalker {
            attrs,
            deadline: Instant::now() + TEXT_TIME_BUDGET,
            visited: 0,
            max_chars,
            out: String::new(),
            truncated: false,
        };
        walker.walk(&window, 0);
        Ok(super::WindowText {
            app: copy_attr(&app, "AXTitle")
                .and_then(|t| string_of(t.ptr()))
                .unwrap_or_default(),
            title: copy_attr(&window, "AXTitle")
                .and_then(|t| string_of(t.ptr()))
                .unwrap_or_default(),
            text: walker.out,
            truncated: walker.truncated,
        })
    }

    fn set_frame(window: &Cf, x: f64, y: f64, w: f64, h: f64) {
        let point = CGPoint { x, y };
        let size = CGSize {
            width: w,
            height: h,
        };
        unsafe {
            let p = Cf(AXValueCreate(
                AX_VALUE_CGPOINT,
                (&point as *const CGPoint).cast(),
            ));
            let s = Cf(AXValueCreate(
                AX_VALUE_CGSIZE,
                (&size as *const CGSize).cast(),
            ));
            // Position, size, position: apps clamp a size that would cross the screen edge.
            set_attr(window, "AXPosition", p.ptr());
            set_attr(window, "AXSize", s.ptr());
            set_attr(window, "AXPosition", p.ptr());
        }
    }

    fn bring_forward(app: &Cf, window: &Cf) {
        perform(window, "AXRaise");
        set_attr(app, "AXFrontmost", unsafe { kCFBooleanTrue });
        set_attr(window, "AXMain", unsafe { kCFBooleanTrue });
    }

    /// `maximize` fills the work area (menu bar and Dock excluded), `restore` brings back a window
    /// minimized to the Dock, `focus` raises the frontmost app's window. `work_area` is
    /// `(x, y, width, height)` in points.
    pub fn window_control(
        action: &str,
        work_area: Option<(f64, f64, f64, f64)>,
    ) -> Result<String, String> {
        if unsafe { AXIsProcessTrusted() } == 0 {
            return Err("mimo needs the Accessibility permission to manage windows".into());
        }
        let (app, _pid) = frontmost_app().ok_or("no frontmost app found")?;
        let name = copy_attr(&app, "AXTitle")
            .and_then(|t| string_of(t.ptr()))
            .unwrap_or_else(|| "the app".into());
        match action {
            "restore" => {
                let window = app_windows(&app)
                    .into_iter()
                    .find(|w| {
                        copy_attr(w, "AXMinimized").and_then(|v| bool_of(v.ptr())) == Some(true)
                    })
                    .ok_or_else(|| format!("{name} has no minimized window"))?;
                set_attr(&window, "AXMinimized", unsafe { kCFBooleanFalse });
                bring_forward(&app, &window);
                Ok(format!("restored a minimized {name} window"))
            }
            "focus" => {
                let window = focused_window(&app).ok_or_else(|| format!("{name} has no window"))?;
                bring_forward(&app, &window);
                Ok(format!("focused {name}"))
            }
            "maximize" => {
                let window = focused_window(&app).ok_or_else(|| format!("{name} has no window"))?;
                if copy_attr(&window, "AXFullScreen").and_then(|v| bool_of(v.ptr())) == Some(true) {
                    return Ok(format!("{name} is already fullscreen"));
                }
                if copy_attr(&window, "AXMinimized").and_then(|v| bool_of(v.ptr())) == Some(true) {
                    set_attr(&window, "AXMinimized", unsafe { kCFBooleanFalse });
                }
                let screen = screen_rect();
                let (x, y, w, h) = work_area.unwrap_or((
                    screen.x0,
                    screen.y0 + 25.0,
                    screen.x1 - screen.x0,
                    screen.y1 - screen.y0 - 25.0,
                ));
                set_frame(&window, x, y, w, h);
                bring_forward(&app, &window);
                std::thread::sleep(Duration::from_millis(120));
                let after = element_frame(&window)
                    .map(|f| f.intersect(&screen).area() / screen.area().max(1.0));
                match after {
                    Some(c) if c < 0.5 => Ok(format!(
                        "{name} did not resize (it may have a fixed size); it covers {:.0}% of the screen",
                        c * 100.0
                    )),
                    Some(c) => Ok(format!(
                        "maximized {name}; it now covers {:.0}% of the screen",
                        c * 100.0
                    )),
                    None => Ok(format!("asked {name} to maximize")),
                }
            }
            other => Err(format!("unknown window action: {other}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scroll_direction_points_toward_hidden_content() {
        let viewport = PtRect {
            x0: 0.0,
            y0: 100.0,
            x1: 500.0,
            y1: 600.0,
        };
        assert_eq!(viewport.scroll_toward((250.0, 900.0)), Some("down"));
        assert_eq!(viewport.scroll_toward((250.0, 20.0)), Some("up"));
        assert_eq!(viewport.scroll_toward((800.0, 300.0)), Some("right"));
        assert_eq!(viewport.scroll_toward((250.0, 300.0)), None);
    }

    #[test]
    fn rects_map_to_the_grid() {
        let screen = PtRect {
            x0: 0.0,
            y0: 0.0,
            x1: 1001.0,
            y1: 501.0,
        };
        let r = PtRect {
            x0: 100.0,
            y0: 50.0,
            x1: 200.0,
            y1: 250.0,
        }
        .to_grid(&screen);
        assert_eq!(
            r,
            GridRect {
                x0: 100.0,
                y0: 100.0,
                x1: 200.0,
                y1: 500.0
            }
        );
    }

    #[test]
    fn labels_are_collapsed_and_capped() {
        assert_eq!(clean_label("  Save \n  draft "), "Save draft");
        assert_eq!(clean_label(&"a".repeat(200)).len(), 80);
    }
}

#[cfg(all(test, target_os = "macos"))]
mod probe {
    #[test]
    #[ignore = "live probe; needs the Accessibility permission"]
    fn probe_snapshot() {
        let _ = super::snapshot();
        std::thread::sleep(std::time::Duration::from_millis(1500));
        let t = std::time::Instant::now();
        let snap = super::snapshot();
        eprintln!(
            "PROBE {}ms trusted={} app={} window={:?} elements={} scroll_areas={} truncated={}",
            t.elapsed().as_millis(),
            snap.trusted,
            snap.app,
            snap.window,
            snap.elements.len(),
            snap.scroll_areas.len(),
            snap.truncated
        );
        for e in snap
            .elements
            .iter()
            .filter(|e| e.role != "StaticText")
            .take(15)
        {
            eprintln!("  {:?}", e);
        }
        for e in snap.elements.iter().filter(|e| !e.visible).take(5) {
            eprintln!("  {:?}", e);
        }
    }
}
