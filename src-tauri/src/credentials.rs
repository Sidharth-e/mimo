use std::{fs, io, path::PathBuf};

use tauri::{AppHandle, Manager};

const KEY_FILE: &str = "ollama-api-key";
const MAX_KEY_CHARS: usize = 512;

// The key lives in a user-only (0600) file in the app config dir rather than the OS keychain:
// unsigned dev builds get a new code signature on every rebuild, so macOS re-prompted for the
// keychain password on each launch.
fn key_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|error| error.to_string())?;
    Ok(dir.join(KEY_FILE))
}

#[tauri::command]
pub fn ollama_api_key(app: AppHandle) -> Result<Option<String>, String> {
    match fs::read_to_string(key_path(&app)?) {
        Ok(key) if !key.trim().is_empty() => Ok(Some(key.trim().to_string())),
        Ok(_) => Ok(None),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn save_ollama_api_key(app: AppHandle, key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.chars().count() > MAX_KEY_CHARS {
        return Err("invalid API key".into());
    }
    let path = key_path(&app)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    write_private(&path, key).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn clear_ollama_api_key(app: AppHandle) -> Result<(), String> {
    match fs::remove_file(key_path(&app)?) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(unix)]
fn write_private(path: &PathBuf, contents: &str) -> io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};

    let mut file = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)?;
    // `mode` only applies on creation; tighten an older file too.
    file.set_permissions(fs::Permissions::from_mode(0o600))?;
    file.write_all(contents.as_bytes())
}

#[cfg(not(unix))]
fn write_private(path: &PathBuf, contents: &str) -> io::Result<()> {
    fs::write(path, contents)
}
