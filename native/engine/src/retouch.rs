use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, Format, Image};
use photocraft_doc::{DocId, Layer, LayerContent, LayerId, LayerMask, PixelFormat, Rect, Size};
use serde_json::{Value, json};
use std::path::Path;

/// Sample an immutable native scene while painting the current destination's pixels.
pub fn paint(engine: &mut Headless, root: &Path, params: &Value) -> Result<Value, String> {
    let command = params["command"].as_str().ok_or("Choose a retouch command.")?;
    if !["paint.cloneStamp", "paint.healingBrush", "paint.spotHealing", "paint.remove", "paint.patch", "paint.contentAwareMove"].contains(&command) {
        return Err("Choose a supported retained-source retouch command.".into());
    }
    let scope = params["scope"].as_str().ok_or("Choose the sampling layer scope.")?;
    if !["current layer", "current and below", "all layers"].contains(&scope) { return Err("Choose a listed sampling layer scope.".into()); }
    let target = LayerId(params["targetLayer"].as_u64().ok_or("Choose the current pixel target.")?);
    let current = engine.session.active_index().ok_or("Open an image before retouching.")?;
    let destination = engine.session.active().ok_or("Keep the destination image open.")?.doc.clone();
    let locks = destination.effective_locks(target);
    if locks.all || locks.pixels { return Err("Unlock the destination pixel layer before retouching.".into()); }
    let pixels = destination.layer(target).and_then(|l| l.surface()).cloned().ok_or("Choose a pixel layer before retouching.")?;
    let original_format = pixels.format();
    let source = crate::history::load(engine, root, params["path"].as_str().ok_or("Restore the retained sampling checkpoint.")?, &destination)?;
    let mut doc = (*source).clone(); doc.id = DocId::fresh(); doc.selection = destination.selection.clone();
    let source_layer = params["sourceLayer"].as_u64().map(LayerId);
    if scope == "current layer" {
        let raw = source_layer.and_then(|id| doc.layer(id)).and_then(|l| l.surface()).cloned().ok_or("Restore the selected pixel source.")?;
        doc.layers = vec![Layer::new("Retained pixel source", LayerContent::Raster(raw))];
    } else if let Some(crop) = params["crop"].as_array() {
        if crop.len() != 4 { return Err("Restore a four-value source crop.".into()); }
        let values: Result<Vec<i32>, _> = crop.iter().map(|v| v.as_i64().filter(|n| (0..=4096).contains(n)).map(|n| n as i32).ok_or("Use a sampling crop inside the qualified 4096-pixel bounds.")).collect();
        let v = values?; if v[2] < 1 || v[3] < 1 || v[0] + v[2] > 4096 || v[1] + v[3] > 4096 { return Err("Use a positive sampling canvas up to 4096 pixels per side.".into()); }
        let mut clip = Layer::group("Retained sampling crop", std::mem::take(&mut doc.layers));
        let mut mask = LayerMask::hide_all();
        mask.surface.write_region(Rect::new(v[0], v[1], v[0]+v[2], v[1]+v[3]), &vec![1.0; (v[2]*v[3]) as usize]);
        clip.mask = Some(mask); doc.layers.push(clip);
        doc.size = Size::new(doc.size.width.max((v[0]+v[2]) as u32), doc.size.height.max((v[1]+v[3]) as u32));
    }
    if scope == "current and below" {
        let source_id = source_layer.ok_or("Restore the retained source layer order.")?;
        let walk: Vec<_> = doc.walk().into_iter().map(|(path, _, layer)| (path, layer.id)).collect();
        let position = walk.iter().position(|(_, id)| *id == source_id).ok_or("Restore the retained source layer.")?;
        for (path, _) in &walk[position + 1..] {
            if let Some(layer) = doc.layer_at_mut(path) { layer.visible = false; }
        }
    }
    fn unlock_sources(layers: &mut [Layer]) {
        for layer in layers {
            layer.locks = Default::default();
            if let LayerContent::Group(children) = &mut layer.content { unlock_sources(&mut children.children); }
        }
    }
    unlock_sources(&mut doc.layers);
    // The destination must not contribute to the frozen sampling composite.
    let format = PixelFormat::new(original_format.mode, original_format.sample, true);
    let mut layer = Layer::new("Retouch destination", LayerContent::Raster(if original_format == format { pixels } else { pixels.convert(format) }));
    layer.opacity = 0.0; layer.locks.transparency = locks.transparency || !original_format.alpha;
    let id = layer.id; doc.layers.push(layer);
    let index = engine.session.add_document(doc, None);
    engine.session.set_active_layer(Some(id));
    let result = (|| {
        let mut options = params["options"].as_object().cloned().ok_or("Restore the retained stroke options.")?;
        options.insert("layer".into(), json!(id.0));
        options.insert("sampleLayer".into(), json!("all"));
        options.insert("sampleAllLayers".into(), json!(true));
        // The pinned content-aware Patch kernel fills its current selection from the offset.
        // Destination mode translates that selection and samples back from the original source.
        if command == "paint.patch" && options.get("contentAware").and_then(Value::as_bool) == Some(true) && options.get("mode").and_then(Value::as_str) == Some("destination") {
            let offset = options.get("offset").and_then(Value::as_array).filter(|v| v.len() == 2).ok_or("Restore the Patch drag offset.")?;
            let coordinate = |v: &Value| v.as_i64().filter(|v| (-200000..=200000).contains(v)).map(|v| v as i32).ok_or("Use a bounded whole-pixel Patch offset.");
            let (dx, dy) = (coordinate(&offset[0])?, coordinate(&offset[1])?);
            engine.session.edit("Patch destination selection", |doc, _| {
                let selected = doc.selection.as_ref().ok_or_else(|| photocraft_engine::EngineError::Other("Select the source region before patching its destination.".into()))?;
                if !destination.bounds().contains_rect(&selected.content_bounds().intersect(&destination.bounds()).translate(dx,dy)) { return Err(photocraft_engine::EngineError::Other("Keep the dragged Patch destination inside the retained image canvas.".into())); }
                doc.selection = Some(selected.translated(dx, dy, selected.content_bounds()));
                Ok(())
            }).map_err(|e| e.to_string())?;
            options.insert("mode".into(), json!("source")); options.insert("offset".into(), json!([-dx,-dy]));
        }
        let mut result = engine.session.execute(command, Value::Object(options)).map_err(|e| e.to_string())?;
        if ["paint.patch", "paint.contentAwareMove"].contains(&command) && params["returnSelection"].as_bool() == Some(true) {
            let active = engine.session.active().ok_or("Keep the corrected region open.")?;
            let selected = active.doc.selection.as_ref().ok_or("The native region operation did not retain a selection.")?;
            let (width,height) = (destination.size.width,destination.size.height);
            let mut pixels = vec![255u8; width as usize * height as usize * 4];
            for y in 0..height { for x in 0..width { pixels[((y*width+x)*4+3) as usize] = (selected.sample_channel(x as i32,y as i32,0).clamp(0.0,1.0)*255.0).round() as u8; } }
            let image = Image::from_u8(width,height,ChannelLayout::Rgba,pixels).map_err(|e| e.to_string())?;
            let encoded = photocraft_codecs::encode(&image,Format::Png,&Default::default()).map_err(|e| e.to_string())?;
            result["selection"] = json!({"width":width,"height":height,"mime":"image/png","base64":base64::engine::general_purpose::STANDARD.encode(encoded)});
        }
        if command == "paint.patch" && params["options"]["mode"] == "destination" { result["offset"] = params["options"]["offset"].clone(); }
        let surface = engine.session.active().and_then(|s| s.doc.layer(id)).and_then(|l| l.surface()).cloned().ok_or("The native retouch result is unavailable.")?;
        Ok::<_, String>((surface, result))
    })();
    engine.close(Some(index)).map_err(|e| e.to_string())?;
    if !engine.session.set_active(current) { return Err("The destination changed while retouching; preserve the source and retry.".into()); }
    let (surface, result) = result?;
    engine.session.edit("Retained-source retouch", |doc, _| {
        let layer = doc.layer_mut(target).ok_or(photocraft_engine::EngineError::NoLayer(target))?;
        layer.content = LayerContent::Raster(if surface.format() == original_format { surface } else { surface.convert(original_format) });
        Ok(())
    }).map_err(|e| e.to_string())?;
    Ok(result)
}
