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

fn grid_to_screen(enigo: &Enigo, x: f64, y: f64) -> Result<(i32, i32), String> {
    let (width, height) = enigo.main_display().map_err(|error| error.to_string())?;
    let scale = |value: f64, extent: i32| {
        ((value.clamp(0.0, GRID) / GRID) * f64::from(extent)).round() as i32
    };
    Ok((scale(x, width), scale(y, height)))
}

pub fn cursor_grid_position() -> Option<(f64, f64)> {
    let enigo = new_enigo().ok()?;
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
        single if single.chars().count() == 1 => {
            Key::Unicode(single.chars().next().unwrap_or(' '))
        }
        other => return Err(format!("unsupported key: {other}")),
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
    let result = enigo
        .key(last, Direction::Click)
        .map_err(|error| error.to_string());
    for modifier in keys.iter().rev() {
        let _ = enigo.key(*modifier, Direction::Release);
    }
    result
}

fn is_safe_app_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().count() <= MAX_APP_NAME_CHARS
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '.' | '-' | '_'))
}

fn open_url(url: &str) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only http(s) urls can be opened".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn open_app(name: &str) -> Result<(), String> {
    if !is_safe_app_name(name) {
        return Err("invalid application name".into());
    }
    let status = std::process::Command::new("open")
        .arg("-a")
        .arg(name)
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("could not open {name}"))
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
            let saved = enigo.location().ok();
            let (sx, sy) = grid_to_screen(&enigo, x, y)?;
            enigo
                .move_mouse(sx, sy, Coordinate::Abs)
                .map_err(|error| error.to_string())?;
            let clicks = if double { 2 } else { 1 };
            for _ in 0..clicks {
                enigo
                    .button(button.into(), Direction::Click)
                    .map_err(|error| error.to_string())?;
            }
            if let Some((rx, ry)) = saved {
                let _ = enigo.move_mouse(rx, ry, Coordinate::Abs);
            }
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
            enigo
                .button(Button::Left, Direction::Press)
                .map_err(|error| error.to_string())?;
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
                std::thread::sleep(Duration::from_millis(12));
            }
            let release_res = enigo
                .button(Button::Left, Direction::Release)
                .map_err(|error| error.to_string());
            if let Some((rx, ry)) = saved {
                let _ = enigo.move_mouse(rx, ry, Coordinate::Abs);
            }
            release_res
        }
        Action::TypeText { text, press_return } => {
            if text.chars().count() > MAX_TEXT_CHARS {
                return Err("text is too long".into());
            }
            let mut enigo = new_enigo()?;
            enigo.text(&text).map_err(|error| error.to_string())?;
            if press_return {
                enigo
                    .key(Key::Return, Direction::Click)
                    .map_err(|error| error.to_string())?;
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
            let saved = enigo.location().ok();
            if let (Some(gx), Some(gy)) = (x, y) {
                let (sx, sy) = grid_to_screen(&enigo, gx, gy)?;
                enigo
                    .move_mouse(sx, sy, Coordinate::Abs)
                    .map_err(|error| error.to_string())?;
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
            if saved.is_some() && x.is_some() && y.is_some() {
                if let Some((rx, ry)) = saved {
                    let _ = enigo.move_mouse(rx, ry, Coordinate::Abs);
                }
            }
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
