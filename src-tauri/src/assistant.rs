use std::io::Cursor;

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};
use xcap::{
    Monitor,
    image::{DynamicImage, Rgb, RgbImage, codecs::jpeg::JpegEncoder, imageops::FilterType},
};

use crate::control::{self, Action};

const MAX_CAPTURE_WIDTH: u32 = 1280;
const CAPTURE_JPEG_QUALITY: u8 = 78;
const GRID_MAX: f64 = 1000.0;

const DIGIT_BITMAPS: [[u8; 7]; 10] = [
    [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
    [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
    [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
    [0b01110, 0b10001, 0b00001, 0b00110, 0b00001, 0b10001, 0b01110],
    [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
    [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
    [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
    [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
    [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
    [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
];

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

fn grid_to_image_pixel(value: f64, extent: u32) -> u32 {
    if extent <= 1 {
        return 0;
    }
    let clamped = if value.is_finite() {
        value.clamp(0.0, GRID_MAX)
    } else {
        0.0
    };
    ((clamped / GRID_MAX) * f64::from(extent - 1)).round() as u32
}

fn blend_pixel(img: &mut RgbImage, x: i32, y: i32, color: [u8; 3], alpha: f32) {
    if x < 0 || y < 0 {
        return;
    }
    let (ux, uy) = (x as u32, y as u32);
    if ux >= img.width() || uy >= img.height() {
        return;
    }
    let pixel = img.get_pixel_mut(ux, uy);
    let inv = 1.0 - alpha;
    pixel.0[0] = (f32::from(pixel.0[0]) * inv + f32::from(color[0]) * alpha).round() as u8;
    pixel.0[1] = (f32::from(pixel.0[1]) * inv + f32::from(color[1]) * alpha).round() as u8;
    pixel.0[2] = (f32::from(pixel.0[2]) * inv + f32::from(color[2]) * alpha).round() as u8;
}

fn set_pixel(img: &mut RgbImage, x: i32, y: i32, color: [u8; 3]) {
    if x < 0 || y < 0 {
        return;
    }
    let (ux, uy) = (x as u32, y as u32);
    if ux >= img.width() || uy >= img.height() {
        return;
    }
    img.put_pixel(ux, uy, Rgb(color));
}

fn draw_number_pill(img: &mut RgbImage, text: &str, left: i32, top: i32) {
    let char_count = text.len() as i32;
    let pad_x = 3;
    let pad_y = 2;
    let pill_w = char_count * 6 - 1 + pad_x * 2;
    let pill_h = 7 + pad_y * 2;

    for dy in 0..pill_h {
        for dx in 0..pill_w {
            blend_pixel(img, left + dx, top + dy, [14, 18, 28], 0.78);
        }
    }

    for (idx, ch) in text.bytes().enumerate() {
        if !ch.is_ascii_digit() {
            continue;
        }
        let glyph = DIGIT_BITMAPS[(ch - b'0') as usize];
        let ox = left + pad_x + (idx as i32) * 6;
        let oy = top + pad_y;
        for (row_idx, &row_bits) in glyph.iter().enumerate() {
            for col_idx in 0..5 {
                if (row_bits & (1 << (4 - col_idx))) != 0 {
                    set_pixel(img, ox + col_idx, oy + row_idx as i32, [255, 255, 255]);
                }
            }
        }
    }
}

fn draw_grid_lines(img: &mut RgbImage) {
    let width = img.width();
    let height = img.height();
    if width < 64 || height < 64 {
        return;
    }

    for step in (100..=900).step_by(100) {
        let gx = grid_to_image_pixel(f64::from(step), width) as i32;
        let gy = grid_to_image_pixel(f64::from(step), height) as i32;

        for y in 0..height as i32 {
            let color = if (y / 4) % 2 == 0 {
                [190, 235, 255]
            } else {
                [20, 26, 38]
            };
            blend_pixel(img, gx, y, color, 0.28);
        }

        for x in 0..width as i32 {
            let color = if (x / 4) % 2 == 0 {
                [190, 235, 255]
            } else {
                [20, 26, 38]
            };
            blend_pixel(img, x, gy, color, 0.28);
        }

        let label = step.to_string();
        draw_number_pill(img, &label, (gx - 11).max(2), 2);
        draw_number_pill(img, &label, 2, (gy - 5).max(16));
    }

    for step in (50..=950).step_by(100) {
        let gx = grid_to_image_pixel(f64::from(step), width) as i32;
        let gy = grid_to_image_pixel(f64::from(step), height) as i32;
        for d in 0..7 {
            blend_pixel(img, gx, d, [255, 255, 255], 0.55);
            blend_pixel(img, d, gy, [255, 255, 255], 0.55);
        }
    }
}

fn draw_cursor_crosshair(img: &mut RgbImage, cursor: &GridPoint) {
    let width = img.width();
    let height = img.height();
    if width == 0 || height == 0 {
        return;
    }
    let cx = grid_to_image_pixel(cursor.x, width) as i32;
    let cy = grid_to_image_pixel(cursor.y, height) as i32;

    let white = [255, 255, 255];
    let red = [255, 45, 45];

    for dy in -12_i32..=12 {
        for dx in -12_i32..=12 {
            let dist_sq = dx * dx + dy * dy;
            if (105..=135).contains(&dist_sq) {
                set_pixel(img, cx + dx, cy + dy, white);
            } else if (80..=104).contains(&dist_sq) {
                set_pixel(img, cx + dx, cy + dy, red);
            }
        }
    }

    for d in 3..=17 {
        for offset in [-1, 1] {
            set_pixel(img, cx + d, cy + offset, white);
            set_pixel(img, cx - d, cy + offset, white);
            set_pixel(img, cx + offset, cy + d, white);
            set_pixel(img, cx + offset, cy - d, white);
        }
    }
    for d in 3..=16 {
        set_pixel(img, cx + d, cy, red);
        set_pixel(img, cx - d, cy, red);
        set_pixel(img, cx, cy + d, red);
        set_pixel(img, cx, cy - d, red);
    }

    for dy in -1..=1 {
        for dx in -1..=1 {
            set_pixel(img, cx + dx, cy + dy, white);
        }
    }
    set_pixel(img, cx, cy, red);
}

fn draw_coordinate_overlay(img: &mut RgbImage, cursor: Option<&GridPoint>) {
    draw_grid_lines(img);
    if let Some(point) = cursor {
        draw_cursor_crosshair(img, point);
    }
}

fn capture_primary(cursor: Option<&GridPoint>) -> Result<String, String> {
    let monitors = Monitor::all().map_err(|error| error.to_string())?;
    let monitor = monitors
        .into_iter()
        .find(|monitor| monitor.is_primary().unwrap_or(false))
        .ok_or_else(|| "no primary monitor found".to_string())?;
    let image = monitor.capture_image().map_err(|error| error.to_string())?;

    let image = DynamicImage::ImageRgba8(image);
    let image = if image.width() > MAX_CAPTURE_WIDTH {
        let height = ((f64::from(image.height()) * f64::from(MAX_CAPTURE_WIDTH))
            / f64::from(image.width()))
            .round()
            .max(1.0) as u32;
        image.resize_exact(MAX_CAPTURE_WIDTH, height, FilterType::Triangle)
    } else {
        image
    };

    let mut buffer = Cursor::new(Vec::with_capacity(96 * 1024));
    let mut rgb = image.to_rgb8();
    draw_coordinate_overlay(&mut rgb, cursor);
    let mut encoder = JpegEncoder::new_with_quality(&mut buffer, CAPTURE_JPEG_QUALITY);
    encoder
        .encode_image(&rgb)
        .map_err(|error| error.to_string())?;
    Ok(STANDARD.encode(buffer.into_inner()))
}

#[tauri::command]
pub async fn capture_screen() -> Result<ScreenCapture, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let cursor = current_cursor_point();
        let image_base64 = capture_primary(cursor.as_ref())?;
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

    #[test]
    fn maps_grid_coordinates_to_image_pixels() {
        assert_eq!(grid_to_image_pixel(0.0, 1280), 0);
        assert_eq!(grid_to_image_pixel(1000.0, 1280), 1279);
        assert_eq!(grid_to_image_pixel(500.0, 1001), 500);
        assert_eq!(grid_to_image_pixel(-20.0, 1280), 0);
        assert_eq!(grid_to_image_pixel(1500.0, 1280), 1279);
        assert_eq!(grid_to_image_pixel(f64::NAN, 1280), 0);
    }

    #[test]
    fn draws_grid_and_cursor_crosshair_without_panicking() {
        let mut img = DynamicImage::new_rgb8(200, 120).to_rgb8();
        let cursor = GridPoint { x: 500.0, y: 800.0 };
        draw_coordinate_overlay(&mut img, Some(&cursor));

        let cx = grid_to_image_pixel(cursor.x, img.width());
        let cy = grid_to_image_pixel(cursor.y, img.height());
        assert_eq!(img.get_pixel(cx, cy).0, [255, 45, 45]);

        let mut tiny = DynamicImage::new_rgb8(8, 8).to_rgb8();
        draw_coordinate_overlay(&mut tiny, Some(&GridPoint { x: 1000.0, y: 1000.0 }));
        assert_eq!(tiny.get_pixel(7, 7).0, [255, 45, 45]);
    }
}
