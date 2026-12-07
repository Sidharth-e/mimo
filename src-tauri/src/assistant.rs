use std::io::Cursor;

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};
use xcap::{
    Monitor,
    image::{DynamicImage, Rgb, RgbImage, codecs::jpeg::JpegEncoder, imageops::FilterType},
};

use crate::control::{self, Action};

// 1280 rather than 1440: about a fifth fewer image tokens per turn, so the model answers sooner.
// Small targets are still reached through `zoom_screen`.
const MAX_CAPTURE_WIDTH: u32 = 1280;
const ZOOM_TARGET_WIDTH: u32 = 768;
const DEFAULT_ZOOM_SPAN: f64 = 160.0;
const CAPTURE_JPEG_QUALITY: u8 = 82;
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
    let scale = 2;
    let char_w = 5 * scale;
    let char_h = 7 * scale;
    let gap = scale;
    let char_count = text.len() as i32;
    let pad_x = 4;
    let pad_y = 3;
    let pill_w = char_count * (char_w + gap) - gap + pad_x * 2;
    let pill_h = char_h + pad_y * 2;

    for dy in 0..pill_h {
        for dx in 0..pill_w {
            let is_border = dx == 0 || dy == 0 || dx == pill_w - 1 || dy == pill_h - 1;
            if is_border {
                blend_pixel(img, left + dx, top + dy, [160, 210, 255], 0.55);
            } else {
                blend_pixel(img, left + dx, top + dy, [10, 14, 24], 0.86);
            }
        }
    }

    for (idx, ch) in text.bytes().enumerate() {
        if !ch.is_ascii_digit() {
            continue;
        }
        let glyph = DIGIT_BITMAPS[(ch - b'0') as usize];
        let ox = left + pad_x + (idx as i32) * (char_w + gap);
        let oy = top + pad_y;
        for (row_idx, &row_bits) in glyph.iter().enumerate() {
            for col_idx in 0..5 {
                if (row_bits & (1 << (4 - col_idx))) != 0 {
                    for sy in 0..scale {
                        for sx in 0..scale {
                            set_pixel(
                                img,
                                ox + col_idx * scale + sx,
                                oy + (row_idx as i32) * scale + sy,
                                [255, 255, 255],
                            );
                        }
                    }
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

    for step in (25..=975).step_by(50) {
        let gx = grid_to_image_pixel(f64::from(step), width) as i32;
        let gy = grid_to_image_pixel(f64::from(step), height) as i32;
        for d in 0..8 {
            blend_pixel(img, gx, d, [200, 235, 255], 0.55);
            blend_pixel(img, gx, height as i32 - 1 - d, [200, 235, 255], 0.55);
            blend_pixel(img, d, gy, [200, 235, 255], 0.55);
            blend_pixel(img, width as i32 - 1 - d, gy, [200, 235, 255], 0.55);
        }
    }

    for step in (50..=950).step_by(100) {
        let gx = grid_to_image_pixel(f64::from(step), width) as i32;
        let gy = grid_to_image_pixel(f64::from(step), height) as i32;

        for y in 0..height as i32 {
            if (y / 3) % 2 == 0 {
                blend_pixel(img, gx, y, [180, 225, 255], 0.16);
            }
        }
        for x in 0..width as i32 {
            if (x / 3) % 2 == 0 {
                blend_pixel(img, x, gy, [180, 225, 255], 0.16);
            }
        }
    }

    let pill_w_3 = 42_i32;
    let pill_h = 20_i32;

    for step in (100..=900).step_by(100) {
        let gx = grid_to_image_pixel(f64::from(step), width) as i32;
        let gy = grid_to_image_pixel(f64::from(step), height) as i32;

        for y in 0..height as i32 {
            let color = if (y / 4) % 2 == 0 {
                [190, 235, 255]
            } else {
                [15, 20, 32]
            };
            blend_pixel(img, gx, y, color, 0.40);
        }

        for x in 0..width as i32 {
            let color = if (x / 4) % 2 == 0 {
                [190, 235, 255]
            } else {
                [15, 20, 32]
            };
            blend_pixel(img, x, gy, color, 0.40);
        }

        let label = step.to_string();
        let x_left = (gx - pill_w_3 / 2).clamp(2, (width as i32 - pill_w_3 - 2).max(2));
        let y_top = (gy - pill_h / 2).clamp(24, (height as i32 - pill_h - 24).max(24));

        draw_number_pill(img, &label, x_left, 2);
        draw_number_pill(img, &label, x_left, (height as i32 - pill_h - 2).max(2));
        draw_number_pill(img, &label, 2, y_top);
        draw_number_pill(img, &label, (width as i32 - pill_w_3 - 2).max(2), y_top);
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

/// The raw primary-display grab. The overlay is never hidden for it: the window is content-protected
/// (`setSharingType: None`, set in `lib.rs`, as roso does), so captures see straight through the pet
/// and AI cursor. Hiding it instead made the whole overlay flicker, or vanish, on every screenshot.
///
/// The primary monitor is looked up once and kept: enumerating displays on every poll of
/// `wait_screen_stable` was wasted work. A failed grab (display unplugged or rearranged) drops
/// the cached monitor and retries once with a fresh lookup.
fn grab_primary() -> Result<xcap::image::RgbaImage, String> {
    static PRIMARY: std::sync::Mutex<Option<Monitor>> = std::sync::Mutex::new(None);

    fn find_primary() -> Result<Monitor, String> {
        Monitor::all()
            .map_err(|error| error.to_string())?
            .into_iter()
            .find(|monitor| monitor.is_primary().unwrap_or(false))
            .ok_or_else(|| "no primary monitor found".to_string())
    }

    let cached = PRIMARY.lock().ok().and_then(|guard| guard.clone());
    if let Some(monitor) = cached {
        if let Ok(image) = monitor.capture_image() {
            return Ok(image);
        }
    }
    let monitor = find_primary()?;
    let image = monitor.capture_image().map_err(|error| error.to_string())?;
    if let Ok(mut guard) = PRIMARY.lock() {
        *guard = Some(monitor);
    }
    Ok(image)
}

fn capture_primary(image: xcap::image::RgbaImage, cursor: Option<&GridPoint>) -> Result<String, String> {
    remember_thumbnail(thumbnail_of(&image));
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


fn region_bounds(center: f64, span: f64) -> (f64, f64) {
    let s = if span.is_finite() {
        span.clamp(60.0, 400.0)
    } else {
        DEFAULT_ZOOM_SPAN
    };
    let c = if center.is_finite() {
        center.clamp(0.0, GRID_MAX)
    } else {
        GRID_MAX / 2.0
    };
    let half = s / 2.0;
    let start = (c - half).clamp(0.0, GRID_MAX - s);
    let end = (start + s).min(GRID_MAX);
    (start, end)
}

fn grid_to_region_pixel(value: f64, start: f64, end: f64, extent: u32) -> Option<i32> {
    if extent <= 1 || end <= start || value < start || value > end {
        return None;
    }
    let frac = (value - start) / (end - start);
    Some((frac * f64::from(extent - 1)).round() as i32)
}

fn draw_region_overlay(
    img: &mut RgbImage,
    x0: f64,
    x1: f64,
    y0: f64,
    y1: f64,
    cursor: Option<&GridPoint>,
) {
    let width = img.width();
    let height = img.height();
    if width < 64 || height < 64 {
        return;
    }

    let first_x = (x0 / 10.0).ceil() as i32 * 10;
    let last_x = (x1 / 10.0).floor() as i32 * 10;
    for gx_val in (first_x..=last_x).step_by(10) {
        if let Some(px) = grid_to_region_pixel(f64::from(gx_val), x0, x1, width) {
            let is_major = gx_val % 20 == 0;
            for y in 0..height as i32 {
                if is_major {
                    let color = if (y / 4) % 2 == 0 {
                        [190, 235, 255]
                    } else {
                        [15, 20, 32]
                    };
                    blend_pixel(img, px, y, color, if gx_val % 50 == 0 { 0.50 } else { 0.34 });
                } else if (y / 3) % 2 == 0 {
                    blend_pixel(img, px, y, [180, 225, 255], 0.18);
                }
            }
            if is_major {
                let label = gx_val.to_string();
                let pill_w = (label.len() as i32) * 12 + 8;
                let left = (px - pill_w / 2).clamp(2, (width as i32 - pill_w - 2).max(2));
                draw_number_pill(img, &label, left, 2);
                draw_number_pill(img, &label, left, (height as i32 - 22).max(2));
            }
        }
    }

    let first_y = (y0 / 10.0).ceil() as i32 * 10;
    let last_y = (y1 / 10.0).floor() as i32 * 10;
    for gy_val in (first_y..=last_y).step_by(10) {
        if let Some(py) = grid_to_region_pixel(f64::from(gy_val), y0, y1, height) {
            let is_major = gy_val % 20 == 0;
            for x in 0..width as i32 {
                if is_major {
                    let color = if (x / 4) % 2 == 0 {
                        [190, 235, 255]
                    } else {
                        [15, 20, 32]
                    };
                    blend_pixel(img, x, py, color, if gy_val % 50 == 0 { 0.50 } else { 0.34 });
                } else if (x / 3) % 2 == 0 {
                    blend_pixel(img, x, py, [180, 225, 255], 0.18);
                }
            }
            if is_major {
                let label = gy_val.to_string();
                let pill_w = (label.len() as i32) * 12 + 8;
                let top = (py - 10).clamp(24, (height as i32 - 24).max(24));
                draw_number_pill(img, &label, 2, top);
                draw_number_pill(img, &label, (width as i32 - pill_w - 2).max(2), top);
            }
        }
    }

    if let Some(point) = cursor {
        if let (Some(cx), Some(cy)) = (
            grid_to_region_pixel(point.x, x0, x1, width),
            grid_to_region_pixel(point.y, y0, y1, height),
        ) {
            let synth = GridPoint {
                x: (f64::from(cx) / f64::from(width - 1)) * GRID_MAX,
                y: (f64::from(cy) / f64::from(height - 1)) * GRID_MAX,
            };
            draw_cursor_crosshair(img, &synth);
        }
    }
}

fn capture_region_image(
    image: xcap::image::RgbaImage,
    x: f64,
    y: f64,
    span: f64,
    cursor: Option<&GridPoint>,
) -> Result<String, String> {
    let full = DynamicImage::ImageRgba8(image);
    let fw = full.width();
    let fh = full.height();
    if fw < 4 || fh < 4 {
        return Err("invalid monitor dimensions".into());
    }

    let (x0, x1) = region_bounds(x, span);
    let (y0, y1) = region_bounds(y, span);
    let px0 = grid_to_image_pixel(x0, fw);
    let px1 = grid_to_image_pixel(x1, fw).max(px0 + 1);
    let py0 = grid_to_image_pixel(y0, fh);
    let py1 = grid_to_image_pixel(y1, fh).max(py0 + 1);

    let crop_w = (px1 - px0 + 1).min(fw - px0);
    let crop_h = (py1 - py0 + 1).min(fh - py0);
    let cropped = full.crop_imm(px0, py0, crop_w, crop_h);
    let target_h = ((f64::from(crop_h) * f64::from(ZOOM_TARGET_WIDTH)) / f64::from(crop_w))
        .round()
        .max(1.0) as u32;
    let resized = cropped.resize_exact(ZOOM_TARGET_WIDTH, target_h, FilterType::Triangle);

    let mut buffer = Cursor::new(Vec::with_capacity(64 * 1024));
    let mut rgb = resized.to_rgb8();
    draw_region_overlay(&mut rgb, x0, x1, y0, y1, cursor);
    let mut encoder = JpegEncoder::new_with_quality(&mut buffer, CAPTURE_JPEG_QUALITY);
    encoder
        .encode_image(&rgb)
        .map_err(|error| error.to_string())?;
    Ok(STANDARD.encode(buffer.into_inner()))
}

#[tauri::command]
pub async fn capture_screen() -> Result<ScreenCapture, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cursor = current_cursor_point();
        let raw = grab_primary()?;
        let image_base64 = capture_primary(raw, cursor.as_ref())?;
        Ok(ScreenCapture {
            image_base64,
            cursor,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn capture_region(
    x: f64,
    y: f64,
    span: Option<f64>,
) -> Result<ScreenCapture, String> {
    let span_val = span.unwrap_or(DEFAULT_ZOOM_SPAN);
    tauri::async_runtime::spawn_blocking(move || {
        let cursor = current_cursor_point();
        let raw = grab_primary()?;
        let image_base64 = capture_region_image(raw, x, y, span_val, cursor.as_ref())?;
        Ok(ScreenCapture {
            image_base64,
            cursor,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

const STABILITY_THUMB_WIDTH: u32 = 192;
const STABILITY_PIXEL_DELTA: i32 = 10;
const STABLE_DIFF_RATIO: f64 = 0.002;
const STABILITY_POLL_MS: u64 = 70;
const MAX_STABILITY_WAIT_MS: u64 = 6000;

type Thumbnail = (u32, u32, Vec<u8>);

/// Samples per thumbnail cell along each axis. Averaging a 4x4 grid of points per cell smooths
/// sub-pixel flicker and anti-aliasing like a box filter, without touching every pixel of a
/// Retina frame (a full resize cost tens of milliseconds per poll).
const THUMB_SAMPLES: u32 = 4;

/// Grayscale thumbnail of a captured frame, for change detection only.
fn thumbnail_of(image: &xcap::image::RgbaImage) -> Thumbnail {
    let (w, h) = image.dimensions();
    if w == 0 || h == 0 {
        return (0, 0, Vec::new());
    }
    let tw = w.min(STABILITY_THUMB_WIDTH);
    let th = ((f64::from(h) * f64::from(tw) / f64::from(w)).round() as u32).max(1);
    let raw = image.as_raw();
    let stride = w as usize * 4;
    let mut out = Vec::with_capacity((tw * th) as usize);
    for ty in 0..th {
        let y_lo = u64::from(ty) * u64::from(h) / u64::from(th);
        let y_hi = (u64::from(ty + 1) * u64::from(h) / u64::from(th)).max(y_lo + 1);
        for tx in 0..tw {
            let x_lo = u64::from(tx) * u64::from(w) / u64::from(tw);
            let x_hi = (u64::from(tx + 1) * u64::from(w) / u64::from(tw)).max(x_lo + 1);
            let mut sum = 0u32;
            for sy in 0..THUMB_SAMPLES {
                let y = (y_lo + (y_hi - y_lo) * u64::from(2 * sy + 1) / u64::from(2 * THUMB_SAMPLES)) as usize;
                let row = y * stride;
                for sx in 0..THUMB_SAMPLES {
                    let x = (x_lo + (x_hi - x_lo) * u64::from(2 * sx + 1) / u64::from(2 * THUMB_SAMPLES)) as usize;
                    let i = row + x * 4;
                    // Rec. 601 luma in integer arithmetic.
                    sum += (u32::from(raw[i]) * 77 + u32::from(raw[i + 1]) * 150 + u32::from(raw[i + 2]) * 29) >> 8;
                }
            }
            out.push((sum / (THUMB_SAMPLES * THUMB_SAMPLES)) as u8);
        }
    }
    (tw, th, out)
}

fn primary_thumbnail() -> Result<Thumbnail, String> {
    Ok(thumbnail_of(&grab_primary()?))
}

/// Bumped by every command that acts on the computer, so a cached thumbnail is never mistaken
/// for the screen after an action it predates.
static ACTION_GENERATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn note_action() {
    ACTION_GENERATION.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

/// How long the thumbnail of the last screenshot may stand in for a fresh grab.
const THUMB_REUSE_MS: u128 = 500;

/// The thumbnail of the latest screenshot, with when it was taken and the action generation.
static LAST_THUMB: std::sync::Mutex<Option<(std::time::Instant, u64, Thumbnail)>> =
    std::sync::Mutex::new(None);

fn remember_thumbnail(thumb: Thumbnail) {
    let generation = ACTION_GENERATION.load(std::sync::atomic::Ordering::SeqCst);
    if let Ok(mut guard) = LAST_THUMB.lock() {
        *guard = Some((std::time::Instant::now(), generation, thumb));
    }
}

/// The current screen's thumbnail: the last screenshot's when it was taken just now with no
/// action since (the agent checks for change right after its final screenshot), else a fresh grab.
fn current_thumbnail() -> Result<Thumbnail, String> {
    let generation = ACTION_GENERATION.load(std::sync::atomic::Ordering::SeqCst);
    if let Ok(guard) = LAST_THUMB.lock() {
        if let Some((at, taken_gen, thumb)) = guard.as_ref() {
            if *taken_gen == generation && at.elapsed().as_millis() <= THUMB_REUSE_MS {
                return Ok(thumb.clone());
            }
        }
    }
    primary_thumbnail()
}

/// Fraction of thumbnail pixels that changed noticeably, as in roso's
/// `compute_thumbnail_diff_ratio`. Mismatched sizes count as a full change.
pub fn thumbnail_diff_ratio(before: &Thumbnail, after: &Thumbnail) -> f64 {
    if before.0 != after.0 || before.1 != after.1 {
        return 1.0;
    }
    if before.2.is_empty() {
        return 0.0;
    }
    let changed = before
        .2
        .iter()
        .zip(after.2.iter())
        .filter(|(a, b)| (i32::from(**a) - i32::from(**b)).abs() > STABILITY_PIXEL_DELTA)
        .count();
    changed as f64 / before.2.len() as f64
}

/// Waits until two consecutive polls show a still screen, or `budget_ms` passes. Ported from
/// roso's `wait_until_screen_stable`: an action's effect is judged once the UI stops moving
/// rather than after a fixed sleep, so fast UIs are not over-waited and slow ones are not
/// screenshotted mid-animation. Returns whether the screen settled, and the last frame grabbed,
/// so a screenshot taken right after need not grab the screen again.
fn settle(budget_ms: u64) -> Result<(bool, xcap::image::RgbaImage), String> {
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(budget_ms);
    let mut frame = grab_primary()?;
    let mut previous = thumbnail_of(&frame);
    let mut stable_streak = 0u8;
    while std::time::Instant::now() < deadline {
        if control::is_stopped() {
            return Ok((false, frame));
        }
        std::thread::sleep(std::time::Duration::from_millis(STABILITY_POLL_MS));
        frame = grab_primary()?;
        let current = thumbnail_of(&frame);
        if thumbnail_diff_ratio(&previous, &current) < STABLE_DIFF_RATIO {
            stable_streak += 1;
            if stable_streak >= 2 {
                return Ok((true, frame));
            }
        } else {
            stable_streak = 0;
        }
        previous = current;
    }
    Ok((false, frame))
}

#[tauri::command]
pub async fn wait_screen_stable(max_ms: Option<u64>) -> Result<bool, String> {
    let budget = max_ms.unwrap_or(1500).clamp(100, MAX_STABILITY_WAIT_MS);
    tauri::async_runtime::spawn_blocking(move || settle(budget).map(|(settled, _)| settled))
        .await
        .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettledCapture {
    pub settled: bool,
    pub image_base64: String,
    pub cursor: Option<GridPoint>,
}

/// `wait_screen_stable` followed by `capture_screen`, encoding the frame the stability check
/// ended on instead of grabbing the screen once more.
#[tauri::command]
pub async fn settle_and_capture(max_ms: Option<u64>) -> Result<SettledCapture, String> {
    let budget = max_ms.unwrap_or(1500).clamp(100, MAX_STABILITY_WAIT_MS);
    tauri::async_runtime::spawn_blocking(move || {
        let (settled, frame) = settle(budget)?;
        let cursor = current_cursor_point();
        let image_base64 = capture_primary(frame, cursor.as_ref())?;
        Ok(SettledCapture {
            settled,
            image_base64,
            cursor,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

/// The thumbnail taken by `screen_baseline`, compared against by `screen_change`.
static BASELINE: std::sync::Mutex<Option<Thumbnail>> = std::sync::Mutex::new(None);

/// Remembers the current screen so `screen_change` can tell whether a batch of actions did
/// anything visible. Kept in Rust so the thumbnail never crosses the IPC bridge.
#[tauri::command]
pub async fn screen_baseline() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let thumb = primary_thumbnail()?;
        *BASELINE.lock().map_err(|e| e.to_string())? = Some(thumb);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Fraction of the screen that changed since `screen_baseline` (1.0 when there is none).
#[tauri::command]
pub async fn screen_change() -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let after = current_thumbnail()?;
        let guard = BASELINE.lock().map_err(|e| e.to_string())?;
        Ok(guard
            .as_ref()
            .map_or(1.0, |before| thumbnail_diff_ratio(before, &after)))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn ui_snapshot() -> Result<crate::ax::UiSnapshot, String> {
    tauri::async_runtime::spawn_blocking(crate::ax::snapshot)
        .await
        .map_err(|error| error.to_string())
}

/// `maximize`, `restore` (un-minimize) or `focus` the frontmost app's window.
#[tauri::command]
pub async fn window_control(app: AppHandle, action: String) -> Result<String, String> {
    // The work area (screen minus menu bar and Dock), in points, so a maximized window is not
    // hidden behind the Dock.
    let work_area = app.primary_monitor().ok().flatten().map(|m| {
        let scale = m.scale_factor().max(0.1);
        let area = m.work_area();
        (
            f64::from(area.position.x) / scale,
            f64::from(area.position.y) / scale,
            f64::from(area.size.width) / scale,
            f64::from(area.size.height) / scale,
        )
    });
    note_action();
    tauri::async_runtime::spawn_blocking(move || crate::ax::window_control(&action, work_area))
        .await
        .map_err(|error| error.to_string())?
}

/// The frontmost browser's tabs; with `switch_to`, activates that tab (1-based) first.
#[tauri::command]
pub async fn browser_tabs(switch_to: Option<u32>) -> Result<crate::browser::BrowserInfo, String> {
    tauri::async_runtime::spawn_blocking(move || crate::browser::browser_tabs(switch_to))
        .await
        .map_err(|error| error.to_string())?
}

const MAX_WINDOW_TEXT_CHARS: usize = 40_000;

#[tauri::command]
pub async fn read_window_text() -> Result<crate::ax::WindowText, String> {
    tauri::async_runtime::spawn_blocking(|| crate::ax::read_window_text(MAX_WINDOW_TEXT_CHARS))
        .await
        .map_err(|error| error.to_string())?
}

const MAX_SAVED_FILE_BYTES: usize = 2 * 1024 * 1024;
const SAVE_EXTENSIONS: [&str; 5] = ["txt", "md", "csv", "json", "tsv"];

/// A bare, safe file name: no folders, no leading dots, a text extension (`.txt` by default).
fn sanitize_file_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| if c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|') { '-' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.').trim().to_string();
    let (stem, ext) = match cleaned.rsplit_once('.') {
        Some((stem, ext)) if SAVE_EXTENSIONS.contains(&ext.to_lowercase().as_str()) => {
            (stem.to_string(), ext.to_lowercase())
        }
        _ => (cleaned.clone(), "txt".to_string()),
    };
    let stem: String = stem.chars().take(80).collect();
    let stem = if stem.trim().is_empty() { "mimo-notes".to_string() } else { stem.trim().to_string() };
    format!("{stem}.{ext}")
}

/// Writes a new text file into ~/Downloads and returns its path. Never overwrites: a name that is
/// taken gets " (2)", " (3)", … like a browser download.
#[tauri::command]
pub async fn save_text_file(name: String, content: String) -> Result<String, String> {
    if content.len() > MAX_SAVED_FILE_BYTES {
        return Err(format!("content is too large ({} bytes, max {MAX_SAVED_FILE_BYTES})", content.len()));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
        let dir = std::path::PathBuf::from(home).join("Downloads");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let file_name = sanitize_file_name(&name);
        let (stem, ext) = file_name.rsplit_once('.').unwrap_or((&file_name, "txt"));
        for n in 1..1000 {
            let candidate = if n == 1 { dir.join(&file_name) } else { dir.join(format!("{stem} ({n}).{ext}")) };
            match std::fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
                Ok(mut file) => {
                    use std::io::Write;
                    file.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
                    return Ok(candidate.display().to_string());
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e.to_string()),
            }
        }
        Err("could not find a free file name".into())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod save_tests {
    use super::sanitize_file_name;

    #[test]
    fn file_names_are_flattened_and_get_a_text_extension() {
        assert_eq!(sanitize_file_name("trending.txt"), "trending.txt");
        assert_eq!(sanitize_file_name("../../etc/passwd"), "passwd.txt");
        assert_eq!(sanitize_file_name("repos.CSV"), "repos.csv");
        assert_eq!(sanitize_file_name("run.sh"), "run.sh.txt");
        assert_eq!(sanitize_file_name(".hidden"), "hidden.txt");
        assert_eq!(sanitize_file_name(""), "mimo-notes.txt");
    }
}

#[tauri::command]
pub async fn read_clipboard() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let text = control::read_clipboard_text()?;
        Ok(text.chars().take(control::MAX_CLIPBOARD_READ_CHARS).collect())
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
    note_action();
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(15));
        let result = control::perform(action);
        // Bumped again once the action is done, so no screenshot taken while it ran counts as after it.
        note_action();
        result
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn resume_actions() {
    control::clear_stop();
}

/// The same stop as the ⌃⌥S shortcut, for stops that start in the UI (a typed "stop", the Stop button).
#[tauri::command]
pub fn stop_actions() {
    control::trigger_stop();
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

/// Lets the click-through overlay take mouse clicks without becoming key or stealing focus
/// (the panel is non-activating), so a hovered toast's close button can be clicked while the
/// user's app keeps keyboard focus.
#[tauri::command]
pub fn set_hit_testing(app: AppHandle, label: String, enabled: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| "window not found".to_string())?;
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = target.set_ignore_cursor_events(!enabled);
        })
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "timing probe; needs screen recording permission"]
    fn probe_capture_timing() {
        let t = std::time::Instant::now();
        let monitors = Monitor::all().unwrap();
        let monitor = monitors.into_iter().find(|m| m.is_primary().unwrap_or(false)).unwrap();
        let raw = monitor.capture_image().unwrap();
        let raw_ms = t.elapsed().as_millis();
        let t2 = std::time::Instant::now();
        let _ = capture_primary(raw, None).unwrap();
        eprintln!("PROBE raw grab {raw_ms}ms; full capture_primary {}ms", t2.elapsed().as_millis());
    }

    #[test]
    fn thumbnail_diff_counts_only_noticeable_changes() {
        let a = (4, 1, vec![10, 10, 10, 10]);
        let b = (4, 1, vec![15, 10, 200, 10]);
        assert!((thumbnail_diff_ratio(&a, &b) - 0.25).abs() < 1e-9);
        assert_eq!(thumbnail_diff_ratio(&a, &a), 0.0);
        assert_eq!(thumbnail_diff_ratio(&a, &(2, 2, vec![10; 4])), 1.0);
    }

    #[test]
    fn thumbnail_averages_cells_and_keeps_aspect() {
        let mut img = xcap::image::RgbaImage::from_pixel(400, 200, xcap::image::Rgba([0, 0, 0, 255]));
        for y in 0..200 {
            for x in 200..400 {
                img.put_pixel(x, y, xcap::image::Rgba([255, 255, 255, 255]));
            }
        }
        let (w, h, px) = thumbnail_of(&img);
        assert_eq!((w, h), (192, 96));
        assert_eq!(px[0], 0);
        assert!(px[191] >= 250);
        assert_eq!(thumbnail_of(&xcap::image::RgbaImage::new(0, 0)), (0, 0, Vec::new()));
    }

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

#[cfg(test)]
mod settle_probe {
    use super::*;

    #[test]
    #[ignore = "timing probe; needs screen recording permission"]
    fn probe_settle_timing() {
        let raw = grab_primary().unwrap();
        let t = std::time::Instant::now();
        let _ = DynamicImage::ImageRgba8(raw.clone()).resize_exact(192, 108, FilterType::Triangle).to_luma8();
        let old_ms = t.elapsed().as_millis();
        let t = std::time::Instant::now();
        let _ = thumbnail_of(&raw);
        eprintln!("PROBE old thumb {old_ms}ms; new thumb {}ms", t.elapsed().as_millis());
        let t = std::time::Instant::now();
        let (settled, frame) = settle(1500).unwrap();
        let settle_ms = t.elapsed().as_millis();
        let _ = capture_primary(frame, None).unwrap();
        eprintln!("PROBE settle {settle_ms}ms (settled={settled}); settle+capture {}ms", t.elapsed().as_millis());
    }
}
