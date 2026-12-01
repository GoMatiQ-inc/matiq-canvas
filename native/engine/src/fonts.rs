use serde_json::{Value, json};
use std::{fs, path::Path};

/// Register only a retained local font inside this worker's authorized data directory.
pub fn register(root: &Path, params: &Value) -> Result<Value, String> {
    let name = params["path"].as_str().ok_or("Choose a retained local font file.")?;
    let file = Path::new(name).canonicalize().map_err(|e| e.to_string())?;
    let allowed = root.canonicalize().map_err(|e| e.to_string())?;
    if !file.starts_with(&allowed) { return Err("Keep native font files inside the tool data directory.".into()); }
    let meta = fs::metadata(&file).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > 16 * 1024 * 1024 { return Err("Choose a regular font file below 16 MiB.".into()); }
    let mut bytes = fs::read(file).map_err(|e| e.to_string())?;
    if bytes.starts_with(b"wOF2") || bytes.starts_with(b"wOFF") {
        if bytes.len() < 20 || u32::from_be_bytes(bytes[16..20].try_into().map_err(|_| "Restore a valid font header.")?) > 16 * 1024 * 1024 {
            return Err("Choose a font whose expanded data stays below 16 MiB.".into());
        }
        bytes = if bytes.starts_with(b"wOF2") { wuff::decompress_woff2(&bytes) } else { wuff::decompress_woff1(&bytes) }
            .map_err(|e| format!("Choose a valid local web font: {e:?}"))?;
    }
    if bytes.len() > 16 * 1024 * 1024 { return Err("Choose a font whose expanded data stays below 16 MiB.".into()); }
    let byte_length = bytes.len();
    let mut text = photocraft_text::shared().lock().map_err(|_| "The native font registry failed; reopen Canvas.")?;
    let families = if let Some(alias) = params.get("alias") {
        let alias = alias.as_str().filter(|name| !name.is_empty() && name.len() <= 100 && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
            .ok_or("Use a bounded ASCII alias for this export font.")?;
        text.fonts.register_font_data_as(bytes, alias)
    } else { text.fonts.register_font_data(bytes) };
    if families.is_empty() { return Err("The retained font could not be decoded. Reinstall the verified font resource.".into()); }
    Ok(json!({"families": families, "byteLength": byte_length}))
}
