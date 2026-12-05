use photocraft_automation::Headless;
use photocraft_doc::{Document, LayerContent, SmartObject, SmartSource};
use photocraft_engine::{EngineError, smart_cmds};
use photocraft_psd::descriptor::{Descriptor, UnicodeString, Value as D};
use serde_json::{Value, json};
use std::sync::Arc;

const TEMPLATE: &str = "__puppetPsd";
const SETTINGS: &str = "canvasPuppetSettings";

fn bad(message: impl Into<String>) -> EngineError { EngineError::Other(message.into()) }
fn unhex(text: &str) -> Result<Vec<u8>, EngineError> {
    if text.len()>8*1024*1024 || !text.len().is_multiple_of(2) {return Err(bad("Keep Puppet Warp PSD metadata within the native data budget."));}
    text.as_bytes().chunks_exact(2).map(|pair| {
        let digit=|v:u8| match v {b'0'..=b'9'=>Some(v-b'0'),b'a'..=b'f'=>Some(v-b'a'+10),b'A'..=b'F'=>Some(v-b'A'+10),_=>None};
        Ok(digit(pair[0]).ok_or_else(|| bad("Restore valid Puppet Warp PSD metadata."))?*16+digit(pair[1]).ok_or_else(|| bad("Restore valid Puppet Warp PSD metadata."))?)
    }).collect()
}
fn clean(params: &Value) -> Result<Value, EngineError> {
    let warp=photocraft_engine::distort_cmds::puppet_params("edit.puppetWarp",params)?;
    if warp.pins.is_empty() || warp.pins.len()>64 || warp.pins.iter().any(|p| p.src.iter().chain(&p.dst).any(|v| v.abs()>1_000_000.0)) {
        return Err(bad("Use 1–64 finite, bounded Puppet Warp pins for editable PSD export."));
    }
    let interpolation=params["interpolation"].as_str().unwrap_or("bicubic");
    if !["nearest","bilinear","bicubic"].contains(&interpolation) {return Err(bad("Choose a supported Puppet Warp interpolation."));}
    let mut value=serde_json::to_value(warp).map_err(|error| bad(error.to_string()))?;
    value["interpolation"]=json!(interpolation);Ok(value)
}
fn doubles(values: impl IntoIterator<Item=f64>) -> D {D::List(values.into_iter().map(D::Double).collect())}

fn item(doc: &Document, smart: &SmartObject, index: usize) -> Result<Value, EngineError> {
    let params=clean(&smart.smart_filters[index].params)?;
    let warp=photocraft_engine::distort_cmds::puppet_params("edit.puppetWarp",&params)?;
    let source=smart_cmds::render_below_filter(doc,smart,index)?.ok_or_else(|| bad("Restore the embedded Smart Object source before exporting Puppet Warp."))?;
    let bounds=source.content_bounds();
    if bounds.is_empty() || u64::from(bounds.width())*u64::from(bounds.height())>16_777_216 {return Err(bad("Export a nonempty Puppet Warp surface within the current 16-megapixel budget."));}
    let (solver,deformed,order)=photocraft_algo::puppet::deform(&source,bounds,&warp,photocraft_algo::puppet::ITERATIONS);
    let mesh=solver.mesh;
    if deformed.iter().flatten().any(|v| !v.is_finite()) {return Err(bad("Keep Puppet Warp output finite before PSD export."));}
    let limits=deformed.iter().fold([f64::INFINITY,f64::INFINITY,f64::NEG_INFINITY,f64::NEG_INFINITY],|mut b,p| {b[0]=b[0].min(p[0]);b[1]=b[1].min(p[1]);b[2]=b[2].max(p[0]);b[3]=b[3].max(p[1]);b});
    let width=(limits[2]-limits[0]).ceil();let height=(limits[3]-limits[1]).ceil();
    if width>8192. || height>8192. || width*height>16_777_216. {return Err(bad("Keep Puppet Warp PSD output within the current 16-megapixel working budget."));}
    if mesh.verts.is_empty() || mesh.verts.len()>65536 || mesh.tris.len()>131072 {return Err(bad("Reduce Puppet Warp mesh density before PSD export."));}
    let encoded_points=|points:&[[f64;2]]| -> Result<D,EngineError> {
        if points.iter().flatten().any(|value| !(*value as f32).is_finite()) {return Err(bad("Keep Puppet Warp mesh coordinates finite."));}
        Ok(D::RawData(points.iter().flatten().flat_map(|value| (*value as f32).to_le_bytes()).collect()))
    };
    let triangles=order.iter().flat_map(|&i| mesh.tris[i].iter().flat_map(|&v| (v as i32).to_le_bytes())).collect();
    let pin_indices=warp.pins.iter().map(|pin| mesh.verts.iter().enumerate().min_by(|(_,a),(_,b)| {
        let distance=|p:&[f64;2]| (p[0]-pin.src[0]).powi(2)+(p[1]-pin.src[1]).powi(2);
        distance(a).total_cmp(&distance(b))
    }).map(|(index,_)| index).ok_or_else(|| bad("Restore the Puppet Warp mesh."))).collect::<Result<Vec<_>,_>>()?;
    let offsets=warp.pins.iter().zip(&pin_indices).flat_map(|(pin,&index)| [pin.src[0]-mesh.verts[index][0],pin.src[1]-mesh.verts[index][1]]);
    let shape=Descriptor::new("puppetShape")
        .with("rigidType",D::Boolean(true))
        .with("originalVertexArray",encoded_points(&mesh.verts)?)
        .with("deformedVertexArray",encoded_points(&deformed)?)
        .with("indexArray",D::RawData(triangles))
        .with("PinP",doubles(warp.pins.iter().flat_map(|p| p.src)))
        .with("posFinalPins",doubles(warp.pins.iter().flat_map(|p| p.dst)))
        .with("pinVertexIndices",doubles(pin_indices.iter().map(|&v| v as f64)))
        .with("pinOffsets",doubles(offsets))
        .with("meshExpansion",D::Double(warp.expansion));
    let (name,bytes)=smart_cmds::source_bytes(&doc.metadata,&smart.source).ok_or_else(|| bad("Restore the embedded source before writing its placement."))?;
    let image=smart_cmds::source_image(&name,&bytes,doc.pixel_format())?;
    let spec=photocraft_io::smart_map::PlacedSpec{idnt:"canvas",placed:"canvas",transform:smart.transform,perspective:smart.perspective,size:(f64::from(image.bounds.width()),f64::from(image.bounds.height())),dpi:72.,warp:smart.warp.as_ref(),filter_fx:None};
    let mut warnings=Vec::new();
    let placed=photocraft_io::smart_map::sold_descriptor(&photocraft_io::smart_map::sold_bytes(None,&spec,&mut warnings)).ok_or_else(|| bad("Restore a valid Smart Object placement."))?;
    if !warnings.is_empty() {return Err(bad(format!("Review Puppet Warp placement before export: {}",warnings.join("; "))));}
    let Some(D::List(quad))=placed.get("nonAffineTransform") else {return Err(bad("Restore all four Smart Object placement corners."))};
    if quad.len()!=8 {return Err(bad("Restore all four Smart Object placement corners."));}
    let mut filter=Descriptor::new("rigidTransform").with("rigidType",D::Boolean(true)).with("puppetShapeList",D::List(vec![D::Descriptor(shape)]));
    for i in 0..4 {filter=filter.with(&format!("PuX{i}"),quad[2*i].clone()).with(&format!("PuY{i}"),quad[2*i+1].clone());}
    let metadata=serde_json::to_vec(&json!({"version":1,"params":params})).map_err(|error| bad(error.to_string()))?;
    let descriptor=Descriptor::new("filterFX").with("Nm  ",D::Text(UnicodeString::new_nul("Puppet Warp"))).with("enab",D::Boolean(true)).with("hasoptions",D::Boolean(true)).with("filterID",D::Integer(973)).with("Fltr",D::Descriptor(filter)).with(SETTINGS,D::RawData(metadata));
    // Reuse the upstream reader to construct the same canonical mesh parameters
    // its writer validates, rather than maintaining a second mesh JSON parser.
    let canonical=photocraft_io::smart_map::filter_from_item(&descriptor);
    if canonical.command!="layer.smartObjects.puppetWarp" {return Err(bad("The PSD writer could not retain the Puppet Warp mesh."));}
    Ok(canonical.params)
}


pub(crate) type Rewrite = fn(&mut Document,u32,&mut u64) -> Result<usize,EngineError>;

pub(crate) fn rewrite_sources(doc: &mut Document, depth:u32, remaining:&mut u64, rewrite:Rewrite) -> Result<usize,EngineError> {
    let snapshot=doc.clone();let mut updates=Vec::new();let mut count=0;
    for (_,_,layer) in snapshot.walk() {
        let LayerContent::Smart(smart)=&layer.content else {continue};
        // Resolve only embedded bytes; a linked path never grants disk access.
        let source=match &smart.source {
            SmartSource::Embedded{file_name,bytes}=>Some((file_name.clone(),bytes.clone())),
            SmartSource::Linked{path}=>photocraft_io::linked::find_linked_file(&snapshot.metadata,path).map(|file| (file.file_name,Arc::new(file.bytes)))
        };
        let Some((name,bytes))=source else {continue};
        let native=photocraft_format::is_pcraft(&bytes);
        if !native && !photocraft_io::is_psd(&bytes) {continue;}
        if depth>=8 || bytes.len()>128*1024*1024 || *remaining==0 {return Err(bad("Reduce embedded-document depth or size before exporting editable Puppet Warp."));}
        let (mut nested,warnings,charge)=if native {
            let options=photocraft_format::LoadOptions{max_total_bytes:*remaining,max_blob_bytes:128*1024*1024,max_canvas_side:8192,max_canvas_pixels:16_777_216,..Default::default()};
            let (nested,charge)=photocraft_format::load_from_bytes_measured(&bytes,&options).map_err(|error| bad(error.to_string()))?;
            (nested,Vec::new(),charge)
        } else {
            let options=photocraft_io::ImportOptions{psd_max_pixel_bytes:*remaining,..Default::default()};
            let imported=photocraft_io::import_with_options(&name,&bytes,&options).map_err(|error| bad(error.to_string()))?;
            let mut charge=bytes.len() as u64;
            imported.document.for_each_surface(|surface| {charge=charge.saturating_add(photocraft_raster::stored_tiles_bytes(surface.tile_count() as u64,&surface.format()));});
            (imported.document,imported.warnings,charge)
        };
        *remaining=remaining.checked_sub(charge).ok_or_else(|| bad("Embedded Puppet Warp documents exceed the shared native decoding budget."))?;
        let changed=rewrite(&mut nested,depth+1,remaining)?;
        if changed==0 {continue;}
        if !warnings.is_empty() {return Err(bad(format!("Review embedded-document warnings before rewriting Puppet Warp: {}",warnings.join("; "))));}
        let bytes=photocraft_format::save_to_bytes(&nested,&Default::default()).map_err(|error| bad(error.to_string()))?;
        if bytes.len()>128*1024*1024 {return Err(bad("Keep the rewritten embedded source within the current 128 MiB file budget."));}
        let stem=name.rsplit_once('.').map_or(name.as_str(),|(stem,_)| stem);
        updates.push((layer.id,SmartSource::Embedded{file_name:format!("{stem}.pcraft"),bytes:Arc::new(bytes)}));count+=changed;
    }
    for (id,source) in updates {
        let LayerContent::Smart(smart)=&mut doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore the embedded Smart Object."))};
        smart.source=source;
    }
    Ok(count)
}

fn prepare_document(doc:&mut Document,depth:u32,remaining:&mut u64) -> Result<usize,EngineError> {
    let snapshot=doc.clone();let mut updates=Vec::new();
    for (_,_,layer) in snapshot.walk() {
        let LayerContent::Smart(smart)=&layer.content else {continue};
        for (index,filter) in smart.smart_filters.iter().enumerate() {
            if filter.command=="edit.puppetWarp" {updates.push((layer.id,index,item(&snapshot,smart,index)?));}
        }
    }
    let count=updates.len()+rewrite_sources(doc,depth,remaining,prepare_document)?;
    for (id,index,params) in updates {
        let LayerContent::Smart(smart)=&mut doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore the Smart Object before exporting its filters."))};
        smart.smart_filters[index].command="layer.smartObjects.puppetWarp".into();smart.smart_filters[index].params=params;
    }
    Ok(count)
}

fn restore_document(doc:&mut Document,depth:u32,remaining:&mut u64) -> Result<usize,EngineError> {
    let mut updates=Vec::new();
    for (_,_,layer) in doc.walk() {
        let LayerContent::Smart(smart)=&layer.content else {continue};
        for (index,filter) in smart.smart_filters.iter().enumerate() {
            if filter.command!="layer.smartObjects.puppetWarp" {continue;}
            let Some(text)=filter.params[TEMPLATE].as_str() else {continue};
            let descriptor=Descriptor::from_bytes(&unhex(text)?).map_err(|error| bad(error.to_string()))?;
            let Some(D::RawData(bytes))=descriptor.get(SETTINGS) else {continue};
            if !descriptor.class_id.is("filterFX") || !matches!(descriptor.get("Fltr"),Some(D::Descriptor(filter)) if filter.class_id.is("rigidTransform")) {return Err(bad("Restore a valid Puppet Warp descriptor before applying Canvas settings."));}
            if bytes.len()>128*1024 {return Err(bad("Keep retained Puppet Warp settings within 128 KiB."));}
            let metadata:Value=serde_json::from_slice(bytes).map_err(|error| bad(error.to_string()))?;
            if metadata["version"]!=1 {return Err(bad("Update Canvas before opening these Puppet Warp settings."));}
            updates.push((layer.id,index,clean(&metadata["params"])?));
        }
    }
    let count=updates.len()+rewrite_sources(doc,depth,remaining,restore_document)?;
    for (id,index,params) in updates {
        let LayerContent::Smart(smart)=&mut doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore the imported Smart Object."))};
        smart.smart_filters[index].command="edit.puppetWarp".into();smart.smart_filters[index].params=params;
    }
    Ok(count)
}

pub fn prepare(engine:&mut Headless) -> Result<Value,String> {
    let mut count=0;
    engine.session.edit("Prepare editable Puppet Warp PSD filters",|doc,_| {
        count=prepare_document(doc,0,&mut (512*1024*1024))?;Ok(())
    }).map_err(|error| error.to_string())?;
    Ok(json!({"filters":count}))
}

pub fn restore(engine:&mut Headless) -> Result<Value,String> {
    let mut count=0;
    engine.session.edit("Restore Canvas Puppet Warp settings",|doc,_| {
        count=restore_document(doc,0,&mut (512*1024*1024))?;Ok(())
    }).map_err(|error| error.to_string())?;
    Ok(json!({"filters":count}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{ColorMode,Layer,SampleType,Size};
    use photocraft_geom::Rect;
    use photocraft_raster::Surface;

    fn fixture()->(Headless,photocraft_doc::LayerId) {
        let mut engine=Headless::new();let mut doc=Document::new("Puppet PSD",Size::new(32,24),ColorMode::Rgb,SampleType::F32);
        let mut pixels=Surface::new(doc.pixel_format());pixels.fill_rect(Rect::new(4,4,28,20),&[0.2,0.4,0.6,1.]);
        let layer=Layer::new("Source",LayerContent::Raster(pixels));let id=layer.id;doc.layers.push(layer);engine.session.add_document(doc,None);engine.session.set_active_layer(Some(id));
        let result=engine.session.execute("layer.smartObjects.convertToSmartObject",json!({"layer":id.0})).unwrap();let id=photocraft_doc::LayerId(result["layer"].as_u64().unwrap());
        engine.session.execute("edit.puppetWarp",json!({"layer":id.0,"pins":[{"src":[12,12],"dst":[15,13],"rotate":12,"depth":2}],"mode":"rigid","density":"fewer","expansion":3})).unwrap();(engine,id)
    }
    fn encoded(descriptor:&Descriptor)->String {descriptor.to_bytes().iter().map(|byte| format!("{byte:02x}")).collect()}
    fn change_template(engine:&mut Headless,id:photocraft_doc::LayerId,edit:impl FnOnce(&mut Descriptor)) {
        engine.session.edit("Edit PSD test metadata",|doc,_| {
            let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else {panic!("Retain the Smart Object")};
            let mut descriptor=Descriptor::from_bytes(&unhex(smart.smart_filters[0].params[TEMPLATE].as_str().unwrap()).unwrap()).unwrap();edit(&mut descriptor);smart.smart_filters[0].params[TEMPLATE]=json!(encoded(&descriptor));Ok(())
        }).unwrap();
    }

    #[test]
    fn native_descriptor_contains_mesh_and_restores_solver_settings_without_pixel_changes() {
        let (mut engine,id)=fixture();let before=photocraft_compose::render(&engine.session.active().unwrap().doc,Rect::new(0,0,32,24)).into_px();
        assert_eq!(prepare(&mut engine).unwrap()["filters"],1);
        let doc=&engine.session.active().unwrap().doc;let LayerContent::Smart(smart)=&doc.layer(id).unwrap().content else {panic!("Retain the Smart Object")};
        let descriptor=photocraft_io::smart_map::item_for_filter(&smart.smart_filters[0]).unwrap();assert!(matches!(descriptor.get("Fltr"),Some(D::Descriptor(d)) if d.class_id.is("rigidTransform")));assert!(matches!(descriptor.get("filterID"),Some(D::Integer(973))));assert!(smart.smart_filters[0].params["mesh"]["tris"].as_array().unwrap().len()>1);
        assert_eq!(restore(&mut engine).unwrap()["filters"],1);let doc=&engine.session.active().unwrap().doc;let LayerContent::Smart(smart)=&doc.layer(id).unwrap().content else {panic!("Retain the Smart Object")};assert_eq!(smart.smart_filters[0].command,"edit.puppetWarp");assert_eq!(smart.smart_filters[0].params["pins"][0]["rotate"].as_f64(),Some(12.));assert_eq!(smart.smart_filters[0].params["pins"][0]["depth"],2);assert_eq!(before,photocraft_compose::render(doc,Rect::new(0,0,32,24)).px);
    }

    #[test]
    fn foreign_templates_are_preserved_and_invalid_canvas_metadata_is_atomic() {
        let (mut engine,id)=fixture();prepare(&mut engine).unwrap();
        change_template(&mut engine,id,|d| d.items.retain(|(key,_)| !key.is(SETTINGS)));
        let prior=engine.session.active().unwrap().doc.clone();assert_eq!(restore(&mut engine).unwrap()["filters"],0);
        assert_eq!(prior.layer(id).unwrap().content,engine.session.active().unwrap().doc.layer(id).unwrap().content);
        change_template(&mut engine,id,|d| d.items.push((photocraft_psd::descriptor::Id::new(SETTINGS),D::RawData(br#"{"version":2,"params":{}}"#.to_vec()))));
        let prior=engine.session.active().unwrap().doc.clone();assert!(restore(&mut engine).is_err());assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
    }

    #[test]
    fn preparing_psd_does_not_read_an_ambient_linked_source() {
        let (mut engine,id)=fixture();let LayerContent::Smart(smart)=&engine.session.active().unwrap().doc.layer(id).unwrap().content else {panic!("Retain the Smart Object")};
        let SmartSource::Embedded{bytes,..}=&smart.source else {panic!("Start with embedded test data")};
        let path=std::env::temp_dir().join(format!("canvas-psd-linked-{}-{}.pcraft",std::process::id(),id.0));std::fs::write(&path,bytes.as_slice()).unwrap();
        engine.session.edit("Linked test source",|doc,_| {let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else {panic!("Retain the Smart Object")};smart.source=SmartSource::Linked{path:path.to_string_lossy().into_owned()};Ok(())}).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();let result=prepare(&mut engine);let unchanged=Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc);std::fs::remove_file(path).unwrap();assert!(result.is_err());assert!(unchanged);
    }
}
