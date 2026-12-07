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


/// Copy one explicitly imported session tile into the owned document under a stable identity.
pub fn retain(engine: &mut Headless, params: &Value) -> Result<Value,String> {
    if !params.is_object() || params.as_object().unwrap().keys().any(|key| !["pattern","identity","name","builtinRaw"].contains(&key.as_str())) { return Err("Retain one explicitly chosen local pattern.".into()); }
    let key=params["pattern"].as_str().filter(|v| !v.is_empty() && v.len()<=1024).ok_or("Restore the imported pattern identity.")?;
    let identity=params["identity"].as_str().filter(|v| v.starts_with("CanvasCustom-") && v.len()<=180 && v.bytes().all(|c| c.is_ascii_alphanumeric() || c==b'-')).ok_or("Restore the stable Canvas pattern identity.")?;
    let raw=params.get("builtinRaw").map(|value|value.as_bool().ok_or("Choose an explicit raw bundled-pattern role.")).transpose()?.unwrap_or(false);
    let mut pattern=if raw {
        if !identity.starts_with("CanvasCustom-MaskScalar-"){return Err("Retain raw bundled samples only under a fresh mask-scalar identity.".into());}
        let doc=&engine.session.active().ok_or("Open the owned mask document before retaining its scalar pattern.")?.doc;
        if doc.patterns.iter().any(|pattern|pattern.id==identity)||engine.session.patterns.items.iter().any(|pattern|pattern.id==identity){return Err("Choose a fresh mask-scalar identity; never reuse a retained or converted pattern tile.".into());}
        photocraft_engine::pattern_cmds::builtin().into_iter().find(|pattern|pattern.name==key).ok_or("Choose an exact bundled mask-scalar pattern name.")?
    }else{
        let pattern=photocraft_engine::pattern_cmds::resolve(&engine.session,key).ok_or("Restore the imported session pattern.")?;
        photocraft_engine::pattern_cmds::full(&engine.session,&pattern)?
    };
    if !pattern.is_paintable() || pattern.surface.format().mode!=ColorMode::Rgb { return Err("Choose a paintable RGB pattern tile.".into()); }
    let name=params["name"].as_str().filter(|v| !v.is_empty() && v.len()<=1024).ok_or("Choose a pattern name up to 1024 bytes.")?;
    pattern.id=identity.into();pattern.name=name.into();
    engine.session.edit("Retain local pattern",|doc,_|{photocraft_engine::pattern_cmds::ensure_in_doc(doc,&pattern);Ok(json!({"pattern":pattern.id}))}).map_err(|e|e.to_string())
}

#[cfg(test)]
mod scalar_tests {
 use super::*;
 use photocraft_doc::{Document,Size};
 #[test]
 fn raw_builtin_ignores_document_and_library_shadows_and_refuses_reused_identity(){
  let mut engine=Headless::new();engine.session.add_document(Document::new("Scalar pattern",Size::new(8,8),ColorMode::Rgb,SampleType::F32),None);
  let original=photocraft_engine::pattern_cmds::builtin().into_iter().find(|pattern|pattern.name=="Checkerboard").unwrap();
  let mut shadow=original.clone();shadow.surface.fill_rect(Rect::new(0,0,shadow.width as i32,shadow.height as i32),&[0.17,0.28,0.39,1.0]);
  engine.session.patterns.upsert(shadow.clone());engine.session.edit("Retain imported shadow",|doc,_|{doc.patterns.push(shadow);Ok(())}).unwrap();
  let params=json!({"pattern":"Checkerboard","identity":"CanvasCustom-MaskScalar-native-test","name":"Raw scalar","builtinRaw":true});
  retain(&mut engine,&params).unwrap();let snapshot=engine.session.active().unwrap().doc.clone();
  let retained=snapshot.patterns.iter().find(|pattern|pattern.id==params["identity"].as_str().unwrap()).unwrap();
  let area=Rect::new(0,0,original.width as i32,original.height as i32);
  assert_eq!(retained.surface.format(),original.surface.format());assert_eq!(retained.surface.read_region(area),original.surface.read_region(area));
  assert!(retain(&mut engine,&params).unwrap_err().contains("fresh mask-scalar"));assert!(std::sync::Arc::ptr_eq(&snapshot,&engine.session.active().unwrap().doc));
  for bad in [json!({"pattern":"Checkerboard","identity":"CanvasCustom-ordinary","name":"Raw","builtinRaw":true}),json!({"pattern":"Caller pattern","identity":"CanvasCustom-MaskScalar-other","name":"Raw","builtinRaw":true}),json!({"pattern":"Checkerboard","identity":"CanvasCustom-MaskScalar-other","name":"Raw","builtinRaw":"true"})]{assert!(retain(&mut engine,&bad).is_err());}
  assert!(std::sync::Arc::ptr_eq(&snapshot,&engine.session.active().unwrap().doc));
 }
}
