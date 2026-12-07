//! The existing raster encoder writes into the export job's authorized workspace.
use photocraft_automation::{Headless,security::content_sha256};
use serde_json::{Value,json};
use std::path::Path;
const MAX_BYTES:usize=80<<20;
pub fn save(engine:&Headless,_root:&Path,params:&Value,renderer:&mut crate::gpu::Renderer)->Result<Value,String>{
 if params.as_object().is_none_or(|p|p.keys().any(|k|k!="path"&&k!="render")){return Err("Supply only the owned raster output path and existing encoder settings.".into());}
 let path=params["path"].as_str().filter(|p|!p.is_empty()).ok_or("Choose the owned raster output path.")?;
 if !params["render"].is_object(){return Err("Supply the existing bounded raster encoder settings.".into());}
 let (mut metadata,bytes)=crate::preview::encoded(engine,&params["render"],renderer)?;
 // 4096² RGBA8 is at most64MiB; reserve16MiB for encoded framing.
 if bytes.len()>MAX_BYTES{return Err("Keep encoded raster output within eighty MiB; reduce output dimensions.".into());}
 engine.write_render(Path::new(path),&bytes).map_err(|e|e.to_string())?;
 metadata["encodedBytes"]=json!(bytes.len());metadata["sha256"]=json!(content_sha256(&bytes));
 Ok(metadata)
}
