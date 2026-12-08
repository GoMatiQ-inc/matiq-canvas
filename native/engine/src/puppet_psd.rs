use photocraft_automation::Headless;
use photocraft_doc::{Document, LayerContent, SmartObject, SmartSource};
use photocraft_engine::{EngineError, smart_cmds};
use photocraft_psd::descriptor::{Descriptor, UnicodeString, Value as D};
use serde_json::{Value, json};
use std::sync::Arc;

const TEMPLATE: &str = "__puppetPsd";
const SETTINGS: &str = "canvasPuppetSettings";
const SOLVER: &str = "__canvasPuppetSolver";

fn bad(message: impl Into<String>) -> EngineError { EngineError::Other(message.into()) }
fn unhex(text: &str,label:&str) -> Result<Vec<u8>, EngineError> {
    if text.len()>8*1024*1024 || !text.len().is_multiple_of(2) {return Err(bad(format!("Keep {label} PSD metadata within the native data budget.")));}
    text.as_bytes().chunks_exact(2).map(|pair| {
        let digit=|v:u8| match v {b'0'..=b'9'=>Some(v-b'0'),b'a'..=b'f'=>Some(v-b'a'+10),b'A'..=b'F'=>Some(v-b'A'+10),_=>None};
        Ok(digit(pair[0]).ok_or_else(|| bad(format!("Restore valid {label} PSD metadata.")))?*16+digit(pair[1]).ok_or_else(|| bad(format!("Restore valid {label} PSD metadata.")))?)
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
    value["interpolation"]=json!(interpolation);
    if params.get("mesh").is_some(){
        let (mesh,deformed)=validated_mesh(params)?;
        value=json!({"pins":params["pins"],"mesh":params["mesh"],"interpolation":interpolation});
        if let Some(settings)=params.get(SOLVER){value[SOLVER]=clean_solver(settings)?;}
        if mesh.verts.len()!=deformed.len(){return Err(bad("Restore matching Puppet mesh vertices."));}
    }
    Ok(value)
}
fn clean_solver(params:&Value)->Result<Value,EngineError>{
    let mut value=params.clone();if let Some(o)=value.as_object_mut(){o.remove("mesh");o.remove(SOLVER);o.remove(TEMPLATE);}
    clean(&value)
}
fn validated_mesh(params:&Value)->Result<(photocraft_algo::puppet::PuppetMesh,Vec<[f64;2]>),EngineError>{
    let (mesh,deformed)=photocraft_engine::distort_cmds::stored_puppet_mesh(params).ok_or_else(||bad("Restore the exact stored Puppet mesh and its unchanged pins without solver overrides."))?;
    if mesh.verts.len()<3||mesh.verts.len()>8192||deformed.len()!=mesh.verts.len()||mesh.tris.is_empty()||mesh.tris.len()>16384||mesh.tris.iter().flatten().any(|&i|i>=mesh.verts.len())||mesh.verts.iter().chain(&deformed).flatten().any(|v|!v.is_finite()||v.abs()>100000.){return Err(bad("Keep editable Puppet geometry within 8192 finite vertices, 16384 valid triangles and bounded document coordinates."));}
    // Keep the same drawing-work admission as pinned puppet::warp_with_mesh: rejected
    // stored triangles must not silently turn an inverse pose into a fresh solver run.
    let limits=deformed.iter().fold([f64::INFINITY,f64::INFINITY,f64::NEG_INFINITY,f64::NEG_INFINITY],|mut b,p|{b[0]=b[0].min(p[0]);b[1]=b[1].min(p[1]);b[2]=b[2].max(p[0]);b[3]=b[3].max(p[1]);b});
    let area=(limits[2]-limits[0]+1.)*(limits[3]-limits[1]+1.);
    let covered: f64=mesh.tris.iter().map(|t|{let p=t.map(|i|deformed[i]);let x=p.iter().map(|p|p[0]).fold(f64::NEG_INFINITY,f64::max)-p.iter().map(|p|p[0]).fold(f64::INFINITY,f64::min)+1.;let y=p.iter().map(|p|p[1]).fold(f64::NEG_INFINITY,f64::max)-p.iter().map(|p|p[1]).fold(f64::INFINITY,f64::min)+1.;x*y}).sum();
    if area>photocraft_algo::puppet::MAX_WARP_PIXELS||covered>16.*area{return Err(bad("Reduce stored Puppet triangle coverage before retaining an inverse path mesh."));}
    Ok((mesh,deformed))
}
pub fn mesh(engine:&Headless,params:&Value)->Result<Value,String>{
    let active=engine.session.active().ok_or("Open a native document before resolving Puppet geometry.")?;
    let doc=&active.doc;let layer=params["layer"].as_u64().ok_or("Choose the retained Puppet layer.")?;
    if u64::from(doc.size.width)*u64::from(doc.size.height)>16_777_216{return Err("Keep inverse Puppet path editing within a sixteen-megapixel document.".into());}
    let LayerContent::Smart(smart)=&doc.layer(photocraft_doc::LayerId(layer)).ok_or("Restore the retained Puppet layer.")?.content else{return Err("Resolve Puppet geometry on its retained Smart Object.".into())};
    if smart.smart_filters.len()>64||smart.cache.as_ref().is_none_or(|s|{let b=s.content_bounds();b.is_empty()||u64::from(b.width())*u64::from(b.height())>16_777_216}){return Err("Keep the retained Puppet surface within sixteen megapixels and sixty-four native filters.".into());}
    let index=params["index"].as_u64().filter(|i|*i<smart.smart_filters.len() as u64).ok_or("Choose the retained Puppet filter index.")? as usize;
    let filter=&smart.smart_filters[index];
    if !smart.filters_enabled||smart.filter_mask.is_some()||!filter.visible||filter.opacity!=1.||filter.blend!=photocraft_color::BlendMode::Normal||!matches!(filter.command.as_str(),"edit.puppetWarp"|"layer.smartObjects.puppetWarp"){return Err("Keep linked Puppet geometry on a fully enabled, unmasked native Puppet filter.".into());}
    let placed=photocraft_engine::distort_cmds::placed_puppet_params(&filter.command,&filter.params,smart);
    // A stored field is already the renderer's Float64 geometry; PSD rounding belongs to export.
    let canonical=if placed.get("mesh").is_some(){clean(&placed)}else{item(doc,smart,index)}.map_err(|e|e.to_string())?;
    let mut retained=json!({"pins":canonical["pins"],"mesh":canonical["mesh"],"interpolation":filter.params["interpolation"].as_str().unwrap_or("bicubic")});
    retained["mesh"]["placement"]=smart.placement_json();
    retained[SOLVER]=if let Some(value)=filter.params.get(SOLVER){clean_solver(value)}else{clean_solver(&filter.params)}.map_err(|e|e.to_string())?;
    validated_mesh(&retained).map_err(|e|e.to_string())?;
    if serde_json::to_vec(&retained).map_err(|e|e.to_string())?.len()>4*1024*1024{return Err("Reduce retained Puppet mesh metadata below four MiB.".into());}
    Ok(json!({"version":1,"params":retained,"placement":smart.placement_json()}))
}

/// Capture the pinned control surface without changing a document or solving sampled substitutes.
pub fn warp(params:&Value)->Result<Value,String>{
    let frame=params["frame"].as_array().filter(|v|v.len()==4).ok_or("Retain the exact source rectangle before capturing Warp controls.")?;
    let mut bounds=[0.;4];for (i,v) in frame.iter().enumerate(){bounds[i]=v.as_f64().filter(|v|v.is_finite()&&v.abs()<=100000.).ok_or("Keep Warp source coordinates finite and bounded.")?;}
    if bounds[2]-bounds[0]<1e-6||bounds[3]-bounds[1]<1e-6{return Err("Keep the retained Warp source rectangle nonempty and finite.".into());}
    if serde_json::to_vec(&params["params"]).map_err(|e|e.to_string())?.len()>1024*1024{return Err("Keep exact Warp controls within one MiB.".into());}
    let w=photocraft_engine::warp_cmds::warp_from_params("edit.transform.warp",&params["params"],bounds).map_err(|e|e.to_string())?;
    if w.bounds.iter().any(|v|!v.is_finite()||v.abs()>100000.)||w.bounds[2]<=w.bounds[0]||w.bounds[3]<=w.bounds[1]{return Err("Restore the finite native Warp source rectangle.".into());}
    let mesh=w.to_mesh(1,1);
    if !mesh.is_valid()||mesh.us.len()>17||mesh.vs.len()>17||mesh.points.len()>4096||mesh.points.iter().flatten().any(|v|!v.is_finite()||v.abs()>100000.)||mesh.us.windows(2).chain(mesh.vs.windows(2)).any(|v|v[1]-v[0]<1e-6){return Err("Reduce Warp control density while retaining complete finite native Bezier patches.".into());}
    let mut value=serde_json::to_value(&w).map_err(|e|e.to_string())?;
    value["mesh"]=serde_json::to_value(mesh).map_err(|e|e.to_string())?;
    Ok(json!({"version":1,"warp":value,"shapeIdentity":w.is_identity()}))
}


/// Inspect the actual retained source-space Warp; never substitute document-space Shape controls.
pub fn warp_state(engine:&Headless,params:&Value)->Result<Value,String>{
    if !params.is_object()||params.as_object().unwrap().keys().any(|k|k!="layer"&&k!="path"){return Err("Choose one native Smart Object layer before reading its Warp source frame.".into());}
    let doc=&engine.session.active().ok_or("Open the retained Smart source before reading Warp geometry.")?.doc;
    if u64::from(doc.size.width)*u64::from(doc.size.height)>16_777_216{return Err("Keep linked Smart Warp inspection within a sixteen-megapixel document.".into());}
    let id=params["layer"].as_u64().map(photocraft_doc::LayerId).ok_or("Choose the exact retained Smart Object layer.")?;
    let LayerContent::Smart(sm)=&doc.layer(id).ok_or("Restore the retained Smart Object layer.")?.content else{return Err("Read a native Smart Object Warp source, keeping ordinary Shape paths on their native controls.".into())};
    if sm.vector_preview.is_some()||sm.stack_mode.is_some()||sm.smart_filters.len()>64{return Err("Keep linked Smart Warp on its original source without a display-preview substitute or stack mode, within sixty-four filters.".into());}
    let source=if let SmartSource::Generated{source,..}=&sm.source{
        let size=photocraft_format::retained_footprint(source.document(),4<<20).map_err(|e|e.to_string())?;
        if size.shared_bytes.saturating_add(size.metadata_bytes)>32<<20{return Err("Keep linked Smart Warp source within its existing thirty-two-MiB proof.".into());}
        source.document().clone()
    }else{
        let bytes=match &sm.source{
        SmartSource::Generated{..}=>unreachable!("Generated source is handled before the encoded source branch"),
        SmartSource::Embedded{bytes,..}=>bytes.as_slice(),
        SmartSource::Linked{path}=>photocraft_io::linked::embedded_payload(&doc.metadata,path).map(|(_,bytes)|bytes).ok_or("Embed and retain the actual Smart source before inspecting Warp; an ambient linked file is not a source frame.")?,
    };
    if bytes.len()>32*1024*1024{return Err("Keep the retained Smart Warp source within thirty-two MiB.".into());}
    let options=photocraft_format::LoadOptions{max_manifest_bytes:4<<20,max_blob_bytes:32<<20,max_total_bytes:32<<20,preserve_ids:true,max_canvas_side:100000,max_canvas_pixels:16_777_216};
    let (decoded,_)=photocraft_format::load_from_bytes_measured(bytes,&options).map_err(|_|"Keep linked Warp on its bounded original native conversion source before reading geometry.".to_string())?;

    decoded
    };
    let layers=source.walk();
    if layers.len()>128||layers.iter().any(|(_,_,l)|!matches!(&l.content,LayerContent::Raster(_)|LayerContent::Shape(_)|LayerContent::Group(_))){return Err("Keep linked Smart Warp on native Shape/Raster contents without nested Smart, text, external or adjustment sources.".into());}
    drop(layers);drop(source);

    let bounds=smart_cmds::source_box(doc,sm).ok_or("Restore a bounded, decodable original Smart source before reading its Warp support.")?;
    if bounds.iter().any(|v|!v.is_finite()||v.abs()>100000.)||bounds[2]-bounds[0]<1e-6||bounds[3]-bounds[1]<1e-6||(bounds[2]-bounds[0])*(bounds[3]-bounds[1])>16_777_216.{return Err("Keep the original Smart Warp source support finite and within sixteen megapixels.".into());}
    let placement=smart_cmds::placement(sm);
    if placement.0.iter().any(|v|!v.is_finite()||v.abs()>100000.)||placement.inverse().is_none(){return Err("Restore the finite invertible native Smart source placement.".into());}
    let field=if let Some(w)=&sm.warp{
        if w.values.len()>16||w.mesh.as_ref().is_some_and(|m|m.points.len()>4096||m.us.len()>17||m.vs.len()>17){return Err("Keep the actual Smart Warp within bounded native Bezier controls.".into());}
        warp(&json!({"frame":w.bounds,"params":{"warp":w}}))?["warp"].clone()
    }else{Value::Null};
    let mut result=json!({"version":1,"sourceBounds":bounds,"placement":placement.0,"warp":field,"filterCount":sm.smart_filters.len()});
    if serde_json::to_vec(&result).map_err(|e|e.to_string())?.len()>1024*1024{return Err("Keep the native Smart Warp source frame within one MiB.".into());}
    if let Some(value)=params.get("path"){
        if serde_json::to_vec(value).map_err(|e|e.to_string())?.len()>1024*1024{return Err("Keep the retained Smart source path within one MiB.".into());}
        let path=photocraft_engine::vector_cmds::parse_path(value)?;
        let count:usize=path.subpaths.iter().map(|s|s.knots.len()).sum();
        if count<2||count>1024||path.subpaths.len()>128||path.subpaths.iter().flat_map(|s|&s.knots).any(|k|[k.anchor,k.in_ctrl,k.out_ctrl].iter().any(|p|!p.x.is_finite()||!p.y.is_finite()||p.x.abs()>100000.||p.y.abs()>100000.)){return Err("Keep the original Smart source path within 1024 finite bounded knots and 128 subpaths.".into());}
        let mapped=photocraft_engine::vector_cmds::map_path_by(&path,|p|{
            let (x,y)=sm.warp.as_ref().map_or((p.x,p.y),|w|w.map(p.x,p.y));
            let (x,y)=placement.apply(x,y);photocraft_geom::Point::new(x,y)
        },0.1);
        if mapped.subpaths.iter().flat_map(|s|&s.knots).any(|k|[k.anchor,k.in_ctrl,k.out_ctrl].iter().any(|p|!p.x.is_finite()||!p.y.is_finite()||p.x.abs()>100000.||p.y.abs()>100000.)){return Err("Keep the mapped Smart Warp path away from the perspective horizon and inside native coordinates.".into());}
        let path=photocraft_engine::vector_cmds::path_json(&mapped);
        if serde_json::to_vec(&path).map_err(|e|e.to_string())?.len()>4*1024*1024{return Err("Keep the native mapped Smart path within four MiB.".into());}
        result["nativePath"]=path;
    }
    Ok(result)
}

const PERSPECTIVE_TEMPLATE:&str="__perspectiveWarpPsd";
const PERSPECTIVE_SETTINGS:&str="canvasPerspectiveSettings";
fn perspective_clean(params:&Value)->Result<Value,EngineError>{
    photocraft_engine::distort_cmds::perspective_params("edit.perspectiveWarp",params)?;
    let interpolation=params["interpolation"].as_str().unwrap_or("bicubic");
    if !["nearest","bilinear","bicubic"].contains(&interpolation){return Err(bad("Choose a supported Perspective Warp interpolation."));}
    let mut value=json!({"planes":params["planes"],"interpolation":interpolation});
    if let Some(mode)=params["straighten"].as_str(){value["straighten"]=json!(mode);}
    Ok(value)
}
fn perspective_prepare(filter:&photocraft_doc::SmartFilter)->Result<Value,EngineError>{
    let params=perspective_clean(&filter.params)?;
    let bytes=serde_json::to_vec(&json!({"version":1,"params":params})).map_err(|e|bad(e.to_string()))?;
    if bytes.len()>128*1024{return Err(bad("Keep retained Perspective Warp settings within 128 KiB."));}
    let mut descriptor=photocraft_io::smart_map::item_for_filter(filter).map_err(bad)?;
    descriptor.items.retain(|(key,_)|!key.is(PERSPECTIVE_SETTINGS));
    descriptor=descriptor.with(PERSPECTIVE_SETTINGS,D::RawData(bytes));
    let canonical=photocraft_io::smart_map::filter_from_item(&descriptor);
    if canonical.command!="layer.smartObjects.perspectiveWarp"{return Err(bad("The PSD writer could not retain editable Perspective Warp geometry."));}
    Ok(canonical.params)
}
fn perspective_restore(params:&Value)->Result<Value,EngineError>{
    let mut restored=perspective_clean(params)?;
    if let Some(text)=params[PERSPECTIVE_TEMPLATE].as_str(){
        let descriptor=Descriptor::from_bytes(&unhex(text,"Perspective Warp")?).map_err(|e|bad(e.to_string()))?;
        if !descriptor.class_id.is("filterFX")||!matches!(descriptor.get("Fltr"),Some(D::Descriptor(f)) if f.class_id.is("perspectiveWarpTransform")){return Err(bad("Restore a valid Perspective Warp descriptor before applying Canvas settings."));}
        if let Some(value)=descriptor.get(PERSPECTIVE_SETTINGS){
            let D::RawData(bytes)=value else{return Err(bad("Restore valid retained Perspective Warp settings."));};
            if bytes.len()>128*1024{return Err(bad("Keep retained Perspective Warp settings within 128 KiB."));}
            let metadata:Value=serde_json::from_slice(bytes).map_err(|e|bad(e.to_string()))?;
            if metadata["version"]!=1{return Err(bad("Update Canvas before opening these Perspective Warp settings."));}
            let original=perspective_clean(&metadata["params"])?;
            let original_planes=photocraft_engine::distort_cmds::perspective_params("edit.perspectiveWarp",&original)?;
            let actual_planes=photocraft_engine::distort_cmds::perspective_params("edit.perspectiveWarp",params)?;
            if original_planes==actual_planes{restored=original;}else{
                // External geometry wins over stale Canvas layout/straightening metadata.
                restored["interpolation"]=original["interpolation"].clone();
            }
        }
        restored[PERSPECTIVE_TEMPLATE]=json!(text);
    }
    Ok(restored)
}

fn doubles(values: impl IntoIterator<Item=f64>) -> D {D::List(values.into_iter().map(D::Double).collect())}

fn item(doc: &Document, smart: &SmartObject, index: usize) -> Result<Value, EngineError> {
    let filter=&smart.smart_filters[index];
    let generated_size=if let SmartSource::Generated{source,..}=&smart.source {
        let footprint=photocraft_format::retained_footprint(source.document(),4<<20).map_err(|e|bad(e.to_string()))?;
        if footprint.shared_bytes.saturating_add(footprint.metadata_bytes)>128<<20{return Err(bad("Keep generated Puppet sources within the existing128MiB rewrite allowance."));}
        let mut pending=vec![(source.clone(),0u32)];let mut seen=std::collections::HashMap::new();
        while let Some((body,depth))=pending.pop(){
            if depth>=8{return Err(bad("Keep Puppet source frames within eight source levels."));}
            if seen.get(&body.runtime_id()).is_some_and(|prior|*prior>=depth){continue;}
            seen.insert(body.runtime_id(),depth);
            let doc=body.document();let size=doc.size;
            if seen.len()>64||size.width==0||size.height==0||size.width>8192||size.height>8192||size.area()>16_777_216{return Err(bad("Keep Puppet source frames within sixteen megapixels and sixty-four immutable bodies."));}
            for (_,_,layer) in doc.walk(){if let LayerContent::Smart(child)=&layer.content{if let SmartSource::Generated{source,..}=&child.source{pending.push((source.clone(),depth+1));}}}
        }
        let bounds=source.document().bounds();Some((f64::from(bounds.width()),f64::from(bounds.height())))
    }else{None};
    let placed=photocraft_engine::distort_cmds::placed_puppet_params(&filter.command,&filter.params,smart);
    let params=clean(&placed)?;
    let warp=photocraft_engine::distort_cmds::puppet_params("edit.puppetWarp",params.get(SOLVER).unwrap_or(&params))?;
    let source=smart_cmds::render_below_filter(doc,smart,index)?.ok_or_else(|| bad("Restore the embedded Smart Object source before exporting Puppet Warp."))?;
    let bounds=source.content_bounds();
    if bounds.is_empty() || u64::from(bounds.width())*u64::from(bounds.height())>16_777_216 {return Err(bad("Export a nonempty Puppet Warp surface within the current 16-megapixel budget."));}
    let (mesh,deformed,order)=if params.get("mesh").is_some(){
        let (mesh,deformed)=validated_mesh(&params)?;let order=(0..mesh.tris.len()).collect::<Vec<_>>();(mesh,deformed,order)
    }else{let (solver,deformed,order)=photocraft_algo::puppet::deform(&source,bounds,&warp,photocraft_algo::puppet::ITERATIONS);(solver.mesh,deformed,order)};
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
    let size=if let Some(size)=generated_size{size}else{
        let (name,bytes)=smart_cmds::source_bytes(&doc.metadata,&smart.source).ok_or_else(|| bad("Restore the embedded source before writing its placement."))?;
        let image=smart_cmds::source_image(&name,&bytes,doc.pixel_format())?;(f64::from(image.bounds.width()),f64::from(image.bounds.height()))
    };
    let spec=photocraft_io::smart_map::PlacedSpec{idnt:"canvas",placed:"canvas",transform:smart.transform,perspective:smart.perspective,size,dpi:72.,warp:smart.warp.as_ref(),filter_fx:None};
    let mut warnings=Vec::new();
    let placed=photocraft_io::smart_map::sold_descriptor(&photocraft_io::smart_map::sold_bytes(None,&spec,&mut warnings)).ok_or_else(|| bad("Restore a valid Smart Object placement."))?;
    if !warnings.is_empty() {return Err(bad(format!("Review Puppet Warp placement before export: {}",warnings.join("; "))));}
    let Some(D::List(quad))=placed.get("nonAffineTransform") else {return Err(bad("Restore all four Smart Object placement corners."))};
    if quad.len()!=8 {return Err(bad("Restore all four Smart Object placement corners."));}
    let mut filter=Descriptor::new("rigidTransform").with("rigidType",D::Boolean(true)).with("puppetShapeList",D::List(vec![D::Descriptor(shape)]));
    for i in 0..4 {filter=filter.with(&format!("PuX{i}"),quad[2*i].clone()).with(&format!("PuY{i}"),quad[2*i+1].clone());}
    let metadata=if params.get("mesh").is_some(){json!({"version":2,"params":clean_solver(params.get(SOLVER).unwrap_or(&params))?,"frozen":true,"interpolation":params["interpolation"]})}else{json!({"version":1,"params":params})};
    let metadata=serde_json::to_vec(&metadata).map_err(|error| bad(error.to_string()))?;
    if metadata.len()>128*1024{return Err(bad("Keep retained Puppet solver settings within 128 KiB."));}
    let descriptor=Descriptor::new("filterFX").with("Nm  ",D::Text(UnicodeString::new_nul("Puppet Warp"))).with("enab",D::Boolean(true)).with("hasoptions",D::Boolean(true)).with("filterID",D::Integer(973)).with("Fltr",D::Descriptor(filter)).with(SETTINGS,D::RawData(metadata));
    // Reuse the upstream reader to construct the same canonical mesh parameters
    // its writer validates, rather than maintaining a second mesh JSON parser.
    let canonical=photocraft_io::smart_map::filter_from_item(&descriptor);
    if canonical.command!="layer.smartObjects.puppetWarp" {return Err(bad("The PSD writer could not retain the Puppet Warp mesh."));}
    let mut canonical=canonical.params;canonical["mesh"]["placement"]=smart.placement_json();
    Ok(canonical)
}


pub(crate) type Rewrite = fn(&mut Document,u32,&mut u64) -> Result<usize,EngineError>;

pub(crate) fn rewrite_sources(doc: &mut Document, depth:u32, remaining:&mut u64, mut rewrite:Rewrite) -> Result<usize,EngineError> {
    rewrite_sources_inner(doc,depth,remaining,&mut rewrite,false)
}
pub(crate) fn rewrite_encoded_sources(doc:&mut Document,depth:u32,remaining:&mut u64,rewrite:&mut dyn FnMut(&mut Document,u32,&mut u64)->Result<usize,EngineError>)->Result<usize,EngineError>{
    rewrite_sources_inner(doc,depth,remaining,rewrite,true)
}
fn rewrite_sources_inner(doc:&mut Document,depth:u32,remaining:&mut u64,rewrite:&mut dyn FnMut(&mut Document,u32,&mut u64)->Result<usize,EngineError>,skip_generated:bool)->Result<usize,EngineError>{
    let snapshot=doc.clone();let mut updates=Vec::new();let mut count=0;
    for (_,_,layer) in snapshot.walk() {
        let LayerContent::Smart(smart)=&layer.content else {continue};
        // Typed immutable bodies have already been visited by the read-only validator.
        if skip_generated && matches!(&smart.source,SmartSource::Generated{..}){continue;}
        // Resolve only embedded bytes; a linked path never grants disk access.
        let source=match &smart.source {
            SmartSource::Generated{file_name,source}=>{
                let size=photocraft_format::retained_footprint(source.document(),4<<20).map_err(|e|bad(e.to_string()))?;
                if size.shared_bytes.saturating_add(size.metadata_bytes)>128<<20{return Err(bad("Keep generated Puppet sources within the existing128MiB rewrite allowance."));}
                let bytes=photocraft_format::save_to_bytes(source.document(),&Default::default()).map_err(|e|bad(e.to_string()))?;
                Some((file_name.clone(),Arc::new(bytes)))
            },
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

fn raw_prepare(filter:&photocraft_doc::SmartFilter)->Result<Value,EngineError>{
    let mut clean=filter.clone();
    if clean.params.get("target").and_then(Value::as_str)==Some("pixels"){clean.params.as_object_mut().ok_or_else(||bad("Restore RAW development settings before PSD export."))?.remove("target");}
    let descriptor=photocraft_io::smart_map::item_for_filter(&clean).map_err(bad)?;
    let restored=photocraft_io::smart_map::filter_from_item(&descriptor);
    if restored.command!="filter.cameraRaw"{return Err(bad("Restore a verified Camera Raw descriptor before PSD export."));}
    let original=serde_json::to_value(photocraft_engine::lens_cmds::raw_params("filter.cameraRaw",&clean.params)?).map_err(|e|bad(e.to_string()))?;
    let decoded=serde_json::to_value(photocraft_engine::lens_cmds::raw_params("filter.cameraRaw",&restored.params)?).map_err(|e|bad(e.to_string()))?;
    for (key,value) in original.as_object().ok_or_else(||bad("Restore RAW development settings before PSD export."))?{
        if decoded.get(key)!=Some(value){return Err(bad(format!("PSD would change RAW development {key}. Use whole-number level controls, or save a native project or PNG to retain the exact appearance.")));}
    }
    Ok(clean.params)
}

fn prepare_document(doc:&mut Document,depth:u32,remaining:&mut u64) -> Result<usize,EngineError> {
    let snapshot=doc.clone();let mut updates=Vec::new();
    for (_,_,layer) in snapshot.walk() {
        let LayerContent::Smart(smart)=&layer.content else {continue};
        for (index,filter) in smart.smart_filters.iter().enumerate() {
            if filter.command=="filter.sharpen.smartSharpen"&&filter.params.get("canvasDeblur").is_some(){return Err(bad("Lens and motion deblur settings have no verified PSD filter mapping yet. Save the native project or export PNG; the source remains retained."));}
            if filter.command=="filter.cameraRaw"{updates.push((layer.id,index,"filter.cameraRaw",raw_prepare(filter)?));}
            if filter.command=="edit.puppetWarp" {updates.push((layer.id,index,"layer.smartObjects.puppetWarp",item(&snapshot,smart,index)?));}
            if matches!(filter.command.as_str(),"edit.perspectiveWarp"|"layer.smartObjects.perspectiveWarp"){updates.push((layer.id,index,"layer.smartObjects.perspectiveWarp",perspective_prepare(filter)?));}
        }
    }
    // Embedded-source rewriting serializes only when the mutation count is nonzero.
    let count=updates.len()+rewrite_sources(doc,depth,remaining,prepare_document)?+crate::type_paint::prepare(doc)?;
    for (id,index,command,params) in updates {
        let LayerContent::Smart(smart)=&mut doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore the Smart Object before exporting its filters."))};
        smart.smart_filters[index].command=command.into();smart.smart_filters[index].params=params;
    }
    Ok(count)
}

fn restore_document(doc:&mut Document,depth:u32,remaining:&mut u64) -> Result<usize,EngineError> {
    let mut updates=Vec::new();
    for (_,_,layer) in doc.walk() {
        let LayerContent::Smart(smart)=&layer.content else {continue};
        for (index,filter) in smart.smart_filters.iter().enumerate() {
            if matches!(filter.command.as_str(),"edit.perspectiveWarp"|"layer.smartObjects.perspectiveWarp"){updates.push((layer.id,index,"edit.perspectiveWarp",perspective_restore(&filter.params)?));continue;}
            if filter.command!="layer.smartObjects.puppetWarp" {continue;}
            let Some(text)=filter.params[TEMPLATE].as_str() else {continue};
            let descriptor=Descriptor::from_bytes(&unhex(text,"Puppet Warp")?).map_err(|error| bad(error.to_string()))?;
            let Some(D::RawData(bytes))=descriptor.get(SETTINGS) else {continue};
            if !descriptor.class_id.is("filterFX") || !matches!(descriptor.get("Fltr"),Some(D::Descriptor(filter)) if filter.class_id.is("rigidTransform")) {return Err(bad("Restore a valid Puppet Warp descriptor before applying Canvas settings."));}
            if bytes.len()>128*1024 {return Err(bad("Keep retained Puppet Warp settings within 128 KiB."));}
            let metadata:Value=serde_json::from_slice(bytes).map_err(|error| bad(error.to_string()))?;
            let restored=if metadata["version"]==1{clean(&metadata["params"])?}else if metadata["version"]==2&&metadata["frozen"]==true{
                let mut value=json!({"pins":filter.params["pins"],"mesh":filter.params["mesh"],"interpolation":metadata["interpolation"]});
                value[SOLVER]=clean_solver(&metadata["params"])?;clean(&value)?
            }else{return Err(bad("Update Canvas before opening these Puppet Warp settings."));};
            updates.push((layer.id,index,"edit.puppetWarp",restored));
        }
    }
    let count=updates.len()+rewrite_sources(doc,depth,remaining,restore_document)?+crate::type_paint::restore(doc)?;
    for (id,index,command,params) in updates {
        let LayerContent::Smart(smart)=&mut doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore the imported Smart Object."))};
        smart.smart_filters[index].command=command.into();smart.smart_filters[index].params=params;
    }
    Ok(count)
}

pub fn prepare(engine:&mut Headless) -> Result<Value,String> {
    let mut count=0;
    engine.session.edit("Prepare editable warp PSD filters",|doc,_| {
        count=prepare_document(doc,0,&mut (512*1024*1024))?;Ok(())
    }).map_err(|error| error.to_string())?;
    Ok(json!({"filters":count}))
}

pub fn restore(engine:&mut Headless) -> Result<Value,String> {
    let mut count=0;
    engine.session.edit("Restore editable Canvas warp settings",|doc,_| {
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
    fn embedded_fixture()->(Headless,photocraft_doc::LayerId){
        let (mut engine,id)=fixture();
        let LayerContent::Smart(smart)=&engine.session.active().unwrap().doc.layer(id).unwrap().content else{unreachable!()};
        let SmartSource::Generated{file_name,source}=&smart.source else{panic!("Start the explicit legacy fixture from the actual generated source.")};
        let embedded=SmartSource::Embedded{file_name:file_name.clone(),bytes:Arc::new(smart_cmds::encode_source(source.document()).unwrap())};
        engine.session.edit("Embed legacy Puppet test contents",|doc,_|{let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else{unreachable!()};smart.source=embedded;Ok(())}).unwrap();(engine,id)
    }
    fn encoded(descriptor:&Descriptor)->String {descriptor.to_bytes().iter().map(|byte| format!("{byte:02x}")).collect()}
    fn change_template(engine:&mut Headless,id:photocraft_doc::LayerId,edit:impl FnOnce(&mut Descriptor)) {
        engine.session.edit("Edit PSD test metadata",|doc,_| {
            let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else {panic!("Retain the Smart Object")};
            let mut descriptor=Descriptor::from_bytes(&unhex(smart.smart_filters[0].params[TEMPLATE].as_str().unwrap(),"Puppet Warp").unwrap()).unwrap();edit(&mut descriptor);smart.smart_filters[0].params[TEMPLATE]=json!(encoded(&descriptor));Ok(())
        }).unwrap();
    }

    #[test]
    fn captured_warp_controls_match_pinned_native_mapping_without_doc_state() {
        for style in ["arc","wave","flag","bulge","shellLower","rise","twist","cylinder","custom"]{
            let params=if style=="cylinder"{json!({"style":style,"values":[0,100,200,0,0.25,0.25,0.5]})}else if style=="custom"{json!({"style":style,"mesh":{"us":[0,1],"vs":[0,1],"points":(0..16).map(|i|[(i%4) as f64*200./3.,(i/4) as f64*100./3.]).collect::<Vec<_>>()}})}else{json!({"style":style,"bend":20.,"hDistort":5.,"vDistort":-3.})};
            let bounds=[0.,0.,200.,100.];let native=photocraft_engine::warp_cmds::warp_from_params("edit.transform.warp",&params,bounds).unwrap();
            let captured=warp(&json!({"frame":bounds,"params":params})).unwrap();let mesh:photocraft_geom::warp::BezierMesh=serde_json::from_value(captured["warp"]["mesh"].clone()).unwrap();
            for y in 0..=10{for x in 0..=10{let (u,v)=(x as f64/10.,y as f64/10.);let point=mesh.eval(u,v);let exact=native.map(u*200.,v*100.);assert!((point[0]-exact.0).hypot(point[1]-exact.1)<1e-9,"{style} keeps exact pinned controls");}}
        }
        assert_eq!(warp(&json!({"frame":[0,0,51200,1024],"params":{"style":"none"}})).unwrap()["warp"]["mesh"]["points"].as_array().unwrap().len(),16,"Pure controls do not allocate source pixels or inherit raster area limits.");
        assert!(warp(&json!({"frame":[0,0,1,0],"params":{"style":"arc"}})).is_err());
        assert!(warp(&json!({"frame":[0,0,100,100],"params":{"style":"custom","mesh":{"us":[0,1],"vs":[0,1],"points":[]}}})).is_err());
    }

    #[test]
    fn frozen_mesh_admission_refuses_native_fallback_and_malformed_geometry() {
        let pins=json!([{"src":[8,8],"dst":[8,8]}]);
        let base=json!({"pins":pins,"mesh":{"pins":pins,"verts":[[0,0],[64,0],[0,48]],"deformed":[[0,0],[64,0],[0,48]],"tris":[[0,1,2]]}});
        assert!(validated_mesh(&base).is_ok());
        let mut excessive=base.clone();excessive["mesh"]["tris"]=json!(vec![[0,1,2];17]);
        assert!(validated_mesh(&excessive).unwrap_err().to_string().contains("coverage"));
        let mut invalid=base.clone();invalid["mesh"]["tris"]=json!([[0,1,99]]);assert!(validated_mesh(&invalid).is_err());
        let mut invalid=base.clone();invalid["mesh"]["verts"][0][0]=json!(100001);assert!(validated_mesh(&invalid).is_err());
        let mut stale=base;stale["pins"][0]["dst"]=json!([9,8]);assert!(validated_mesh(&stale).is_err());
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
        let (mut engine,id)=embedded_fixture();let LayerContent::Smart(smart)=&engine.session.active().unwrap().doc.layer(id).unwrap().content else {panic!("Retain the Smart Object")};
        let SmartSource::Embedded{bytes,..}=&smart.source else {panic!("Start with embedded test data")};
        let path=std::env::temp_dir().join(format!("canvas-psd-linked-{}-{}.pcraft",std::process::id(),id.0));std::fs::write(&path,bytes.as_slice()).unwrap();
        engine.session.edit("Linked test source",|doc,_| {let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else {panic!("Retain the Smart Object")};smart.source=SmartSource::Linked{path:path.to_string_lossy().into_owned()};Ok(())}).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();let result=prepare(&mut engine);let unchanged=Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc);std::fs::remove_file(path).unwrap();assert!(result.is_err());assert!(unchanged);
    }
    #[test]
    fn perspective_metadata_is_flat_and_preserves_rendering_settings() {
        let params=json!({"planes":[{"src":[[0.,0.],[32.,0.],[32.,24.],[0.,24.]],"dst":[[0.,0.],[30.,2.],[32.,24.],[0.,24.]]}],"interpolation":"nearest","straighten":"vertical"});
        let mut filter=photocraft_doc::SmartFilter{command:"edit.perspectiveWarp".into(),params:params.clone(),blend:photocraft_color::BlendMode::Normal,opacity:1.,visible:true};
        let mut sizes=Vec::new();
        for _ in 0..3 {
            let encoded=perspective_prepare(&filter).unwrap();
            let descriptor=Descriptor::from_bytes(&unhex(encoded[PERSPECTIVE_TEMPLATE].as_str().unwrap(),"Perspective Warp").unwrap()).unwrap();
            assert_eq!(descriptor.items.iter().filter(|(key,_)|key.is(PERSPECTIVE_SETTINGS)).count(),1);
            let restored=perspective_restore(&encoded).unwrap();
            assert_eq!(restored["planes"],params["planes"]);assert_eq!(restored["straighten"],"vertical");assert_eq!(restored["interpolation"],"nearest");
            sizes.push(encoded[PERSPECTIVE_TEMPLATE].as_str().unwrap().len());filter.params=restored;
        }
        assert_eq!(sizes[0],sizes[1]);assert_eq!(sizes[1],sizes[2]);
    }

    #[test]
    fn perspective_external_geometry_wins_and_invalid_metadata_is_atomic() {
        let params=json!({"planes":[{"src":[[0.,0.],[32.,0.],[32.,24.],[0.,24.]],"dst":[[0.,0.],[30.,2.],[32.,24.],[0.,24.]]}],"interpolation":"bilinear","straighten":"vertical"});
        let mut filter=photocraft_doc::SmartFilter{command:"edit.perspectiveWarp".into(),params,blend:photocraft_color::BlendMode::Normal,opacity:1.,visible:true};
        let canonical=perspective_prepare(&filter).unwrap();let mut changed=canonical.clone();changed["planes"][0]["dst"][0][0]=json!(1.);
        let restored=perspective_restore(&changed).unwrap();assert_eq!(restored["planes"],changed["planes"]);assert!(restored.get("straighten").is_none());assert_eq!(restored["interpolation"],"bilinear");
        let mut descriptor=Descriptor::from_bytes(&unhex(canonical[PERSPECTIVE_TEMPLATE].as_str().unwrap(),"Perspective Warp").unwrap()).unwrap();
        descriptor.items.retain(|(key,_)|!key.is(PERSPECTIVE_SETTINGS));
        let foreign=photocraft_io::smart_map::filter_from_item(&descriptor);assert_eq!(perspective_restore(&foreign.params).unwrap()["interpolation"],"bicubic");
        descriptor=descriptor.with(PERSPECTIVE_SETTINGS,D::RawData(br#"{"version":2,"params":{}}"#.to_vec()));
        filter.params=canonical;filter.params[PERSPECTIVE_TEMPLATE]=json!(encoded(&descriptor));filter.command="layer.smartObjects.perspectiveWarp".into();
        let (mut engine,id)=fixture();engine.session.edit("Set synthetic Perspective filter",|doc,_|{let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else{panic!("Retain test smart layer")};smart.smart_filters=vec![filter.clone()];Ok(())}).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();assert!(restore(&mut engine).unwrap_err().contains("Update Canvas"));assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
    }


    #[test]
    fn smart_warp_state_is_readonly_and_refuses_ambient_or_nonfinite_placement(){
        let (mut engine,id)=embedded_fixture();let prior=engine.session.active().unwrap().doc.clone();
        let state=warp_state(&engine,&json!({"layer":id.0})).unwrap();assert_eq!(state["warp"],Value::Null);assert_eq!(state["filterCount"],1);assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
        assert!(warp_state(&engine,&json!({"layer":id.0,"file":"unowned"})).unwrap_err().contains("one native"));
        engine.session.edit("Synthetic nonfinite placement",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(id).unwrap().content else{unreachable!()};sm.transform.m[0]=f64::NAN;Ok(())}).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();assert!(warp_state(&engine,&json!({"layer":id.0})).unwrap_err().contains("finite invertible"));assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
        let LayerContent::Smart(sm)=&engine.session.active().unwrap().doc.layer(id).unwrap().content else{unreachable!()};let SmartSource::Embedded{bytes,..}=&sm.source else{unreachable!()};
        let path=std::env::temp_dir().join(format!("canvas-warp-source-private-{}-{}.pcraft",std::process::id(),id.0));std::fs::write(&path,bytes.as_slice()).unwrap();
        engine.session.edit("Synthetic ambient source",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(id).unwrap().content else{unreachable!()};sm.transform.m=[1.,0.,0.,1.,0.,0.];sm.source=SmartSource::Linked{path:path.to_string_lossy().into_owned()};Ok(())}).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();let refused=warp_state(&engine,&json!({"layer":id.0}));std::fs::remove_file(path).unwrap();assert!(refused.unwrap_err().contains("ambient"));assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
    }

    #[test]
    fn smart_warp_state_refuses_nested_smart_sources_before_source_frame_rendering(){
        let (mut engine,id)=fixture();let bytes=photocraft_format::save_to_bytes(&engine.session.active().unwrap().doc,&Default::default()).unwrap();
        engine.session.edit("Synthetic nested Smart contents",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(id).unwrap().content else{unreachable!()};sm.source=SmartSource::Embedded{file_name:"Nested.pcraft".into(),bytes:Arc::new(bytes.clone())};Ok(())}).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();assert!(warp_state(&engine,&json!({"layer":id.0})).unwrap_err().contains("nested Smart"));assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
    }
    #[test]
    fn frozen_mesh_reader_preserves_actual_float64_geometry_without_psd_requantization(){
        let (mut engine,id)=fixture();engine.session.edit("Enlarge fixture canvas",|doc,_|{doc.size=Size::new(96,80);Ok(())}).unwrap();
        let mut params=mesh(&engine,&json!({"layer":id.0,"index":0})).unwrap()["params"].clone();
        for key in ["verts","deformed"]{for point in params["mesh"][key].as_array_mut().unwrap(){point[0]=json!(point[0].as_f64().unwrap()+35.);}}
        for pin in params["pins"].as_array_mut().unwrap(){for key in ["src","dst"]{pin[key][0]=json!(pin[key][0].as_f64().unwrap()+35.);}}
        params["mesh"]["pins"]=params["pins"].clone();
        for pin in params[SOLVER]["pins"].as_array_mut().unwrap(){for key in ["src","dst"]{pin[key][0]=json!(pin[key][0].as_f64().unwrap()+35.);}}
        engine.session.execute("edit.transform",json!({"layers":[id.0],"matrix":[1.,0.,0.,1.,35.,0.]})).unwrap();
        let LayerContent::Smart(sm)=&engine.session.active().unwrap().doc.layer(id).unwrap().content else{unreachable!()};params["mesh"]["placement"]=sm.placement_json();
        engine.session.execute("layer.smartFilter.setParams",json!({"layer":id.0,"index":0,"params":params,"replace":true})).unwrap();
        let prior=engine.session.active().unwrap().doc.clone();let captured=mesh(&engine,&json!({"layer":id.0,"index":0})).unwrap();
        assert_eq!(captured["params"]["mesh"]["verts"],params["mesh"]["verts"],"A readonly mesh query must preserve the actual native stored vertices, not round them through PSD float32.");
        assert_eq!(captured["params"]["mesh"]["deformed"],params["mesh"]["deformed"],"A readonly mesh query must preserve the actual native stored deformation.");
        assert!(Arc::ptr_eq(&prior,&engine.session.active().unwrap().doc));
        assert_eq!(mesh(&engine,&json!({"layer":id.0,"index":0})).unwrap(),captured,"Refreezing the exact same stored field must be idempotent.");
    }
    #[test]
    fn generated_and_embedded_puppet_placement_and_pixels_match_without_mutating_sources(){
        let (mut generated,id)=fixture();let original=generated.session.active().unwrap().doc.clone();
        let mut embedded=Headless::new();let mut legacy=(*original).clone();
        let LayerContent::Smart(smart)=&mut legacy.layer_mut(id).unwrap().content else{unreachable!()};
        let SmartSource::Generated{file_name,source}=&smart.source else{unreachable!()};
        let source_snapshot=source.shared_document().clone();
        smart.source=SmartSource::Embedded{file_name:file_name.clone(),bytes:Arc::new(smart_cmds::encode_source(source.document()).unwrap())};
        embedded.session.add_document(legacy,None);
        let native=mesh(&generated,&json!({"layer":id.0,"index":0})).unwrap();
        assert_eq!(native,mesh(&embedded,&json!({"layer":id.0,"index":0})).unwrap());
        assert!(Arc::ptr_eq(&original,&generated.session.active().unwrap().doc));
        assert_eq!(prepare(&mut generated).unwrap()["filters"],1);assert_eq!(prepare(&mut embedded).unwrap()["filters"],1);
        let a=&generated.session.active().unwrap().doc;let b=&embedded.session.active().unwrap().doc;
        let LayerContent::Smart(a_smart)=&a.layer(id).unwrap().content else{unreachable!()};let LayerContent::Smart(b_smart)=&b.layer(id).unwrap().content else{unreachable!()};
        assert_eq!(a_smart.smart_filters,b_smart.smart_filters);
        assert_eq!(photocraft_compose::render(a,a.bounds()).px,photocraft_compose::render(b,b.bounds()).px);
        let SmartSource::Generated{source,..}=&a_smart.source else{panic!("Placement inspection must retain the immutable native body without a byte fallback.")};
        assert_eq!(source.document(),source_snapshot.as_ref());
    }

}
