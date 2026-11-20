use std::io::Cursor;

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};
use xcap::{
    Monitor,
    image::{DynamicImage, codecs::jpeg::JpegEncoder, imageops::FilterType},
};

use crate::control::{self, Action};

const MAX_CAPTURE_WIDTH: u32 = 1024;
const CAPTURE_JPEG_QUALITY: u8 = 72;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GridPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenCapture {
    pub image_base64: String,
    pub cursor: Option<GridPoint>,
}

pub fn current_cursor_point() -> Option<GridPoint> {
    control::cursor_grid_position().map(|(x, y)| GridPoint { x, y })
}

fn capture_primary() -> Result<String, String> {
    let monitors = Monitor::all().map_err(|error| error.to_string())?;
    let monitor = monitors
        .into_iter()
        .find(|monitor| monitor.is_primary().unwrap_or(false))
        .ok_or_else(|| "no primary monitor found".to_string())?;
    let image = monitor.capture_image().map_err(|error| error.to_string())?;

    let image = DynamicImage::ImageRgba8(image);
    let image = if image.width() > MAX_CAPTURE_WIDTH {
        let height = image.height() * MAX_CAPTURE_WIDTH / image.width();
        image.resize_exact(MAX_CAPTURE_WIDTH, height, FilterType::Triangle)
    } else {
        image
    };

    let mut buffer = Cursor::new(Vec::with_capacity(64 * 1024));
    let rgb = image.to_rgb8();
    let mut encoder = JpegEncoder::new_with_quality(&mut buffer, CAPTURE_JPEG_QUALITY);
    encoder
        .encode_image(&rgb)
        .map_err(|error| error.to_string())?;
    Ok(STANDARD.encode(buffer.into_inner()))
}

#[tauri::command]
pub async fn capture_screen() -> Result<ScreenCapture, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let image_base64 = capture_primary()?;
        let cursor = current_cursor_point();
        Ok(ScreenCapture {
            image_base64,
            cursor,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn cursor_position() -> Option<GridPoint> {
    current_cursor_point()
}

#[tauri::command]
pub async fn perform_action(app: AppHandle, action: Action) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(crate::ASSISTANT_LABEL) {
        let _ = set_interactive_state(&window, false);
    }
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(15));
        control::perform(action)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn resume_actions() {
    control::clear_stop();
}

#[cfg(target_os = "macos")]
fn focus(window: &WebviewWindow) {
    use tauri_nspanel::ManagerExt;
    if let Ok(panel) = window.app_handle().get_webview_panel(window.label()) {
        panel.order_front_regardless();
        panel.show_and_make_key();
    }
    let _ = window.set_focus();
}

#[cfg(target_os = "macos")]
fn blur(window: &WebviewWindow) {
    use tauri_nspanel::ManagerExt;
    if let Ok(panel) = window.app_handle().get_webview_panel(window.label()) {
        panel.resign_key_window();
    }
}

#[cfg(not(target_os = "macos"))]
fn focus(window: &WebviewWindow) {
    let _ = window.set_focus();
}

#[cfg(not(target_os = "macos"))]
fn blur(_window: &WebviewWindow) {}

pub fn set_interactive_state(window: &WebviewWindow, interactive: bool) -> tauri::Result<()> {
    let target = window.clone();
    window.run_on_main_thread(move || {
        let _ = target.set_ignore_cursor_events(!interactive);
        if interactive {
            focus(&target);
        } else {
            blur(&target);
        }
    })
}

#[tauri::command]
pub fn set_interactive(app: AppHandle, label: String, interactive: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| "window not found".to_string())?;
    set_interactive_state(&window, interactive).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_rgb_jpeg_to_base64() {
        let img = DynamicImage::new_rgb8(16, 16).to_rgb8();
        let mut buffer = Cursor::new(Vec::new());
        let mut encoder = JpegEncoder::new_with_quality(&mut buffer, CAPTURE_JPEG_QUALITY);
        assert!(encoder.encode_image(&img).is_ok());
        assert!(!STANDARD.encode(buffer.into_inner()).is_empty());
    }
}
