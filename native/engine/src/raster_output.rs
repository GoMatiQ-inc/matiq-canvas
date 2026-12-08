//! Existing raster and normalized-field encoders publish through the job's persistent capability.
use photocraft_automation::{Headless,security::content_sha256};
use serde_json::{Value,json};
use std::path::Path;
const MAX_BYTES:usize=80<<20;
fn settings<'a>(params:&'a Value,key:&str)->Result<(&'a str,&'a Value),String>{
 if params.as_object().is_none_or(|p|p.keys().any(|k|k!="path"&&k!=key)){return Err("Supply only the owned image output path and existing encoder settings.".into());}
 let path=params["path"].as_str().filter(|p|!p.is_empty()).ok_or("Choose the owned image output path.")?;
 let settings=&params[key];if !settings.is_object(){return Err("Supply the existing bounded image encoder settings.".into());}
 Ok((path,settings))
}
fn publish(engine:&Headless,path:&str,mut metadata:Value,bytes:Vec<u8>,limit:usize)->Result<Value,String>{
 if bytes.len()>limit{return Err("Keep encoded image output within its existing byte budget; reduce output dimensions.".into());}
 engine.write_render(Path::new(path),&bytes).map_err(|e|e.to_string())?;
 metadata["encodedBytes"]=json!(bytes.len());metadata["sha256"]=json!(content_sha256(&bytes));Ok(metadata)
}
pub fn save(engine:&Headless,params:&Value,renderer:&mut crate::gpu::Renderer)->Result<Value,String>{
 let (path,render)=settings(params,"render")?;
 let (metadata,bytes)=crate::preview::encoded(engine,render,renderer)?;
 //4096² RGBA8 is at most64MiB; reserve16MiB for encoded framing.
 publish(engine,path,metadata,bytes,MAX_BYTES)
}
pub fn save_field(engine:&Headless,params:&Value)->Result<Value,String>{
 let (path,field)=settings(params,"field")?;
 let (metadata,bytes)=crate::image_field::encoded(engine,field)?;
 publish(engine,path,metadata,bytes,24<<20)
}
