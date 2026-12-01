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
    let bytes = fs::read(file).map_err(|e| e.to_string())?;
    let mut text = photocraft_text::shared().lock().map_err(|_| "The native font registry failed; reopen Canvas.")?;
    let families = text.fonts.register_font_data(bytes);
    if families.is_empty() { return Err("The retained font could not be decoded. Reinstall the verified font resource.".into()); }
    Ok(json!({"families": families}))
}
