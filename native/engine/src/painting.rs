use photocraft_automation::Headless;
use photocraft_doc::{Layer, LayerContent, LayerId, PixelFormat, MAX_GROUP_DEPTH};
use photocraft_raster::Interrupt;
use serde_json::{Value, json};

/// Materialize only the Smart Object's content for later pixel operations.
/// Keep appearance on the existing container and retain the editable source.
pub fn target(engine: &mut Headless, params: &Value) -> Result<Value, String> {
    let id = LayerId(params["layer"].as_u64().ok_or("Choose a native paint target.")?);
    let active = engine.session.active().ok_or("Open the image before painting.")?;
    let doc = &active.doc;
    let original = doc.layer(id).ok_or("Restore the native paint target.")?;
    let locks = doc.effective_locks(id);
    if locks.all || locks.pixels { return Err("Unlock the selected layer before painting.".into()); }
    if matches!(original.content, LayerContent::Raster(_)) { return Ok(json!({"layer":id.0})); }
    if !matches!(original.content, LayerContent::Smart(_)) { return Err("Choose a pixel layer or Smart Object before painting.".into()); }
    let depth = doc.walk().into_iter().find(|(_, _, layer)| layer.id == id).map(|(path, _, _)| path.len()).ok_or("Restore the layer hierarchy.")?;
    if depth >= MAX_GROUP_DEPTH { return Err("Reduce the layer nesting before adding editable painting.".into()); }
    let original = original.clone();
    let rect = doc.bounds().union(&photocraft_engine::transform_cmds::transform_bounds(doc, &original));
    if rect.width() > 8192 || rect.height() > 8192 || u64::from(rect.width()) * u64::from(rect.height()) > 16_777_216 {
        return Err("Keep the deformed paint surface within the current 16-megapixel working budget.".into());
    }
    let mut isolated = (**doc).clone();
    isolated.layers = vec![Layer::new("Deformed paint source", original.content.clone())];
    let format = PixelFormat::new(doc.mode, doc.depth, true);
    let surface = photocraft_compose::composite_to_surface_with_interrupt(&isolated, rect, format, None, &Interrupt::cancel_only(&|| false))
        .map_err(|error| error.to_string())?;
    let mut pixels = Layer::new("Painted result", LayerContent::Raster(surface));
    pixels.locks.transparency = locks.transparency;
    let paint_id = pixels.id;
    let mut retained = Layer::new(format!("{} · retained Smart Object", original.name), original.content.clone());
    retained.visible = false;
    let content = Layer::group("Editable painting", vec![retained, pixels]).content;
    engine.session.edit("Prepare editable post-transform painting", move |doc, active| {
        let layer = doc.layer_mut(id).ok_or(photocraft_engine::EngineError::NoLayer(id))?;
        layer.content = content;
        layer.psd_blocks.retain(|(key, _)| !matches!(key, b"SoLd" | b"SoLE" | b"PlLd"));
        *active = Some(paint_id);
        Ok(())
    }).map_err(|error| error.to_string())?;
    Ok(json!({"layer":paint_id.0,"container":id.0}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{ColorMode, Document, LayerMask, SampleType, Size};
    use photocraft_geom::Rect;
    use photocraft_raster::Surface;
    use std::sync::Arc;

    fn fixture() -> (Headless, LayerId) {
        let mut engine = Headless::new();
        let mut doc = Document::new("Float paint source", Size::new(8,8), ColorMode::Rgb, SampleType::F32);
        let mut surface = Surface::new(PixelFormat::new(ColorMode::Rgb, SampleType::F32, true));
        surface.fill_rect(Rect::new(0,0,8,8), &[1.4,0.125,0.25,0.5]);
        let layer = Layer::new("Original", LayerContent::Raster(surface));let id = layer.id;
        doc.layers.push(layer);engine.session.add_document(doc,None);engine.session.set_active_layer(Some(id));
        (engine,id)
    }

    #[test]
    fn retained_source_and_paint_surface_preserve_float_pixels_and_outer_appearance() {
        let (mut engine, id) = fixture();
        let smart = engine.session.execute("layer.smartObjects.convertToSmartObject", json!({"layer":id.0})).unwrap();
        let id = LayerId(smart["layer"].as_u64().unwrap());
        engine.session.edit("Appearance", |doc,_| {
            let layer=doc.layer_mut(id).unwrap();layer.opacity=0.5;
            let mut mask=LayerMask::reveal_all();mask.surface.fill_rect(Rect::new(0,0,8,8),&[0.5]);layer.mask=Some(mask);Ok(())
        }).unwrap();
        let before=photocraft_compose::render(&engine.session.active().unwrap().doc,Rect::new(0,0,8,8));
        let result=target(&mut engine,&json!({"layer":id.0})).unwrap();
        let doc=&engine.session.active().unwrap().doc;
        let after=photocraft_compose::render(doc,Rect::new(0,0,8,8));assert_eq!(before.px,after.px);
        let paint=doc.layer(LayerId(result["layer"].as_u64().unwrap())).unwrap().surface().unwrap();
        for (actual,expected) in paint.read_region(Rect::new(4,4,5,5)).iter().zip([1.4,0.125,0.25,0.5]) {assert!((actual-expected).abs()<1e-6,"Retain unclamped native float samples: {actual} vs {expected}");}
        assert_eq!(doc.layer(id).unwrap().opacity,0.5);assert!(doc.layer(id).unwrap().mask.is_some());
        assert!(doc.walk().iter().any(|(_,_,layer)| matches!(layer.content,LayerContent::Smart(_))&&!layer.visible));
        engine.session.edit("Restore retained source", |doc,_| {
            let LayerContent::Group(group)=&mut doc.layer_mut(id).unwrap().content else {panic!("Keep the paint container")};
            for layer in &mut group.children {layer.visible=matches!(layer.content,LayerContent::Smart(_));}
            Ok(())
        }).unwrap();
        assert_eq!(before.px,photocraft_compose::render(&engine.session.active().unwrap().doc,Rect::new(0,0,8,8)).px,"The retained source must recover the original appearance without applying opacity or masks twice.");
    }

    #[test]
    fn pixel_passthrough_and_invalid_or_locked_targets_do_not_mutate_the_document() {
        let (mut engine,id)=fixture();let before=engine.session.active().unwrap().doc.clone();
        assert_eq!(target(&mut engine,&json!({"layer":id.0})).unwrap()["layer"],id.0);
        assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
        for params in [json!({}),json!({"layer":999999})] {assert!(target(&mut engine,&params).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));}
        engine.session.edit("Lock", |doc,_| {doc.layer_mut(id).unwrap().locks.pixels=true;Ok(())}).unwrap();
        let locked=engine.session.active().unwrap().doc.clone();assert!(target(&mut engine,&json!({"layer":id.0})).is_err());assert!(Arc::ptr_eq(&locked,&engine.session.active().unwrap().doc));
    }
}
