use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

use enigo::{Axis, Button, Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use serde::Deserialize;

const GRID: f64 = 1000.0;
const MAX_TEXT_CHARS: usize = 2000;
const MAX_SCROLL: i32 = 50;
const MAX_APP_NAME_CHARS: usize = 64;
const STOP_COOLDOWN: Duration = Duration::from_secs(6);

static STOPPED_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    Click {
        x: f64,
        y: f64,
        #[serde(default)]
        button: ClickButton,
        #[serde(default)]
        double: bool,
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
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum ClickButton {
    #[default]
    Left,
    Right,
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

impl From<ClickButton> for Button {
    fn from(value: ClickButton) -> Self {
        match value {
            ClickButton::Left => Button::Left,
            ClickButton::Right => Button::Right,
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

fn new_enigo_silent() -> Result<Enigo, String> {
    Enigo::new(&Settings {
        open_prompt_to_get_permissions: false,
        ..Settings::default()
    })
    .map_err(|error| error.to_string())
}

fn grid_to_screen(enigo: &Enigo, x: f64, y: f64) -> Result<(i32, i32), String> {
    let (width, height) = enigo.main_display().map_err(|error| error.to_string())?;
    let scale = |value: f64, extent: i32| {
        ((value.clamp(0.0, GRID) / GRID) * f64::from(extent)).round() as i32
    };
    Ok((scale(x, width), scale(y, height)))
}

pub fn cursor_grid_position() -> Option<(f64, f64)> {
    let enigo = new_enigo_silent().ok()?;
    let (x, y) = enigo.location().ok()?;
    let (width, height) = enigo.main_display().ok()?;
    if width <= 0 || height <= 0 {
        return None;
    }
    Some((
        (f64::from(x) / f64::from(width) * GRID).clamp(0.0, GRID),
        (f64::from(y) / f64::from(height) * GRID).clamp(0.0, GRID),
    ))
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
        std::thread::sleep(Duration::from_millis(25));
    }
    let press_res = enigo
        .key(last, Direction::Press)
        .map_err(|error| error.to_string());
    std::thread::sleep(Duration::from_millis(35));
    let release_res = enigo
        .key(last, Direction::Release)
        .map_err(|error| error.to_string());
    if !keys.is_empty() {
        std::thread::sleep(Duration::from_millis(25));
    }
    for modifier in keys.iter().rev() {
        let _ = enigo.key(*modifier, Direction::Release);
    }
    std::thread::sleep(Duration::from_millis(45));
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

pub fn perform(action: Action) -> Result<(), String> {
    ensure_not_stopped()?;

    match action {
        Action::OpenUrl { url } => open_url(&url),
        Action::OpenApp { name } => open_app(&name),
        Action::Click {
            x,
            y,
            button,
            double,
        } => {
            let mut enigo = new_enigo()?;
            let (sx, sy) = grid_to_screen(&enigo, x, y)?;
            enigo
                .move_mouse(sx, sy, Coordinate::Abs)
                .map_err(|error| error.to_string())?;
            std::thread::sleep(Duration::from_millis(60));
            let clicks = if double { 2 } else { 1 };
            let btn: Button = button.into();
            for index in 0..clicks {
                enigo
                    .button(btn, Direction::Press)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(Duration::from_millis(45));
                enigo
                    .button(btn, Direction::Release)
                    .map_err(|error| error.to_string())?;
                if index + 1 < clicks {
                    std::thread::sleep(Duration::from_millis(75));
                }
            }
            std::thread::sleep(Duration::from_millis(60));
            Ok(())
        }
        Action::Drag {
            from_x,
            from_y,
            to_x,
            to_y,
        } => {
            let mut enigo = new_enigo()?;
            let saved = enigo.location().ok();
            let (sx, sy) = grid_to_screen(&enigo, from_x, from_y)?;
            let (ex, ey) = grid_to_screen(&enigo, to_x, to_y)?;
            enigo
                .move_mouse(sx, sy, Coordinate::Abs)
                .map_err(|error| error.to_string())?;
            std::thread::sleep(Duration::from_millis(50));
            enigo
                .button(Button::Left, Direction::Press)
                .map_err(|error| error.to_string())?;
            std::thread::sleep(Duration::from_millis(35));
            let steps = 12;
            for step in 1..=steps {
                if is_stopped() {
                    let _ = enigo.button(Button::Left, Direction::Release);
                    if let Some((rx, ry)) = saved {
                        let _ = enigo.move_mouse(rx, ry, Coordinate::Abs);
                    }
                    return Err("computer control was stopped by the user".into());
                }
                let ix = sx + (ex - sx) * step / steps;
                let iy = sy + (ey - sy) * step / steps;
                let _ = enigo.move_mouse(ix, iy, Coordinate::Abs);
                std::thread::sleep(Duration::from_millis(16));
            }
            std::thread::sleep(Duration::from_millis(50));
            let release_res = enigo
                .button(Button::Left, Direction::Release)
                .map_err(|error| error.to_string());
            std::thread::sleep(Duration::from_millis(60));
            release_res
        }
        Action::TypeText { text, press_return } => {
            if text.chars().count() > MAX_TEXT_CHARS {
                return Err("text is too long".into());
            }
            let mut enigo = new_enigo()?;
            enigo.text(&text).map_err(|error| error.to_string())?;
            std::thread::sleep(Duration::from_millis(50));
            if press_return {
                enigo
                    .key(Key::Return, Direction::Press)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(Duration::from_millis(35));
                enigo
                    .key(Key::Return, Direction::Release)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(Duration::from_millis(45));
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
                let (sx, sy) = grid_to_screen(&enigo, gx, gy)?;
                enigo
                    .move_mouse(sx, sy, Coordinate::Abs)
                    .map_err(|error| error.to_string())?;
                std::thread::sleep(Duration::from_millis(50));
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
            std::thread::sleep(Duration::from_millis(50));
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
}
