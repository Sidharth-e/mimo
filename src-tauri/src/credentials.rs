use keyring::{Entry, Error};

const SERVICE: &str = "com.sidharthe.mimo";
const OLLAMA_ACCOUNT: &str = "ollama-api-key";
const MAX_KEY_CHARS: usize = 512;

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, OLLAMA_ACCOUNT).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn ollama_api_key() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(key) if !key.trim().is_empty() => Ok(Some(key)),
        Ok(_) | Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn save_ollama_api_key(key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.chars().count() > MAX_KEY_CHARS {
        return Err("invalid API key".into());
    }
    entry()?
        .set_password(key)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn clear_ollama_api_key() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}
