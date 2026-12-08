use photocraft_automation::Headless;
use serde_json::Value;
pub fn capture(engine:&Headless,params:&Value)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the photo before preparing Lens Blur depth.")?.doc;
 let surface=if params.get("layer").is_some(){
  if params.get("channel").is_some(){return Err("Choose one saved alpha channel or one layer mask for Lens Blur depth.".into());}
  let id=params["layer"].as_u64().ok_or("Choose a retained layer with a pixel mask for Lens Blur depth.")?;
  &doc.layer(photocraft_doc::LayerId(id)).ok_or("Restore the Lens Blur mask target.")?.mask.as_ref().ok_or("Add a pixel mask to the Lens Blur target before choosing layer-mask depth.")?.surface
 }else{
  let i=params["channel"].as_u64().and_then(|i|usize::try_from(i).ok()).ok_or("Choose a saved alpha channel for Lens Blur depth.")?;
  let channel=doc.channels.get(i).ok_or("Restore the saved depth channel.")?;
  if channel.spot.is_some(){return Err("Choose alpha coverage rather than a spot ink for Lens Blur depth.".into());}
  &channel.surface
 };
 let b=doc.bounds();if u64::from(b.width())*u64::from(b.height())>1_048_576{return Err("Use Lens Blur depth snapshots up to one megapixel; the original remains retained.".into());}
 photocraft_engine::lens_depth::encode(&photocraft_algo::Image::read(surface,b))
}


fn validate_document(doc:&mut photocraft_doc::Document,depth:u32,budget:&mut u64,seen:&mut std::collections::HashSet<u64>)->Result<usize,photocraft_engine::EngineError>{
 for (_,_,layer) in doc.walk(){if let photocraft_doc::LayerContent::Smart(smart)=&layer.content{for filter in &smart.smart_filters{if filter.command=="filter.sharpen.smartSharpen"{photocraft_engine::canvas_deblur::validate(&filter.params).map_err(photocraft_engine::EngineError::Other)?;}if filter.command=="filter.blur.lensBlur"{photocraft_engine::lens_depth::validate_stored(&filter.params).map_err(photocraft_engine::EngineError::Other)?;}if matches!(filter.command.as_str(),"edit.perspectiveWarp"|"layer.smartObjects.perspectiveWarp"){photocraft_engine::distort_cmds::perspective_params(&filter.command,&filter.params)?;}}}}
 for (_,_,layer) in doc.walk(){
  let photocraft_doc::LayerContent::Smart(smart)=&layer.content else{continue};
  let photocraft_doc::SmartSource::Generated{source,..}=&smart.source else{continue};
  if !seen.insert(source.runtime_id()){continue;}
  let size=source.document().size;
  if size.width==0||size.height==0||size.width>12_000||size.height>12_000||size.area()>24_000_000{return Err(photocraft_engine::EngineError::Other("Keep typed source validation within the experimental 24-megapixel and 12000-pixel source-frame policy.".into()))}
  if depth>=8||seen.len()>64{return Err(photocraft_engine::EngineError::Other("Keep typed Lens validation within eight source levels and 64 distinct immutable bodies.".into()))}
  let footprint=photocraft_format::retained_footprint(source.document(),4<<20).map_err(|e|photocraft_engine::EngineError::Other(e.to_string()))?;
  *budget=budget.checked_sub(u64::try_from(footprint.metadata_bytes).unwrap_or(u64::MAX)).ok_or_else(||photocraft_engine::EngineError::Other("Keep typed Lens validation metadata inside its existing finite allowance.".into()))?;
  let mut nested=source.document().clone();
  validate_document(&mut nested,depth+1,budget,seen)?;
 }
 crate::puppet_psd::rewrite_encoded_sources(doc,depth,budget,&mut|doc,depth,budget|validate_document(doc,depth,budget,seen))?;
 Ok(0)
}
pub fn validate(engine:&Headless)->Result<(),String>{
 use std::sync::{Arc,Weak,Mutex};
 // Weak validation cache: Arc::make_mut dissociates weak references before edits.
 // Do not bypass document copy-on-write without invalidating this validation.
 static LAST:Mutex<Weak<photocraft_doc::Document>>=Mutex::new(Weak::new());
 let doc=&engine.session.active().ok_or("Open the photo before validating depth snapshots.")?.doc;
 let mut last=LAST.lock().map_err(|_|"Reopen the native worker to restore depth validation.")?;
 if last.upgrade().is_some_and(|cached|Arc::ptr_eq(doc,&cached)){return Ok(());}
 let mut copy=(**doc).clone();let mut budget=256*1024*1024;
 validate_document(&mut copy,0,&mut budget,&mut std::collections::HashSet::new()).map_err(|e|e.to_string())?;
 *last=Arc::downgrade(doc);Ok(())
}

fn scalar_info(doc:&photocraft_doc::Document)->Result<Value,String>{
 use photocraft_doc::{ColorMode,SampleType,LayerContent};
 let (w,h)=(doc.size.width,doc.size.height);
 if w==0||h==0||w>4096||h>4096||u64::from(w)*u64::from(h)>1_048_576||doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||doc.layers.len()!=1||doc.channels.len()!=1||doc.selection.is_some()||doc.quick_mask.is_some()||!doc.patterns.is_empty(){return Err("Restore one blank RGB32 document and one Gray32 Lens depth plane up to one megapixel.".into());}
 let layer=&doc.layers[0];let LayerContent::Raster(surface)=&layer.content else{return Err("Keep Lens scalar sources separate from image and Smart contents.".into());};
 if surface.format()!=photocraft_doc::PixelFormat::RGBA32F||surface.tile_count()!=0||surface.default_pixel().iter().any(|v|*v!=0.0)||layer.mask.is_some()||layer.vector_mask.is_some()||layer.frame.is_some()||!layer.psd_blocks.is_empty()||layer.fill_cache.is_some()||layer.effects!=(photocraft_doc::Effects{enabled:true,..Default::default()}){return Err("Keep the Lens scalar checkpoint RGB surface empty and transparent without image effects.".into());}
 let channel=&doc.channels[0];let format=channel.surface.format();
 if channel.name!="Canvas Lens depth"||channel.spot.is_some()||format.mode!=ColorMode::Grayscale||format.sample!=SampleType::F32||format.alpha||channel.surface.channels()!=1||channel.surface.default_pixel().iter().any(|v|*v!=0.0)||!doc.bounds().contains_rect(&channel.surface.content_bounds()){return Err("Restore exactly one bounded Gray32 Canvas Lens depth plane with zero outside its frame.".into());}
 for y in 0..h as i32{for x in 0..w as i32{let v=channel.surface.sample_channel(x,y,0);if !v.is_finite()||!(0.0..=1.0).contains(&v){return Err("Restore finite scalar Lens samples between zero and one.".into());}}}
 Ok(serde_json::json!({"width":w,"height":h,"depth":32,"channel":0,"name":"Canvas Lens depth","format":"Gray32","blankRgb":true}))
}
pub fn info(engine:&Headless)->Result<Value,String>{scalar_info(&engine.session.active().ok_or("Open the immutable Lens scalar checkpoint.")?.doc)}
/// Sample only the raw scalar plane at the current source event, without copying RGB pixels.
pub fn capture_artifact(engine:&mut Headless,params:&Value)->Result<Value,String>{
 use photocraft_doc::{Document,ColorMode,SampleType,Layer,LayerId,PixelFormat,AlphaChannel};
 use photocraft_raster::Surface;
 if !params.as_object().is_some_and(|p|p.len()==1&&(p.contains_key("channel")||p.contains_key("layer"))){return Err("Capture exactly one native alpha channel or one raw layer mask for Lens depth.".into());}
 let source=&engine.session.active().ok_or("Open the exact Lens source before capturing scalar depth.")?.doc;
 let bounds=source.bounds();if bounds.width()==0||bounds.height()==0||bounds.width()>4096||bounds.height()>4096||u64::from(bounds.width())*u64::from(bounds.height())>1_048_576{return Err("Keep Lens scalar artifacts within one megapixel and 4096 pixels per side.".into());}
 let surface=if let Some(value)=params.get("layer"){let id=LayerId(value.as_u64().ok_or("Choose the exact Lens mask layer.")?);&source.layer(id).ok_or("Restore the Lens source layer.")?.mask.as_ref().ok_or("Restore the raw pixel mask before capturing Lens depth.")?.surface}else{
 let index=params["channel"].as_u64().and_then(|v|usize::try_from(v).ok()).ok_or("Choose the exact saved alpha index.")?;let channel=source.channels.get(index).ok_or("Restore the saved Lens alpha channel.")?;if channel.spot.is_some(){return Err("Choose alpha depth rather than spot ink.".into());}&channel.surface};
 let _memory=photocraft_raster::memory::try_reserve_operation(u64::from(bounds.width())*u64::from(bounds.height())*16+8*1024*1024).map_err(|e|e.to_string())?;
 let image=photocraft_algo::Image::read(surface,bounds);
 if image.ch!=1||image.data.iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return Err("Retain finite single-channel Lens depth samples between zero and one.".into());}
 let mut plane=Surface::new(PixelFormat::new(ColorMode::Grayscale,SampleType::F32,false));plane.write_region(bounds,&image.data);
 let mut doc=Document::new("Canvas Lens depth",source.size,ColorMode::Rgb,SampleType::F32);doc.layers.push(Layer::raster("Empty Lens RGB",doc.pixel_format()));doc.channels.push(AlphaChannel::new("Canvas Lens depth",plane));scalar_info(&doc)?;
 let document=engine.session.add_document(doc,None);let identity=engine.session.documents()[document].instance_id.to_string();Ok(serde_json::json!({"document":document,"identity":identity,"width":bounds.width(),"height":bounds.height()}))
}
/// Read the actual retained source placement; a bounding box is not a scope transform.
pub fn scope_info(engine:&Headless,p:&Value)->Result<Value,String>{
 use photocraft_doc::{LayerId,LayerContent,SmartSource};
 if !p.as_object().is_some_and(|p|p.len()==1&&p.contains_key("layer")){return Err("Read one exact native Lens contents container.".into());}
 let doc=&engine.session.active().ok_or("Keep the Lens parent document active.")?.doc;
 let id=LayerId(p["layer"].as_u64().ok_or("Choose the exact Lens contents container.")?);
 let LayerContent::Smart(sm)=&doc.layer(id).ok_or("Restore the Lens contents container.")?.content else{return Err("Keep the Lens container as its retained Smart Object.".into());};
 let retained=match &sm.source{SmartSource::Generated{..}|SmartSource::Embedded{..}=>true,SmartSource::Linked{path}=>photocraft_io::linked::embedded_payload(&doc.metadata,path).is_some()};
 if !retained||sm.vector_preview.is_some()||sm.stack_mode.is_some(){return Err("Keep scoped Lens depth on retained editable native contents without a display substitute or stack mode.".into());}
 let placement=photocraft_engine::smart_cmds::placement(sm).0;
 if placement.iter().any(|v|!v.is_finite()||v.abs()>100000.){return Err("Restore a bounded finite Lens contents placement.".into());}
 let translated=sm.smart_filters.is_empty()&&sm.warp.is_none()&&[0,4,8].iter().all(|i|(placement[*i]-1.).abs()<=1e-9)&&[1,3,6,7].iter().all(|i|placement[*i].abs()<=1e-9)&&[2,5].iter().all(|i|placement[*i].fract()==0.);
 Ok(serde_json::json!({"contentsId":sm.contents_id.0.to_string(),"origin":if translated{serde_json::json!([placement[2] as i32,placement[5] as i32])}else{Value::Null}}))
}
fn small_lens_params(params:&Value)->Result<(),String>{
 let keys=["radius","shape","bladeCurvature","rotation","brightness","threshold","noise","distribution","monochromatic","depthMap","focalDistance","invert","seed","depthChannel","target"];
 if !params.as_object().is_some_and(|p|p.keys().all(|k|keys.contains(&k.as_str()))){return Err("Send only small Lens parameters; immutable f32 snapshots stay inside the native worker.".into());}
 for (key,max) in [("radius",100.0),("bladeCurvature",100.0),("rotation",360.0),("brightness",100.0),("threshold",255.0),("noise",100.0),("focalDistance",255.0)]{if !params[key].as_f64().is_some_and(|v|v.is_finite()&&(0.0..=max).contains(&v)){return Err(format!("Restore bounded Lens {key} before changing its scalar source."));}}
 if !params["shape"].as_str().is_some_and(|s|["triangle","square","pentagon","hexagon","heptagon","octagon"].contains(&s))||!params["distribution"].as_str().is_some_and(|s|["uniform","gaussian"].contains(&s))||!matches!(params["depthMap"].as_str(),Some("none"|"transparency"|"channel"|"layerMask"))||!params["monochromatic"].is_boolean()||!params["invert"].is_boolean()||params["seed"].as_u64()!=Some(0){return Err("Restore the exact supported Lens iris, distribution, scalar depth mode and deterministic seed.".into());}
 if params.get("target").is_some_and(|value|value.as_str()!=Some("pixels")){return Err("Keep Lens updates on their native pixel filter target.".into());}
 if params.get("depthChannel").is_some_and(|v|!v.as_str().is_some_and(|s|!s.is_empty()&&s.len()<=100&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-'))){return Err("Restore the stable saved Lens channel identity.".into());}Ok(())
}
fn source_snapshot(engine:&Headless,p:&Value)->Result<Value,String>{
 let current=engine.session.active_index().ok_or("Keep the target Lens document active.")?;
  let index=p["sourceDocument"].as_u64().and_then(|v|usize::try_from(v).ok()).ok_or("Choose the owned immutable Lens scalar document.")?;
  if index==current||index.checked_add(1)!=Some(engine.session.documents().len()){return Err("Keep the immutable Lens source as the separately owned session tail.".into());}
  let source=&engine.session.documents()[index].doc;scalar_info(source)?;
  let point=|key:&str|->Result<[i32;2],String>{let values=p[key].as_array().filter(|v|v.len()==2).ok_or("Retain two exact scalar scope coordinates.")?;let mut out=[0;2];for(i,v)in values.iter().enumerate(){out[i]=v.as_i64().and_then(|v|i32::try_from(v).ok()).filter(|v|v.unsigned_abs()<=100000).ok_or("Keep scalar scope coordinates within one hundred thousand pixels.")?;}Ok(out)};
  let origin=point("origin")?;let source_origin=point("sourceOrigin")?;
  let mut image=photocraft_algo::Image::read(&source.channels[0].surface,source.bounds());let x=source_origin[0]-origin[0];let y=source_origin[1]-origin[1];
  if x.unsigned_abs()>100000||y.unsigned_abs()>100000{return Err("Keep the composed Lens scalar frame within supported native coordinates.".into());}
  image.rect=photocraft_geom::Rect::new(x,y,x+image.rect.width() as i32,y+image.rect.height() as i32);photocraft_engine::lens_depth::encode(&image)
}
pub fn create(engine:&mut Headless,p:&Value)->Result<Value,String>{
 use photocraft_doc::{LayerId,LayerContent};
 if !p.as_object().is_some_and(|p|p.keys().all(|k|["layer","params","sourceDocument","sourceOrigin","origin"].contains(&k.as_str()))){return Err("Create one Lens filter using only its exact owned scalar source and scope.".into());}
 small_lens_params(&p["params"])?;
 if !matches!(p["params"]["depthMap"].as_str(),Some("channel"|"layerMask")){return Err("Use native scalar creation only for channel or raw-mask Lens depth.".into());}
 let layer=LayerId(p["layer"].as_u64().ok_or("Select the exact Lens wrapper before scalar creation.")?);
 let active=engine.session.active().ok_or("Keep the Lens target active.")?;
 if active.active_layer!=Some(layer)||!matches!(active.doc.layer(layer).map(|l|&l.content),Some(LayerContent::Smart(_))){return Err("Select the retained Smart wrapper before appending its Lens filter.".into());}
 let snapshot=source_snapshot(engine,p)?;
 let mut bytes=snapshot["f32le"].as_str().map_or(0,str::len);
 for(_,_,row)in active.doc.walk(){if let LayerContent::Smart(smart)=&row.content{for filter in &smart.smart_filters{if let Some(text)=filter.params.get("__canvasLensDepth").and_then(|v|v["f32le"].as_str()){bytes=bytes.saturating_add(text.len());}}}}
 if bytes>24*1024*1024{return Err("Keep native Lens depth snapshots below the existing 24 MiB aggregate budget.".into());}
 let mut params=p["params"].clone();params.as_object_mut().unwrap().insert("__canvasLensDepth".into(),snapshot);
 photocraft_engine::lens_depth::validate_stored(&params)?;
 engine.command_run("filter.blur.lensBlur",params).map_err(|e|e.to_string())
}
/// Preserve or replace one native snapshot without sending its f32le through command transport.
pub fn update(engine:&mut Headless,p:&Value)->Result<Value,String>{
 use photocraft_doc::{LayerId,LayerContent};
 if !p.as_object().is_some_and(|p|p.keys().all(|k|["layer","index","params","sourceDocument","sourceOrigin","origin"].contains(&k.as_str()))){return Err("Update one existing Lens filter using only its owned scalar source and exact scope origin.".into());}
 let layer=LayerId(p["layer"].as_u64().ok_or("Choose the existing Smart Lens target.")?);if p["index"].as_u64()!=Some(0){return Err("Update only the proved single-filter Lens wrapper at index zero.".into());}
 small_lens_params(&p["params"])?;
 engine.session.active_index().ok_or("Keep the target Lens document active.")?;
 let target=&engine.session.active().unwrap().doc;let LayerContent::Smart(smart)=&target.layer(layer).ok_or("Restore the exact Lens target.")?.content else{return Err("Choose an existing Smart Lens target.".into());};
 if smart.smart_filters.len()!=1||smart.smart_filters[0].command!="filter.blur.lensBlur"{return Err("Preserve one existing Lens filter and its native command identity.".into());}
 let mut params=p["params"].clone();
 let snapshot=if matches!(params["depthMap"].as_str(),Some("none"|"transparency")){if ["sourceDocument","sourceOrigin","origin"].iter().any(|key|p.get(*key).is_some()){return Err("Remove external scalar bindings before choosing intrinsic Lens depth.".into());}None}else if let Some(value)=p.get("sourceDocument"){
  let _=value;Some(source_snapshot(engine,p)?)
 }else{
  if p.get("origin").is_some()||p.get("sourceOrigin").is_some(){return Err("Preserve the stored Lens scope when no new scalar source is supplied.".into());}
  Some(smart.smart_filters[0].params.get("__canvasLensDepth").cloned().ok_or("Restore the existing native Lens scalar snapshot before revising its parameters.")?)
 };
 if let Some(snapshot)=snapshot{params.as_object_mut().unwrap().insert("__canvasLensDepth".into(),snapshot);}
 photocraft_engine::lens_depth::validate_stored(&params)?;
 let mut bytes=0usize;for(_,_,row)in target.walk(){if let LayerContent::Smart(s)=&row.content{for(index,filter)in s.smart_filters.iter().enumerate(){if row.id==layer&&index==0{continue;}if let Some(text)=filter.params.get("__canvasLensDepth").and_then(|p|p["f32le"].as_str()){bytes=bytes.saturating_add(text.len());}}}}
 bytes=bytes.saturating_add(params["__canvasLensDepth"]["f32le"].as_str().map_or(0,str::len));if bytes>24*1024*1024{return Err("Keep native Lens depth snapshots below the existing 24 MiB aggregate budget.".into());}
 engine.command_run("layer.smartFilter.setParams",serde_json::json!({"layer":layer.0,"index":0,"params":params,"replace":true})).map_err(|e|e.to_string())
}

#[cfg(test)]
mod scalar_tests{
 use super::*;
 use photocraft_doc::{Document,ColorMode,SampleType,Layer,LayerContent,PixelFormat,AlphaChannel,Size,Rect,LayerId};
 use photocraft_raster::Surface;
 use serde_json::json;
 fn seed(sample:SampleType)->Headless{
  let mut doc=Document::new("Scalar source",Size::new(8,6),ColorMode::Rgb,SampleType::F32);
  let mut rgb=Surface::new(PixelFormat::RGBA32F);rgb.fill_rect(Rect::new(0,0,8,6),&[0.2,0.5,0.7,1.0]);doc.layers.push(Layer::new("Pixels",LayerContent::Raster(rgb)));
  let mut alpha=Surface::new(PixelFormat::new(ColorMode::Grayscale,sample,false));alpha.fill_rect(Rect::new(-3,-2,9,8),&[0.12345679]);alpha.fill_rect(Rect::new(2,1,5,4),&[0.7654321]);doc.channels.push(AlphaChannel::new("Depth",alpha));
  let mut engine=Headless::new();engine.session.add_document(doc,None);engine
 }
 #[test]fn scalar_artifacts_keep_fractional_samples_and_source_ownership(){
  for sample in [SampleType::U16,SampleType::F32]{
   let mut engine=seed(sample);let original=engine.session.active().unwrap().doc.clone();let expected=capture(&engine,&json!({"channel":0})).unwrap();
   let opened=capture_artifact(&mut engine,&json!({"channel":0})).unwrap();assert_eq!(opened["document"],1);assert_eq!(info(&engine).unwrap()["format"],"Gray32");assert_eq!(capture(&engine,&json!({"channel":0})).unwrap(),expected);
   assert!(std::sync::Arc::ptr_eq(&original,&engine.session.documents()[0].doc));engine.close(Some(1)).unwrap();engine.session.set_active(0);assert_eq!(capture(&engine,&json!({"channel":0})).unwrap(),expected);
   let before=engine.session.documents().len();assert!(capture_artifact(&mut engine,&json!({"channel":0,"path":"/outside"})).is_err());assert_eq!(engine.session.documents().len(),before);
  }
 }
 #[test]fn scoped_lens_info_reports_actual_placement_and_shared_identity_without_mutation(){
  let mut engine=seed(SampleType::F32);let layer=engine.session.active().unwrap().doc.layers[0].id;let smart=engine.command_run("layer.smartObjects.convertToSmartObject",json!({"layer":layer.0})).unwrap();let layer=LayerId(smart["layer"].as_u64().unwrap());
  let info=scope_info(&engine,&json!({"layer":layer.0})).unwrap();assert!(info["contentsId"].is_string());assert_eq!(info["origin"],json!([0,0]));let before=engine.session.active().unwrap().doc.clone();scope_info(&engine,&json!({"layer":layer.0})).unwrap();assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  engine.session.edit("Synthetic scope translation",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(layer).unwrap().content else{unreachable!()};sm.transform.m[4]=3.;sm.transform.m[5]=-2.;Ok(())}).unwrap();assert_eq!(scope_info(&engine,&json!({"layer":layer.0})).unwrap()["origin"],json!([3,-2]));
  engine.session.edit("Synthetic fractional scope",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(layer).unwrap().content else{unreachable!()};sm.transform.m[4]=3.5;Ok(())}).unwrap();assert!(scope_info(&engine,&json!({"layer":layer.0})).unwrap()["origin"].is_null());assert!(scope_info(&engine,&json!({"layer":layer.0,"path":"/outside"})).is_err());
 }
 #[test]fn initial_scalar_creation_appends_without_json_roundtrip_and_refuses_wrong_owner(){
  let mut engine=seed(SampleType::F32);let expected=capture(&engine,&json!({"channel":0})).unwrap();
  let layer=engine.session.active().unwrap().doc.layers[0].id;
  let smart=engine.command_run("layer.smartObjects.convertToSmartObject",json!({"layer":layer.0})).unwrap();let layer=LayerId(smart["layer"].as_u64().unwrap());engine.session.set_active_layer(Some(layer));
  engine.command_run("filter.blur.gaussianBlur",json!({"radius":0.5})).unwrap();
  let opened=capture_artifact(&mut engine,&json!({"channel":0})).unwrap();assert!(opened["identity"].is_string());engine.session.set_active(0);
  let params=json!({"radius":0,"shape":"hexagon","bladeCurvature":0,"rotation":0,"brightness":0,"threshold":255,"noise":0,"distribution":"uniform","monochromatic":false,"depthMap":"channel","depthChannel":"depth","target":"pixels","focalDistance":0,"invert":false,"seed":0});
  let request=json!({"layer":layer.0,"params":params,"sourceDocument":1,"sourceOrigin":[0,0],"origin":[0,0]});
  let before=engine.session.active().unwrap().doc.clone();let mut bad=request.clone();bad["layer"]=json!(u64::MAX);assert!(create(&mut engine,&bad).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  create(&mut engine,&request).unwrap();let LayerContent::Smart(s)=&engine.session.active().unwrap().doc.layer(layer).unwrap().content else{panic!()};assert_eq!(s.smart_filters.len(),2);assert_eq!(s.smart_filters[0].command,"filter.blur.gaussianBlur");assert_eq!(s.smart_filters[1].params["__canvasLensDepth"],expected);
 }
 #[test]fn lens_updates_keep_large_snapshots_native_and_compose_scope_once(){
  let mut engine=seed(SampleType::F32);let expected=capture(&engine,&json!({"channel":0})).unwrap();
  let layer=engine.session.active().unwrap().doc.layers[0].id;
  let result=engine.command_run("layer.smartObjects.convertToSmartObject",json!({"layer":layer.0})).unwrap();let layer=LayerId(result["layer"].as_u64().unwrap());
  engine.command_run("layer.select",json!({"layer":layer.0})).unwrap();
  engine.command_run("filter.blur.lensBlur",json!({"radius":0,"depthMap":"none"})).unwrap();
  capture_artifact(&mut engine,&json!({"channel":0})).unwrap();engine.session.set_active(0);
  let mut params=json!({"radius":0,"shape":"hexagon","bladeCurvature":0,"rotation":0,"brightness":0,"threshold":255,"noise":0,"distribution":"uniform","monochromatic":false,"depthMap":"channel","depthChannel":"depth","target":"pixels","focalDistance":0,"invert":false,"seed":0});
  update(&mut engine,&json!({"layer":layer.0,"index":0,"params":params,"sourceDocument":1,"sourceOrigin":[0,0],"origin":[3,-2]})).unwrap();
  let snapshot=|engine:&Headless|{let LayerContent::Smart(s)=&engine.session.active().unwrap().doc.layer(layer).unwrap().content else{panic!()};s.smart_filters[0].params["__canvasLensDepth"].clone()};
  let first=snapshot(&engine);assert_eq!(first["f32le"],expected["f32le"]);assert_eq!(first["rect"],json!([-3,2,8,6]));
  params["radius"]=json!(1);update(&mut engine,&json!({"layer":layer.0,"index":0,"params":params})).unwrap();assert_eq!(snapshot(&engine),first);
  let before=engine.session.active().unwrap().doc.clone();assert!(update(&mut engine,&json!({"layer":layer.0,"index":1,"params":params})).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  for source in [usize::MAX,engine.session.documents().len()]{assert!(update(&mut engine,&json!({"layer":layer.0,"index":0,"params":params,"sourceDocument":source,"sourceOrigin":[0,0],"origin":[0,0]})).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));}
  params["__canvasLensDepth"]=first;assert!(update(&mut engine,&json!({"layer":layer.0,"index":0,"params":params})).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  params.as_object_mut().unwrap().remove("__canvasLensDepth");for mode in ["none","transparency"]{params["depthMap"]=json!(mode);update(&mut engine,&json!({"layer":layer.0,"index":0,"params":params})).unwrap();assert!(snapshot(&engine).is_null());}
 }
}
#[cfg(test)]
mod typed_validation_tests{
 use super::*;
 use photocraft_doc::{Document,Size,ColorMode,SampleType,Layer,LayerContent,SmartSource,GeneratedSmartSource};
 use std::sync::Arc;
 #[test]fn typed_large_source_validation_never_roundtrips_bytes_or_changes_legacy_admission(){
  let mut engine=Headless::new();
  let mut root=Document::new("Validation root",Size::new(11,9),ColorMode::Rgb,SampleType::U8);
  let mut pixels=Layer::raster("Original",root.pixel_format());pixels.surface_mut().unwrap().fill_rect(photocraft_geom::Rect::new(0,0,11,9),&[0.2,0.4,0.6,1.]);root.layers.push(pixels);engine.session.add_document(root,None);
  let result=engine.command_run("layer.smartObjects.convertToSmartObject",serde_json::json!({})).unwrap();let id=photocraft_doc::LayerId(result["layer"].as_u64().unwrap());
  let mut large=Document::new("Already owned typed source",Size::new(6000,3600),ColorMode::Rgb,SampleType::U8);
  let mut pixels=Layer::raster("Sparse full frame",large.pixel_format());pixels.surface_mut().unwrap().fill_rect(photocraft_geom::Rect::new(5999,3599,6000,3600),&[0.7,0.2,0.1,0.5]);large.layers.push(pixels);
  let encoded=photocraft_format::save_to_bytes(&large,&Default::default()).unwrap();
  let source=Arc::new(GeneratedSmartSource::new(large));let weak=Arc::downgrade(&source);
  engine.session.edit("Bind typed validation fixture",|doc,_|{let LayerContent::Smart(s)=&mut doc.layer_mut(id).unwrap().content else{panic!()};s.source=SmartSource::Generated{file_name:"owned.pcraft".into(),source:source.clone()};Ok(())}).unwrap();
  let before=engine.session.active().unwrap().doc.clone();validate(&engine).unwrap();assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert!(weak.upgrade().is_some());
  engine.session.edit("Restore legacy encoded fixture",|doc,_|{let LayerContent::Smart(s)=&mut doc.layer_mut(id).unwrap().content else{panic!()};s.source=SmartSource::Embedded{file_name:"legacy.pcraft".into(),bytes:Arc::new(encoded.clone())};Ok(())}).unwrap();
  let before=engine.session.active().unwrap().doc.clone();let error=validate(&engine).unwrap_err();assert!(error.contains("16777216"),"{error}");assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  for size in[Size::new(12001,1),Size::new(6001,4000)]{
   let mut outside=source.document().clone();outside.size=size;
   engine.session.edit("Bind outside typed frame",|doc,_|{let LayerContent::Smart(s)=&mut doc.layer_mut(id).unwrap().content else{panic!()};s.source=SmartSource::Generated{file_name:"outside.pcraft".into(),source:Arc::new(GeneratedSmartSource::new(outside.clone()))};Ok(())}).unwrap();
   let before=engine.session.active().unwrap().doc.clone();let error=validate(&engine).unwrap_err();assert!(error.contains("source-frame policy"),"{error}");assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  }
 }
}
