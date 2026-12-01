use photocraft_automation::Headless;
use photocraft_doc::{ColorMode, Pattern, PixelFormat, Rect, SampleType, Surface};
use serde_json::{Value, json};

// Bundled preset samples are encoded sRGB; float working surfaces expect linear values.
pub fn prepare(engine: &mut Headless, params: &Value) -> Result<Value, String> {
    let name = params["name"].as_str().ok_or("Choose a bundled pattern name.")?;
    if !["Checkerboard", "Diagonal Lines", "Dots"].contains(&name) { return Err("Choose a qualified bundled pattern.".into()); }
    let depth = params["depth"].as_u64().filter(|n| [8, 16, 32].contains(n)).ok_or("Choose pattern working depth 8, 16 or 32.")?;
    let source = photocraft_engine::pattern_cmds::builtin().into_iter().find(|p| p.name == name).ok_or("Restore the bundled pattern preset.")?;
    if depth != 32 { return Ok(json!({"pattern":source.id})); }
    let area = Rect::new(0, 0, source.width as i32, source.height as i32);
    let mut samples = source.surface.read_region(area);
    for value in &mut samples { *value = photocraft_color::convert::srgb_to_linear(*value); }
    let mut surface = Surface::new(PixelFormat::new(ColorMode::Rgb, SampleType::F32, false));
    surface.write_region(area, &samples);
    let pattern = Pattern::new(format!("Canvas {name} linear sRGB"), surface, source.width, source.height);
    let id = pattern.id.clone();
    engine.session.patterns.upsert(pattern);
    Ok(json!({"pattern":id}))
}
