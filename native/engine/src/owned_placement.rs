//! Place a frozen Photo COW source through the pinned placement pipeline without encoded copies.
use photocraft_automation::Headless;
use photocraft_doc::{ColorMode,SampleType};
use serde_json::{Value,json};
pub fn place(engine:&mut Headless,params:&Value)->Result<Value,String>{
 if !photocraft_raster::spill::owned_configured(){return Err("Configure the owned worker before placing a large Photo source.".into())}photocraft_raster::spill::owned_health()?;
 if params.as_object().is_none_or(|p|p.len()!=2||p.keys().any(|k|!["source","target"].contains(&k.as_str()))){return Err("Identify only the exact source and target document instances for Photo placement.".into())}
 let owner=|key:&str|->Result<usize,String>{let row=&params[key];if row.as_object().is_none_or(|p|p.len()!=2||p.keys().any(|k|!["index","identity"].contains(&k.as_str()))){return Err(format!("Bind the {key} to its exact runtime index and identity."))}let index=row["index"].as_u64().and_then(|v|usize::try_from(v).ok()).ok_or("Use a bounded document index")?;let state=engine.session.documents().get(index).ok_or("Keep the owned Photo placement document open")?;if row["identity"].as_str()!=Some(state.instance_id.to_string().as_str()){return Err(format!("The {key} instance changed; preserve the replacement document."))}Ok(index)};
 let source=owner("source")?;let target=owner("target")?;
 if source==target||engine.session.active_index()!=Some(target){return Err("Activate the exact distinct target page before placing its owned Photo source.".into())}
 let source=engine.session.documents()[source].doc.clone();let page=&engine.session.documents()[target].doc;
 if [&source,page].iter().any(|d|d.mode!=ColorMode::Rgb||d.depth!=SampleType::F32){return Err("Freeze the Photo source and target page as float RGB before placement.".into())}
 crate::import_admission::owned_geometry(source.size.width,source.size.height)?;
 if page.size.width>4096||page.size.height>4096||u64::from(page.size.width)*u64::from(page.size.height)>16_000_000{return Err("Keep the Design output page inside its existing pixel budget.".into())}
 let params=json!({"scale":100,"fit":false,"center":[f64::from(source.size.width)/2.,f64::from(source.size.height)/2.]});
 photocraft_engine::file_cmds::place_document(&mut engine.session,"Owned Photo source.pcraft",source,&params).map_err(|e|e.to_string())
}
