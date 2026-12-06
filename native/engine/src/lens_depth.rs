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


fn validate_document(doc:&mut photocraft_doc::Document,depth:u32,budget:&mut u64)->Result<usize,photocraft_engine::EngineError>{
 for (_,_,layer) in doc.walk(){if let photocraft_doc::LayerContent::Smart(smart)=&layer.content{for filter in &smart.smart_filters{if filter.command=="filter.sharpen.smartSharpen"{photocraft_engine::canvas_deblur::validate(&filter.params).map_err(photocraft_engine::EngineError::Other)?;}if filter.command=="filter.blur.lensBlur"{photocraft_engine::lens_depth::validate_stored(&filter.params).map_err(photocraft_engine::EngineError::Other)?;}if matches!(filter.command.as_str(),"edit.perspectiveWarp"|"layer.smartObjects.perspectiveWarp"){photocraft_engine::distort_cmds::perspective_params(&filter.command,&filter.params)?;}}}}
 crate::puppet_psd::rewrite_sources(doc,depth,budget,validate_document)?;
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
 validate_document(&mut copy,0,&mut budget).map_err(|e|e.to_string())?;
 *last=Arc::downgrade(doc);Ok(())
}
