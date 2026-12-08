//! Private generated-source seal preparation; called before the outer output writer.
use std::{collections::{HashMap,HashSet},path::Path,sync::Arc};
use photocraft_doc::{Document,GeneratedSmartSource,Layer,LayerContent,SmartSource};
use photocraft_automation::AuthorizedWorkspace;
use photocraft_format::{PcraftWriter,sealed_source::SealedSource};
use photocraft_engine::source_blob::{OwnedBlob,reserve_source_slots};
fn collect(layers:&[Layer],depth:usize,seen:&mut HashSet<u64>,ordered:&mut Vec<Arc<GeneratedSmartSource>>)->Result<(),String>{
 if depth>128{return Err("Keep generated source nesting within the native depth allowance.".into())}
 for layer in layers{
  if let Some(children)=layer.children(){collect(children,depth+1,seen,ordered)?;}
  if let LayerContent::Smart(smart)=&layer.content
   &&let SmartSource::Generated{source,..}=&smart.source
   &&seen.insert(source.runtime_id()){
    if seen.len()>64{return Err("Keep at most64 distinct generated sources before opening any source-stage descriptors.".into())}
    collect(&source.document().layers,depth+1,seen,ordered)?;if source.retained().is_none(){ordered.push(source.clone());}
   }
 }
 Ok(())
}
#[cfg(test)]
pub fn seal(workspace:&AuthorizedWorkspace,doc:&Document,stage:&Path)->Result<HashMap<u64,Arc<SealedSource>>,String>{
 seal_with_inputs(workspace,doc,stage,None,HashMap::new())
}
fn seal_with_inputs(workspace:&AuthorizedWorkspace,doc:&Document,stage:&Path,files:Option<&HashMap<u64,photocraft_automation::SourceStageIdentity>>,mut sealed:HashMap<u64,Arc<SealedSource>>)->Result<HashMap<u64,Arc<SealedSource>>,String>{
 // Full finite metadata/source-depth preflight precedes all creating callbacks.
 photocraft_format::retained_footprint(doc,16<<20).map_err(|e|e.to_string())?;
 let mut sources=Vec::new();collect(&doc.layers,0,&mut HashSet::new(),&mut sources)?;
 let wanted:HashSet<_>=sources.iter().map(|source|source.runtime_id()).collect();
 sealed.retain(|token,_|wanted.contains(token));sources.retain(|source|!sealed.contains_key(&source.runtime_id()));
 // This experimental route has its own disk-residency bound; existing byte-backed paths are unchanged.
 const TOTAL_SEALED_BYTES:u64=2<<30;
 let mut remaining=TOTAL_SEALED_BYTES;
 let mut slots=reserve_source_slots(sources.len())?;
 for source in sources{
  let file=stage.join(format!("source-{}.pcraft",source.runtime_id()));
  let file=file.to_str().ok_or("Use a UTF-8 owned source-stage path")?;
  let mut writer=PcraftWriter::new();writer.set_generated_sources(sealed.clone());
  let mut encode=|output:&mut dyn photocraft_format::atomic::WriteSeek|{
   writer.save_zip_stream(source.document(),&Default::default(),output).map_err(std::io::Error::other)?;Ok(())
  };
  let limit=remaining.min(1<<30).min(photocraft_engine::source_blob::remaining_source_bytes());
  if limit==0{return Err("Release prior anonymous source owners before preparing another document.".into())}
  let descriptor=match files{
   Some(files)=>workspace.seal_precreated_source_stream(file,limit,*files.get(&source.runtime_id()).ok_or("Keep every planned source-stage witness")?,&mut encode),
   None=>workspace.seal_source_stream(file,limit,&mut encode),
  }.map_err(|e|e.to_string())?;
  let blob=Arc::new(OwnedBlob::from_owned_sealed_file_with_slot(descriptor,slots.pop().ok_or("Reserve each source slot before opening it")?)?);
  let checked=Arc::new(SealedSource::new(blob).map_err(|e|e.to_string())?);
  remaining=remaining.checked_sub(checked.len()as u64).ok_or("Keep generated source disk residency within the sealed-byte allowance")?;
  sealed.insert(source.runtime_id(),checked);
 }
 Ok(sealed)
}

#[cfg(test)]
pub fn prepare(engine:&mut photocraft_automation::Headless,stage:&Path)->Result<usize,String>{
 let index=engine.session.active_index().ok_or("Open an owned native document before preparing its generated sources")?;
 let state=engine.session.documents().get(index).ok_or("Keep the current source document")?;
 let identity=state.instance_id;let doc=state.doc.clone();
 let workspace=engine.source_workspace().map_err(|e|e.to_string())?;
 let sealed=seal(&workspace,&doc,stage)?;let count=sealed.len();
 engine.set_sealed_generated_sources(index,identity,sealed).map_err(|e|e.to_string())?;Ok(count)
}

fn target(engine:&photocraft_automation::Headless,p:&serde_json::Value)->Result<(usize,u64,Arc<Document>),String>{
 let index=p["index"].as_u64().and_then(|n|usize::try_from(n).ok()).ok_or("Provide the exact owned document index")?;
 let identity=p["identity"].as_str().and_then(|s|s.parse::<u64>().ok()).ok_or("Provide the exact process-local document instance identity")?;
 if engine.session.active_index()!=Some(index){return Err("Keep the same owned document active before planning or sealing sources.".into())}
 let state=engine.session.documents().get(index).filter(|s|s.instance_id==identity).ok_or("Refuse a replaced native document instance before source-stage writes")?;
 Ok((index,identity,state.doc.clone()))
}
fn planned(doc:&Document)->Result<Vec<Arc<GeneratedSmartSource>>,String>{
 photocraft_format::retained_footprint(doc,16<<20).map_err(|e|e.to_string())?;
 let mut sources=Vec::new();collect(&doc.layers,0,&mut HashSet::new(),&mut sources)?;Ok(sources)
}
pub fn plan_request(engine:&photocraft_automation::Headless,p:&serde_json::Value)->Result<serde_json::Value,String>{
 if p.as_object().is_none_or(|o|o.keys().any(|k|!["index","identity"].contains(&k.as_str()))){return Err("Plan sources using only the owned index and identity.".into())}
 let(index,identity,doc)=target(engine,p)?;let mut sources=planned(&doc)?;
 let existing=engine.sealed_generated_keys(index,identity).map_err(|e|e.to_string())?;
 sources.retain(|source|!existing.contains(&source.runtime_id()));
 Ok(serde_json::json!({"index":index,"identity":identity.to_string(),"count":sources.len(),"sources":sources.iter().map(|source|serde_json::json!({"token":source.runtime_id().to_string(),"name":format!("source-{}.pcraft",source.runtime_id())})).collect::<Vec<_>>()}))
}
pub fn request(engine:&mut photocraft_automation::Headless,root:&Path,p:&serde_json::Value)->Result<serde_json::Value,String>{
 use photocraft_automation::SourceStageIdentity;
 if p.as_object().is_none_or(|o|o.keys().any(|k|!["index","identity","stageDirectory","files"].contains(&k.as_str()))){return Err("Prepare sources with the exact owned document, stage directory and planned file witnesses.".into())}
 let(index,identity,doc)=target(engine,p)?;let mut sources=planned(&doc)?;
 let all_wanted:HashSet<_>=sources.iter().map(|source|source.runtime_id()).collect();
 let existing=engine.sealed_generated_keys(index,identity).map_err(|e|e.to_string())?;
 sources.retain(|source|!existing.contains(&source.runtime_id()));
 let stage=p["stageDirectory"].as_str().ok_or("Provide the Node-owned canonical source-stage directory")?;
 #[cfg(windows)]let configured=root;
 let root=root.canonicalize().map_err(|e|e.to_string())?;
 #[cfg(windows)]let spelling=configured;
 #[cfg(not(windows))]let spelling=&root;
 let relative=Path::new(stage).strip_prefix(spelling).map_err(|_|"Keep source staging inside the original data-root capability")?;
 let parts=relative.components().map(|p|p.as_os_str().to_str()).collect::<Vec<_>>();
 if parts.len()!=2||parts[0]!=Some("source-stages"){return Err("Use root/source-stages/<owned UUIDv4> for source preparation.".into())}
 let uuid=parts[1].ok_or("Use a UTF-8 source-stage UUID")?;let bytes=uuid.as_bytes();
 if bytes.len()!=36||bytes[14]!=b'4'||!matches!(bytes[19],b'8'|b'9'|b'a'|b'b')||bytes.iter().enumerate().any(|(i,b)|if [8,13,18,23].contains(&i){*b!=b'-'}else{!b.is_ascii_hexdigit()||b.is_ascii_uppercase()}){
  return Err("Create a fresh lowercase UUIDv4 source-stage directory before preparing sources.".into())
 }
 if spelling.join("source-stages").join(uuid).to_str()!=Some(stage){return Err("Keep the canonical owned source-stage spelling without aliases or traversal.".into())}
 let rows=p["files"].as_array().filter(|rows|rows.len()==sources.len()).ok_or("Keep one exact empty file witness for every planned source")?;
 let wanted:HashSet<_>=sources.iter().map(|s|s.runtime_id()).collect();let mut files=HashMap::new();
 for row in rows{
  if row.as_object().is_none_or(|o|o.len()!=7||o.keys().any(|k|!["token","name","dev","ino","mtimeNs","ctimeNs","size"].contains(&k.as_str()))){return Err("Keep the exact planned source-stage witness fields.".into())}
  let token=row["token"].as_str().and_then(|s|s.parse::<u64>().ok()).filter(|n|wanted.contains(n)).ok_or("Keep each source token bound to the current immutable source set")?;
  if row["name"].as_str()!=Some(format!("source-{token}.pcraft").as_str())||row["size"].as_u64()!=Some(0){return Err("Keep the planned source-stage filename empty before handoff.".into())}
  let unsigned=|key:&str|row[key].as_str().and_then(|s|s.parse::<u64>().ok()).ok_or_else(||format!("Provide exact decimal {key} source-stage metadata"));
  let signed=|key:&str|row[key].as_str().and_then(|s|s.parse::<i128>().ok()).ok_or_else(||format!("Provide exact decimal {key} source-stage metadata"));
  let witness=SourceStageIdentity{dev:unsigned("dev")?,ino:unsigned("ino")?,mtime_ns:signed("mtimeNs")?,ctime_ns:signed("ctimeNs")?};
  if files.insert(token,witness).is_some(){return Err("Keep unique source-stage witnesses before creating any native source.".into())}
 }
 let workspace=engine.source_workspace().map_err(|e|e.to_string())?;
 // Strict request and file-witness validation precedes releasing obsolete per-instance seals.
 let initial=engine.reuse_sealed_generated_sources(index,identity,&all_wanted).map_err(|e|e.to_string())?;
 let count=files.len();
 let sealed=seal_with_inputs(&workspace,&doc,Path::new(stage),Some(&files),initial)?;
 engine.set_sealed_generated_sources(index,identity,sealed).map_err(|e|e.to_string())?;
 Ok(serde_json::json!({"prepared":true,"index":index,"identity":identity.to_string(),"count":count}))
}
