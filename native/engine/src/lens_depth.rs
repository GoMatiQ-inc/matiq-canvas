use photocraft_automation::Headless;
use serde_json::Value;
pub fn capture(engine:&Headless,params:&Value)->Result<Value,String>{
 let i=params["channel"].as_u64().and_then(|i|usize::try_from(i).ok()).ok_or("Choose a saved alpha channel for Lens Blur depth.")?;
 let doc=&engine.session.active().ok_or("Open the photo before preparing Lens Blur depth.")?.doc;
 let channel=doc.channels.get(i).ok_or("Restore the saved depth channel.")?;
 if channel.spot.is_some(){return Err("Choose alpha coverage rather than a spot ink for Lens Blur depth.".into());}
 let b=doc.bounds();if u64::from(b.width())*u64::from(b.height())>1_048_576{return Err("Use Lens Blur depth snapshots up to one megapixel; the original remains retained.".into());}
 photocraft_engine::lens_depth::encode(&photocraft_algo::Image::read(&channel.surface,b))
}


fn validate_document(doc:&mut photocraft_doc::Document,depth:u32,budget:&mut u64)->Result<usize,photocraft_engine::EngineError>{
 for (_,_,layer) in doc.walk(){if let photocraft_doc::LayerContent::Smart(smart)=&layer.content{for filter in &smart.smart_filters{if filter.command=="filter.blur.lensBlur"{photocraft_engine::lens_depth::validate_stored(&filter.params).map_err(photocraft_engine::EngineError::Other)?;}}}}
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
