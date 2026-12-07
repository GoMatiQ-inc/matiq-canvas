//! Capability-scoped sampled PNG brush import; file bytes never traverse the JSON command.
use base64::Engine as _;
use photocraft_automation::{AuthorizedWorkspace, Headless};
use serde_json::{Value, json};
use std::path::Path;

pub fn import(engine: &mut Headless, root: &Path, params: &Value) -> Result<Value, String> {
    if !params.is_object() || params.as_object().unwrap().keys().any(|key| !matches!(key.as_str(), "path" | "name")) {
        return Err("Choose only the retained PNG brush path and its stable native name.".into());
    }
    let path = params["path"].as_str().filter(|path| !path.is_empty()).ok_or("Choose the retained PNG brush path.")?;
    let name = params["name"].as_str().ok_or("Restore the stable PNG brush identity.")?;
    let hash = name.strip_prefix("Canvas Brush ").ok_or("Restore the stable PNG brush identity.")?;
    if hash.len() != 64 || !hash.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) {
        return Err("Restore the stable PNG brush SHA256 name.".into());
    }
    let workspace = AuthorizedWorkspace::new(Some(root), None).map_err(|e| e.to_string())?;
    // The caller writes an already validated, immutable <=8MiB owned temporary file.
    // The capability reader retains its existing global observed-length admission.
    let bytes = workspace.read(path).map_err(|e| e.to_string())?;
    if bytes.len() < 33 || bytes.len() > 8 * 1024 * 1024 || bytes[..8] != [137,80,78,71,13,10,26,10] || &bytes[12..16] != b"IHDR" {
        return Err("Choose a complete PNG brush tip below eight MiB.".into());
    }
    let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    if width == 0 || height == 0 || width > 2500 || height > 2500 || u64::from(width) * u64::from(height) > 1_048_576 {
        return Err("Choose a PNG brush tip within one megapixel and 2500 pixels per side.".into());
    }
    engine.session.execute("brush.presets.importImage", json!({
        "data":base64::engine::general_purpose::STANDARD.encode(&bytes),
        "fileName":"tip.png", "name":name, "select":false
    })).map_err(|e| e.to_string())
}
