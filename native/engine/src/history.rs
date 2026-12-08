use photocraft_automation::Headless;
use photocraft_doc::{LayerContent, LayerId};
use serde_json::{Value, json};
use std::{path::Path, sync::Arc};

pub fn load(engine: &mut Headless, root: &Path, name: &str, target_doc: &photocraft_doc::Document) -> Result<Arc<photocraft_doc::Document>, String> {
    load_checked(engine,root,name,target_doc,None)
}

fn load_checked(engine: &mut Headless, root: &Path, name: &str, target_doc: &photocraft_doc::Document, identity:Option<&Value>) -> Result<Arc<photocraft_doc::Document>, String> {
    let current = engine.session.active_index().ok_or("Keep the destination image open.")?;
    let file = Path::new(name).canonicalize().map_err(|e| e.to_string())?;
    let allowed = root.canonicalize().map_err(|e| e.to_string())?;
    if !file.starts_with(allowed) || file.extension().and_then(|e| e.to_str()) != Some("pcraft") {
        return Err("Use a retained native history checkpoint inside the tool data directory.".into());
    }
    let opened = if let Some(identity)=identity {crate::retained_source::open(engine,&json!({"path":file,"identity":identity}))?}else{engine.open(&file).map_err(|e| e.to_string())?};
    let index = engine.session.active_index().ok_or("The history checkpoint did not open.")?;
    let result = if opened["warnings"].as_array().is_some_and(|w| !w.is_empty()) {
        Err("The history checkpoint reported import warnings; preserve it and choose another source.".to_string())
    } else { (|| {
        let doc = &engine.session.active().ok_or("The history checkpoint is unavailable.")?.doc;
        if doc.size!=target_doc.size||doc.mode!=target_doc.mode{return Err("The history source has a different canvas size or color mode; capture a new source.".to_string());}
        let depth_changed=doc.depth!=target_doc.depth;let profile_changed=doc.icc_profile!=target_doc.icc_profile;
        if depth_changed||profile_changed{
            if doc.mode==photocraft_doc::ColorMode::Rgb{
                let target_profile=crate::color_profiles::source_profile(target_doc)?;
                let profile=[photocraft_cms::Builtin::Srgb,photocraft_cms::Builtin::DisplayP3,photocraft_cms::Builtin::AdobeRgbCompat,photocraft_cms::Builtin::ProPhotoCompat].into_iter()
                    .find(|p|p.profile().to_bytes().as_slice()==target_profile.to_bytes().as_slice()).ok_or("Choose a bundled RGB target profile before restoring history.")?;
                crate::color_profiles::convert(engine,&json!({"profile":profile.id(),"depth":target_doc.depth.bits()}))?;
                if target_doc.icc_profile.is_none(){engine.session.edit("Retain untagged history target",|doc,_|{doc.icc_profile=None;Ok(())}).map_err(|e|e.to_string())?;}
            }else{
                if profile_changed{return Err("The history source has a different color profile; capture a matching source.".to_string());}
                let command=match target_doc.depth{photocraft_doc::SampleType::U8=>"image.mode.bits8",photocraft_doc::SampleType::U16=>"image.mode.bits16",photocraft_doc::SampleType::F32=>"image.mode.bits32"};
                engine.session.execute(command,json!({})).map_err(|e|e.to_string())?;
            }
        }
        engine.session.active().map(|s| s.doc.clone()).ok_or("The converted history source is unavailable.".to_string())
    })() };
    engine.close(Some(index)).map_err(|e| e.to_string())?;
    if !engine.session.set_active(current) { return Err("The target image changed while opening its history source.".into()); }
    result
}

/// Bind retained native pixels to the replay's target ID without quantizing a history source.
pub fn bind(engine: &mut Headless, root: &Path, params: &Value) -> Result<Value, String> {
    let mask=match params.get("target"){None=>false,Some(value)=>match value.as_str(){Some("pixels")=>false,Some("mask")=>true,_=>return Err("Choose an explicit pixel or layer-mask history source role.".into())}};
    let target = LayerId(params["targetLayer"].as_u64().ok_or("Choose the current history-brush target.")?);
    let source_layer = LayerId(params["sourceLayer"].as_u64().ok_or("Choose a layer retained by this history source.")?);
    let target_doc = engine.session.active().ok_or("Keep the target image open.")?.doc.clone();
    if mask {if target_doc.layer(target).and_then(|layer|layer.mask.as_ref()).is_none(){return Err("Create the actual target layer mask before painting from mask history.".into());}}else if target_doc.layer(target).and_then(|l| l.surface()).is_none() { return Err("Choose a pixel layer before painting from history.".into()); }
    let source_doc = match (params["path"].as_str(), params["snapshot"].as_u64()) {
        (Some(name), None) => {
            if mask {load_checked(engine,root,name,&target_doc,Some(params.get("identity").ok_or("Verify the exact retained mask-history checkpoint identity before decoding.")?))?}else{load(engine, root, name, &target_doc)?}
        },
        (None, Some(id)) => engine.session.active().and_then(|s| s.snapshots.iter().find(|h| h.id == id)).map(|s| s.doc.clone())
            .ok_or("The original history source is unavailable; reopen the image.")?,
        _ => return Err("Choose exactly one retained checkpoint or original history snapshot.".into()),
    };
    if source_doc.size != target_doc.size || source_doc.mode != target_doc.mode || source_doc.depth != target_doc.depth || source_doc.icc_profile != target_doc.icc_profile {
        return Err("The history source has a different canvas size, color space or depth. Restore those settings or capture a new snapshot.".into());
    }
    let mut source = (*target_doc).clone();
    if mask {
        let original=source_doc.layer(source_layer).and_then(|layer|layer.mask.as_ref()).ok_or("This layer had no mask in that history source. Capture a snapshot containing its mask and choose Latest snapshot.")?;
        for surface in [&original.surface,&target_doc.layer(target).and_then(|layer|layer.mask.as_ref()).unwrap().surface]{let format=surface.format();if format.mode!=photocraft_doc::ColorMode::Grayscale||format.alpha{return Err("Keep mask history on actual native grayscale mask surfaces.".into());}}
        source.layer_mut(target).ok_or("Restore the target mask layer.")?.mask=Some(original.clone());
    }else{
        let pixels = source_doc.layer(source_layer).and_then(|l| l.surface()).cloned()
            .ok_or("This pixel layer did not exist in that source. Capture a snapshot containing it and select that snapshot.")?;
        source.layer_mut(target).ok_or("Restore the target pixel layer.")?.content = LayerContent::Raster(pixels);
    }
    let result = engine.session.execute("history.newSnapshot", json!({"name":"Retained Canvas history source"})).map_err(|e| e.to_string())?;
    let id = result["snapshot"].as_u64().ok_or("The native history source was not created.")?;
    engine.session.active_mut().and_then(|s| s.snapshots.iter_mut().find(|h| h.id == id))
        .ok_or("Keep the native history source available.")?.doc = Arc::new(source);
    Ok(json!({"snapshot":id}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{ColorMode, Document, Layer, PixelFormat, SampleType, Size, Surface};

    #[test]
    fn retained_history_preserves_hdr_and_negative_float_samples() {
        let mut engine = Headless::new();
        let format = PixelFormat::new(ColorMode::Rgb, SampleType::F32, true);
        let mut doc = Document::new("HDR history", Size::new(2, 2), ColorMode::Rgb, SampleType::F32);
        let layer = Layer::new("Pixels", LayerContent::Raster(Surface::with_default(format, &[2.0, 0.25, -0.25, 1.0])));
        let target = layer.id; doc.layers.push(layer); engine.session.add_document(doc, None);
        engine.session.set_active_layer(Some(target));
        let original = engine.session.execute("history.newSnapshot", json!({"name":"Original"})).unwrap();
        *Arc::make_mut(&mut engine.session.active_mut().unwrap().doc).layer_mut(target).unwrap().surface_mut().unwrap() =
            Surface::with_default(format, &[0.0, 0.0, 0.0, 1.0]);
        let source = bind(&mut engine, Path::new("unused"), &json!({"snapshot":original["snapshot"],"sourceLayer":target.0,"targetLayer":target.0})).unwrap();
        engine.session.execute("paint.historyBrush", json!({"snapshot":source["snapshot"],"points":[[1,1]],"size":12,"hardness":100,"opacity":100})).unwrap();
        let pixels = engine.session.active().unwrap().doc.layer(target).unwrap().surface().unwrap();
        assert!((pixels.sample_channel(1, 1, 0) - 2.0).abs() < 1e-6);
        assert!((pixels.sample_channel(1, 1, 2) + 0.25).abs() < 1e-6);
    }
    #[test]
    fn mask_role_clones_exact_native_source_without_changing_live_mask_pixels_or_selection() {
        use photocraft_doc::LayerMask;
        use photocraft_geom::Rect;
        for depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
            let mut engine=Headless::new();let mut doc=Document::new("Mask history",Size::new(8,6),ColorMode::Rgb,depth);
            let mut layer=Layer::raster("Original mask",doc.pixel_format());let target=layer.id;
            layer.surface_mut().unwrap().fill_rect(Rect::new(0,0,8,6),&[0.8,0.4,0.2,1.0]);
            let mut original=LayerMask::reveal_all();original.surface=Surface::new(PixelFormat::new(ColorMode::Grayscale,depth,false));original.surface.fill_rect(Rect::new(-2,-1,9,8),&[0.31]);original.density=0.63;original.feather=1.25;original.enabled=false;original.linked=false;layer.mask=Some(original.clone());doc.layers.push(layer);engine.session.add_document(doc,None);engine.session.set_active_layer(Some(target));
            let saved=engine.session.execute("history.newSnapshot",json!({"name":"Original scalar"})).unwrap();
            let mut current=original.clone();current.surface.fill_rect(Rect::new(-2,-1,9,8),&[0.77]);current.density=0.82;current.feather=2.3;current.enabled=true;current.linked=true;
            let live=Arc::make_mut(&mut engine.session.active_mut().unwrap().doc);live.layer_mut(target).unwrap().mask=Some(current.clone());live.layer_mut(target).unwrap().surface_mut().unwrap().fill_rect(Rect::new(0,0,8,6),&[0.1,0.2,0.3,1.0]);let mut selection=Surface::new(PixelFormat::GRAY8);selection.fill_rect(Rect::new(1,2,7,5),&[0.7]);live.selection=Some(selection);
            let before=engine.session.active().unwrap().doc.clone();let params=json!({"snapshot":saved["snapshot"],"sourceLayer":target.0,"targetLayer":target.0,"target":"mask"});let result=bind(&mut engine,Path::new("unused"),&params).unwrap();
            assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));let st=engine.session.active().unwrap();let bound=&st.snapshots.iter().find(|value|json!(value.id)==result["snapshot"]).unwrap().doc;
            assert_eq!(bound.layer(target).unwrap().mask.as_ref(),Some(&original));assert_eq!(bound.layer(target).unwrap().surface(),before.layer(target).unwrap().surface());assert_eq!(bound.selection,before.selection);
            let old=bind(&mut engine,Path::new("unused"),&json!({"snapshot":saved["snapshot"],"sourceLayer":target.0,"targetLayer":target.0})).unwrap();let st=engine.session.active().unwrap();let pixels=&st.snapshots.iter().find(|value|json!(value.id)==old["snapshot"]).unwrap().doc;assert_eq!(pixels.layer(target).unwrap().mask.as_ref(),Some(&current));assert!(Arc::ptr_eq(&before,&st.doc));
            let count=st.snapshots.len();for role in [json!("channel"),json!(null),json!(true)]{let mut bad=params.clone();bad["target"]=role;assert!(bind(&mut engine,Path::new("unused"),&bad).is_err());}let mut missing=params.clone();missing["sourceLayer"]=json!(999999);assert!(bind(&mut engine,Path::new("unused"),&missing).is_err());assert_eq!(engine.session.active().unwrap().snapshots.len(),count);assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
        }
    }

}
