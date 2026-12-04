use photocraft_automation::Headless;
use photocraft_doc::{ColorMode, Pattern, PixelFormat, Rect, SampleType, Surface};
use serde_json::{Value, json};

// Bundled preset samples are encoded sRGB; float working surfaces expect linear values.
pub fn prepare(engine: &mut Headless, params: &Value) -> Result<Value, String> {
    let name = params["name"].as_str().ok_or("Choose a bundled pattern name.")?;
    if !["Checkerboard", "Diagonal Lines", "Dots"].contains(&name) { return Err("Choose a qualified bundled pattern.".into()); }
    let depth = params["depth"].as_u64().filter(|n| [8, 16, 32].contains(n)).ok_or("Choose pattern working depth 8, 16 or 32.")?;
    let source = photocraft_engine::pattern_cmds::builtin().into_iter().find(|p| p.name == name).ok_or("Restore the bundled pattern preset.")?;
    let doc=&engine.session.active().ok_or("Open the image before preparing its pattern.")?.doc;
    let profile=crate::color_profiles::source_profile(doc)?;
    if depth!=32&&profile.to_bytes().as_slice()==photocraft_cms::Builtin::Srgb.profile().to_bytes().as_slice(){return Ok(json!({"pattern":source.id}));}
    let sample=match depth{8=>SampleType::U8,16=>SampleType::U16,_=>SampleType::F32};
    let transform=crate::color_profiles::swatch_transform(doc,sample)?;
    let area=Rect::new(0,0,source.width as i32,source.height as i32);
    let mut samples=source.surface.read_region(area);
    for pixel in samples.chunks_exact_mut(source.surface.format().channels()){let input=[pixel[0],pixel[1],pixel[2]];transform.eval(&input,&mut pixel[..3]);}
    let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,sample,source.surface.format().alpha));
    surface.write_region(area,&samples);
    let pattern=Pattern::new(format!("Canvas {name} {depth}-bit {}",profile.description),surface,source.width,source.height);
    let id = pattern.id.clone();
    engine.session.patterns.upsert(pattern);
    Ok(json!({"pattern":id}))
}
