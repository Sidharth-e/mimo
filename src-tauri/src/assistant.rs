use std::io::Cursor;

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};
use xcap::{
    Monitor,
    image::{DynamicImage, ImageFormat, imageops::FilterType},
};

use crate::control::{self, Action};

const MAX_CAPTURE_WIDTH: u32 = 1280;

#[derive(Serialize)]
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

    let mut buffer = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(image.to_rgb8())
        .write_to(&mut buffer, ImageFormat::Jpeg)
        .map_err(|error| error.to_string())?;
    Ok(STANDARD.encode(buffer.into_inner()))
}

#[tauri::command]
pub async fn capture_screen() -> Result<ScreenCapture, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let image_base64 = capture_primary()?;
        let cursor = control::cursor_grid_position().map(|(x, y)| GridPoint { x, y });
        Ok(ScreenCapture {
            image_base64,
            cursor,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn perform_action(action: Action) -> Result<(), String> {
    control::perform(action)
}

#[cfg(target_os = "macos")]
fn focus(window: &WebviewWindow) {
    use tauri_nspanel::ManagerExt;
    if let Ok(panel) = window.app_handle().get_webview_panel(window.label()) {
        panel.show_and_make_key();
    }
}

#[cfg(not(target_os = "macos"))]
fn focus(window: &WebviewWindow) {
    let _ = window.set_focus();
}

pub fn set_interactive_state(window: &WebviewWindow, interactive: bool) -> tauri::Result<()> {
    window.set_ignore_cursor_events(!interactive)?;
    if interactive {
        focus(window);
    }
    Ok(())
}

#[tauri::command]
pub fn set_interactive(app: AppHandle, label: String, interactive: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| "window not found".to_string())?;
    set_interactive_state(&window, interactive).map_err(|error| error.to_string())
}
