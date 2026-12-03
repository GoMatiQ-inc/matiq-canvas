use serde_json::{Value, json};
use std::{fs, path::Path, collections::{BTreeMap,BTreeSet}, sync::{Mutex,OnceLock}};
static DESIGN_FONTS:OnceLock<Mutex<BTreeMap<String,Vec<u8>>>>=OnceLock::new();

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
        let mut retained=DESIGN_FONTS.get_or_init(Default::default).lock().map_err(|_| "Reopen the native design font registry.")?;if !retained.contains_key(alias)&&retained.len()>=64||retained.values().map(Vec::len).sum::<usize>()-retained.get(alias).map_or(0,Vec::len)+bytes.len()>64*1024*1024{return Err("Keep retained native design fonts within sixty-four faces and MiB.".into());}retained.insert(alias.into(),bytes.clone());text.fonts.register_font_data_as(bytes, alias)
    } else { text.fonts.register_font_data(bytes) };
    if families.is_empty() { return Err("The retained font could not be decoded. Reinstall the verified font resource.".into()); }
    Ok(json!({"families": families, "byteLength": byte_length}))
}

/// Verify the actual shaped faces; an installed fallback must not masquerade as the selected file.
pub fn design_info(engine:&photocraft_automation::Headless,p:&Value)->Result<Value,String>{
 let active=engine.session.active().ok_or("Open the design before text layout.")?;let id=photocraft_doc::LayerId(p["layer"].as_u64().ok_or("Choose the native type layer.")?);
 let photocraft_doc::LayerContent::Text(t)=&active.doc.layer(id).ok_or("Restore the native type layer.")?.content else{return Err("Choose a native type layer.".into());};
 let aliases=p["aliases"].as_array().filter(|a|!a.is_empty()&&a.len()<=64).ok_or("Supply exact local layout font aliases.")?;
 let mut text=photocraft_text::shared().lock().map_err(|_|"Reopen the native text engine.")?;let layout=text.layout(t,active.doc.resolution_dpi);
 let registry=DESIGN_FONTS.get_or_init(Default::default).lock().map_err(|_|"Reopen the native design font registry.")?;
 let allowed:Result<Vec<_>,_>=aliases.iter().map(|a|a.as_str().and_then(|a|registry.get(a)).ok_or("Register every exact local layout face before shaping.")).collect();let allowed=allowed?;
 for face in layout.glyphs.iter().map(|g|g.face as usize).collect::<BTreeSet<_>>(){let bytes=layout.faces.get(face).ok_or("Restore valid native glyph faces.")?.font.data.as_ref();if !allowed.iter().any(|a|a.as_slice()==bytes){return Err("The selected local font lacks this script. Import or select a font covering the text; native layout will not silently substitute a system face.".into());}}
 for (glyph,range) in layout.glyphs.iter().zip(&layout.glyph_ranges){if glyph.id==0&&t.text.get(range.clone()).is_some_and(|s|s.chars().any(|c|!c.is_whitespace()&&!matches!(c,'\u{200c}'|'\u{200d}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))){return Err("The selected local font is missing a text glyph. Import a covering font before native export.".into());}}
 let warp=photocraft_text::render::layout_deform(&layout,t);
 let at=|n:usize|t.text[..n.min(t.text.len())].chars().count();
 Ok(json!({"lines":layout.lines.iter().map(|l|json!({"baseline":l.baseline,"x0":l.x0,"x1":l.x1})).collect::<Vec<_>>(),"clusters":layout.clusters.iter().map(|c|json!({"start":at(c.range.start),"end":at(c.range.end),"x":c.x,"advance":c.advance,"line":c.line,"rtl":c.rtl,"frame":warp.as_ref().and_then(|w|match w.place_glyph(f64::from(c.x+c.advance/2.)){photocraft_text::warp::Placement::Frame(m)=>Some(m),_=>None}),"visible":!warp.as_ref().is_some_and(|w|matches!(w.place_glyph(f64::from(c.x+c.advance/2.)),photocraft_text::warp::Placement::Hidden))})).collect::<Vec<_>>()}))
}
