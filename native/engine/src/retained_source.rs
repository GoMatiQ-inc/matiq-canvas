//! Bind a previously hashed retained source to the exact capability-opened decoder handle.
use photocraft_automation::{AutomationError,Headless};
use serde_json::Value;
#[cfg(any(unix,windows))]use serde_json::json;
use std::{fs::File,path::Path};
pub(crate) fn identity(file:&File)->Result<Value,AutomationError>{
 let metadata=file.metadata().map_err(|e|AutomationError::Io(e.to_string()))?;
 if !metadata.is_file(){return Err(AutomationError::BadRequest("Open a regular retained source before decoding its pixels.".into()));}
 #[cfg(unix)]{
  use std::os::unix::fs::MetadataExt;
  let ns=|seconds:i64,nanos:i64|(i128::from(seconds)*1_000_000_000+i128::from(nanos)).to_string();
  Ok(json!({"version":1,"dev":metadata.dev().to_string(),"ino":metadata.ino().to_string(),"size":metadata.len().to_string(),"mtimeNs":ns(metadata.mtime(),metadata.mtime_nsec()),"ctimeNs":ns(metadata.ctime(),metadata.ctime_nsec())}))
 }
 #[cfg(windows)]{
  let value=photocraft_raster::owned_windows::stat(file).map_err(|e|AutomationError::Io(e.to_string()))?;
  if value.attributes&0x400!=0{return Err(AutomationError::BadRequest("Open only the exact plain retained source, never a Windows reparse point.".into()))}
  Ok(json!({"version":1,"dev":value.dev.to_string(),"ino":value.ino.to_string(),"size":value.len.to_string(),"mtimeNs":value.mtime_ns.to_string(),"ctimeNs":value.ctime_ns.to_string()}))
 }
 #[cfg(not(any(unix,windows)))]{
  Err(AutomationError::BadRequest("Use full source verification on this platform until exact decoder-handle identity is supported.".into()))
 }
}
pub fn open(engine:&mut Headless,params:&Value)->Result<Value,String>{
 if params.as_object().is_none_or(|p|p.keys().any(|k|k!="path"&&k!="identity")){return Err("Supply only the retained source path and observed decoder-handle identity.".into());}
 let path=params["path"].as_str().ok_or("Choose the verified retained source path.")?;
 let expected=&params["identity"];
 if expected.as_object().is_none_or(|p|p.len()!=6)||expected["version"]!=1||["dev","ino","size","mtimeNs","ctimeNs"].iter().any(|k|expected[k].as_str().is_none()){
  return Err("Bind the retained source to its complete versioned file identity.".into());
 }
 engine.open_with_options_checked(Path::new(path),&Default::default(),|file,_|{
  if identity(file)?!=*expected{return Err(AutomationError::BadRequest("The retained source identity changed after hashing. Preserve its snapshot and verify it again before decoding.".into()));}Ok(())
 }).map_err(|e|e.to_string())
}
#[cfg(all(test,any(unix,windows)))]
mod tests{
 use super::*;
 use photocraft_automation::AuthorizedWorkspace;
 use photocraft_doc::{Document,Size,ColorMode,SampleType};
 use std::{fs,panic::{catch_unwind,AssertUnwindSafe},process::Command};
 fn node_identity(path:&Path)->Value{
  let output=Command::new("node").args(["-e","const s=require('node:fs').statSync(process.argv[1],{bigint:true});process.stdout.write(JSON.stringify({version:1,...Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(k=>[k,s[k].toString()]))}));"]).arg(path).output().unwrap();
  assert!(output.status.success(),"Read this owned test file with the existing Node runtime");serde_json::from_slice(&output.stdout).unwrap()
 }
 #[test]fn node_observed_identity_matches_exact_decoder_fd_and_refuses_replacement_or_outside_authority(){
  let root=std::env::temp_dir().join(format!("canvas-retained-source-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));let inside=root.join("inside");fs::create_dir_all(&inside).unwrap();
  let source=inside.join("source.pcraft");let outside=root.join("outside.pcraft");
  let document=Document::new("Retained",Size::new(3,2),ColorMode::Rgb,SampleType::U8);
  let bytes=photocraft_format::PcraftWriter::new().save_zip(&document,&Default::default()).unwrap().0;fs::write(&source,&bytes).unwrap();fs::write(&outside,&bytes).unwrap();
  let result=catch_unwind(AssertUnwindSafe(||{
   let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&inside),Some(&inside)).unwrap());engine.session.add_document(Document::new("Keep main",Size::new(7,5),ColorMode::Rgb,SampleType::U8),None);let previous=engine.session_list();
   let observed=node_identity(&source);assert_eq!(identity(&File::open(&source).unwrap()).unwrap(),observed);
   let opened=open(&mut engine,&json!({"path":source,"identity":observed})).unwrap();assert_eq!(opened["index"],1);assert!(opened["identity"].is_string());assert_eq!(opened["width"],3);engine.close(Some(1)).unwrap();assert_eq!(engine.session_list(),previous);
   let replacement=inside.join("replacement.pcraft");fs::write(&replacement,&bytes).unwrap();fs::rename(replacement,&source).unwrap();
   assert!(open(&mut engine,&json!({"path":source,"identity":observed})).unwrap_err().contains("identity changed"));assert_eq!(engine.session_list(),previous);
   let fresh=open(&mut engine,&json!({"path":source,"identity":node_identity(&source)})).unwrap();assert_eq!(fresh["index"],1);engine.close(Some(1)).unwrap();assert_eq!(engine.session_list(),previous);
   assert!(open(&mut engine,&json!({"path":outside,"identity":node_identity(&outside)})).is_err());assert_eq!(engine.session_list(),previous);
   let mut invalid=node_identity(&source);invalid["extra"]=json!(true);assert!(open(&mut engine,&json!({"path":source,"identity":invalid})).is_err());assert_eq!(fs::read(&source).unwrap(),bytes);
   #[cfg(target_os="linux")]for fd in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(path)=fs::read_link(fd.unwrap().path()){assert!(path!=source&&path!=outside,"Close every capability-opened source descriptor after the load-only decode");}}
  }));
  fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
 }
}
