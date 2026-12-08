//! Private fixed-policy scratch installation for one fresh disposable native worker.
use photocraft_automation::Headless;
use serde_json::{Value,json};
use std::path::Path;
static STARTUP:std::sync::OnceLock<photocraft_raster::spill::StartupWitness>=std::sync::OnceLock::new();
static USED:std::sync::atomic::AtomicBool=std::sync::atomic::AtomicBool::new(false);
pub fn record_startup()->Result<(),String>{
    STARTUP.set(photocraft_raster::spill::capture_startup()?).map_err(|_|"Record this worker startup exactly once.".to_owned())
}
pub fn note_request(request:&Value){
    if !matches!(request["method"].as_str(),Some("session.list"|"canvas.processBirth"|"canvas.ownedScratchStatus"|"canvas.configureOwnedScratch"|"canvas.syncOwnedSourceStage")){
        USED.store(true,std::sync::atomic::Ordering::Release);
    }
}
pub fn guard(request:&Value)->Result<(),String>{
 let method=request["method"].as_str().unwrap_or("");
 let cleanup=matches!(method,"canvas.syncOwnedSourceStage"|"canvas.configureOwnedScratch"|"canvas.ownedScratchStatus"|"canvas.recoverWorkspaceCleanup"|"canvas.closeOwnedDocument"|"canvas.activateOwnedDocument"|"doc.close"|"session.list"|"doc.inspect")
  ||(method=="canvas.sourceCache"&&request["params"]["action"]=="clear");
 if cleanup{Ok(())}else{photocraft_raster::spill::owned_health()}
}
/// Classify only the actual poisoned owned state, retaining an operation's original detail.
pub fn attach_failure(request:&Value,response:&mut Value){
 if let Err(error)=guard(request){
  let primary=response["error"].as_str().or_else(||response["error"]["message"].as_str());
  let message=match primary{Some(primary)if primary!=error=>format!("{error}; operation detail: {primary}"),_=>error};
  *response=json!({"id":request["id"],"ok":false,"error":{"code":"CANVAS_OWNED_SCRATCH_FAILED","message":message}});
 }
}
pub fn status(params:&Value)->Result<Value,String>{
 if params.as_object().is_none_or(|o|!o.is_empty()){return Err("Inspect owned scratch with an empty parameter object.".into())}
 let healthy=photocraft_raster::spill::owned_health();
 let(snapshot,budgets,_)=photocraft_raster::memory::stats();
 Ok(json!({"configured":photocraft_raster::spill::owned_configured(),"healthy":healthy.is_ok(),"error":healthy.err(),"memory":snapshot,"budgets":budgets,"spill":photocraft_raster::spill::stats()}))
}
#[cfg(any(unix,windows))]
pub fn configure(engine:&mut Headless,root:&Path,params:&Value)->Result<Value,String>{
 use photocraft_automation::SourceStageIdentity;
 if params.as_object().is_none_or(|o|o.len()!=4||o.keys().any(|k|!["session","stageDirectory","file","policy"].contains(&k.as_str()))){return Err("Configure only the witnessed scratch file, exact empty session and fixed owned policy.".into())}
 if params["session"]!=json!({"documents":[],"activeIdentity":null})||!engine.session.documents().is_empty()||engine.session.active_index().is_some(){return Err("Configure scratch on a fresh empty native worker before opening its first document.".into())}
 if photocraft_raster::spill::owned_configured(){return Err("Keep the existing scratch owner until its original worker exits; do not replay configuration.".into())}
 if USED.load(std::sync::atomic::Ordering::Acquire){return Err("Start a fresh isolated worker before configuring scratch; earlier document or tool activity cannot be adopted.".into())}
 let startup=STARTUP.get().ok_or("Bind the exact native process startup before configuring scratch")?;
 let policy=json!({"version":1,"processBytes":"2147483648","tileBytes":"1073741824","scratchBytes":"6442450944"});
 if params["policy"]!=policy{return Err("Use the fixed experimental two-GiB process, one-GiB tile and six-GiB scratch policy.".into())}
 let directory=params["stageDirectory"].as_str().ok_or("Provide the canonical witnessed scratch namespace")?;
 #[cfg(windows)]let configured=root;
 let root=root.canonicalize().map_err(|e|e.to_string())?;
 #[cfg(windows)]let spelling=configured;
 #[cfg(not(windows))]let spelling=&root;
 let relative=Path::new(directory).strip_prefix(spelling).map_err(|_|"Keep scratch inside its original data-root capability")?;
 let parts=relative.components().map(|p|p.as_os_str().to_str()).collect::<Vec<_>>();
 if parts.len()!=2||parts[0]!=Some("source-stages"){return Err("Use the witnessed root/source-stages/UUIDv4 scratch namespace.".into())}
 let uuid=parts[1].ok_or("Use a UTF-8 scratch namespace")?;let bytes=uuid.as_bytes();
 if bytes.len()!=36||bytes[14]!=b'4'||!matches!(bytes[19],b'8'|b'9'|b'a'|b'b')||bytes.iter().enumerate().any(|(i,b)|if[8,13,18,23].contains(&i){*b!=b'-'}else{!b.is_ascii_hexdigit()||b.is_ascii_uppercase()})||spelling.join("source-stages").join(uuid).to_str()!=Some(directory){return Err("Keep the exact canonical lowercase UUIDv4 scratch spelling.".into())}
 let row=&params["file"];
 if row.as_object().is_none_or(|o|o.len()!=7||o.keys().any(|k|!["slot","name","dev","ino","mtimeNs","ctimeNs","size"].contains(&k.as_str())))||row["slot"].as_u64()!=Some(0)||row["name"]!="tiles.scratch"||row["size"].as_u64()!=Some(0){return Err("Provide one exact empty typed tiles.scratch slot witness.".into())}
 let unsigned=|key:&str|row[key].as_str().and_then(|s|s.parse::<u64>().ok()).filter(|n|row[key].as_str()==Some(n.to_string().as_str())).ok_or_else(||format!("Provide canonical decimal {key} scratch metadata"));
 let signed=|key:&str|row[key].as_str().and_then(|s|s.parse::<i128>().ok()).filter(|n|row[key].as_str()==Some(n.to_string().as_str())).ok_or_else(||format!("Provide canonical decimal {key} scratch metadata"));
 let witness=SourceStageIdentity{dev:unsigned("dev")?,ino:unsigned("ino")?,mtime_ns:signed("mtimeNs")?,ctime_ns:signed("ctimeNs")?};
 let path=Path::new(directory).join("tiles.scratch");
 engine.source_workspace().map_err(|e|e.to_string())?.configure_precreated_scratch_at_startup(path.to_str().ok_or("Use a UTF-8 scratch path")?,witness,Path::new(directory),1<<30,6<<30,startup).map_err(|e|e.to_string())?;
 photocraft_raster::memory::configure_owned_process_ceiling(2<<30);
 engine.session.start_scratch_maintenance();
 Ok(json!({"configured":true,"anonymous":true,"policy":policy}))
}
#[cfg(not(any(unix,windows)))]
pub fn configure(_engine:&mut Headless,_root:&Path,_params:&Value)->Result<Value,String>{
 Err("Use the existing worker path until this platform has qualified owned scratch handoff.".into())
}
#[cfg(all(test,unix))]
mod tests{
 use super::*;
 use std::{fs,sync::Arc,os::unix::fs::MetadataExt};
 use photocraft_automation::{AuthorizedWorkspace,SourceStageIdentity,OutputHooks,OutputStage};
 fn temp(name:&str)->std::path::PathBuf{let p=std::env::temp_dir().join(format!("canvas-owned-scratch-{name}-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&p).unwrap();p}
 fn witness(path:&Path)->SourceStageIdentity{let m=fs::metadata(path).unwrap();SourceStageIdentity{dev:m.dev(),ino:m.ino(),mtime_ns:m.mtime()as i128*1_000_000_000+m.mtime_nsec()as i128,ctime_ns:m.ctime()as i128*1_000_000_000+m.ctime_nsec()as i128}}
 #[cfg(target_os="linux")]
 #[test]fn session_owned_residency_starts_and_joins_without_applying_preferences(){
  let named=||->Vec<std::path::PathBuf>{fs::read_dir("/proc/self/task").unwrap().filter_map(|entry|entry.ok().map(|e|e.path())).filter(|p|fs::read_to_string(p.join("comm")).is_ok_and(|name|name.starts_with("pc-memory-resi"))).collect()};
  let before=named();let mut engine=Headless::new();let prefs=serde_json::to_value(engine.session.prefs()).unwrap();let session=engine.session_list();engine.session.start_scratch_maintenance();
  let mut created=Vec::new();for _ in 0..200{created=named().into_iter().filter(|p|!before.contains(p)).collect();if !created.is_empty(){break}std::thread::sleep(std::time::Duration::from_millis(2));}
  assert_eq!(created.len(),1,"Start one actual session-owned residency thread");assert_eq!(serde_json::to_value(engine.session.prefs()).unwrap(),prefs);assert_eq!(engine.session_list(),session);
  let began=std::time::Instant::now();drop(engine);assert!(began.elapsed()<std::time::Duration::from_secs(2));assert!(created.iter().all(|p|!p.exists()),"Join the exact owned residency thread before releasing the session");
 }
 #[test]fn handoff_sync_and_real_rw_close_fault_retains_owner_until_exact_recovery(){
  struct Hold;
  impl OutputHooks for Hold{
   fn stage(&self,stage:OutputStage)->std::io::Result<()>{if stage==OutputStage::SyncDirectory{Err(std::io::Error::other("synthetic directory sync denied"))}else{Ok(())}}
   fn close(&self,_file:&mut Option<fs::File>)->std::io::Result<()>{Err(std::io::Error::other("synthetic real RW close denied"))}
  }
  let root=temp("handoff");
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let stage=root.join("stage");fs::create_dir(&stage).unwrap();let path=stage.join("tiles.scratch");drop(fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap());
   let original=root.join("original.bin");fs::write(&original,b"Preserve original data").unwrap();
   let workspace=AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
   let error=workspace.configure_precreated_scratch_with_hooks(path.to_str().unwrap(),witness(&path),&stage,1,4096,&Hold).unwrap_err().to_string();
   assert!(error.contains("owned recovery failed"),"{error}");assert!(workspace.cleanup_pending());assert!(!path.exists());assert!(!photocraft_raster::spill::owned_configured());
   #[cfg(target_os="linux")]{
    let expected=format!("{} (deleted)",path.display());
    assert!(fs::read_dir("/proc/self/fd").unwrap().any(|fd|fs::read_link(fd.unwrap().path()).is_ok_and(|p|p.to_string_lossy()==expected)));
   }
   workspace.retry_owned_cleanup().unwrap();assert!(!workspace.cleanup_pending());
   #[cfg(target_os="linux")]for fd in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(p)=fs::read_link(fd.unwrap().path()){assert_ne!(p.to_string_lossy(),format!("{} (deleted)",path.display()));}}
   assert_eq!(fs::read(&original).unwrap(),b"Preserve original data");assert_eq!(fs::read_dir(&stage).unwrap().count(),0);
  }));
  fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
 #[test]fn reject_changed_session_namespace_and_slot_before_handoff(){
  let root=temp("admission");let stage=root.join("source-stages/01234567-89ab-4cde-8abc-0123456789ab");fs::create_dir_all(&stage).unwrap();let path=stage.join("tiles.scratch");drop(fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap());let observed=witness(&path);
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());
   let mut request=json!({"session":{"documents":[],"activeIdentity":null},"stageDirectory":stage,"file":{"slot":0,"name":"tiles.scratch","dev":observed.dev.to_string(),"ino":observed.ino.to_string(),"mtimeNs":observed.mtime_ns.to_string(),"ctimeNs":observed.ctime_ns.to_string(),"size":0},"policy":{"version":1,"processBytes":"2147483648","tileBytes":"1073741824","scratchBytes":"6442450944"}});
   request["file"]["ctimeNs"]=json!("0");assert!(configure(&mut engine,&root,&request).is_err());assert!(path.exists());assert_eq!(fs::metadata(&path).unwrap().len(),0);
   request["file"]["ctimeNs"]=json!(observed.ctime_ns.to_string());request["stageDirectory"]=json!(root.parent().unwrap().join("outside"));assert!(configure(&mut engine,&root,&request).is_err());assert!(path.exists());
   request["stageDirectory"]=json!(stage);engine.session.add_document(photocraft_doc::Document::new("Keep main",photocraft_doc::Size::new(7,5),photocraft_doc::ColorMode::Rgb,photocraft_doc::SampleType::U8),None);let before=engine.session.active().unwrap().doc.clone();assert!(configure(&mut engine,&root,&request).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert!(path.exists());
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
 #[test]fn sticky_failure_blocks_preview_save_and_resident_fallback(){
  let root=temp("sticky");
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let stage=root.join("stage");fs::create_dir(&stage).unwrap();let path=stage.join("tiles.scratch");drop(fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap());
   let workspace=AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
   workspace.configure_precreated_scratch(path.to_str().unwrap(),witness(&path),&stage,1,4096).unwrap();assert!(!path.exists());assert!(photocraft_raster::spill::owned_configured());
   photocraft_raster::memory::configure_owned_process_ceiling(2<<30);
   let mut first=photocraft_raster::Surface::new(photocraft_doc::PixelFormat::RGBA32F);
   first.fill_rect(photocraft_geom::Rect::new(0,0,1,1),&[1.,0.,0.,1.]);
   for _ in 0..2{photocraft_raster::spill::maintain_budget();}
   // A one-MiB zero tile needs more than one4KiB aligned LZ4 extent, forcing the exact file cap.
   assert!(photocraft_raster::spill::owned_health().is_err());
   let before=photocraft_raster::spill::stats().resident_bytes;
   let poisoned:Vec<_>=(0..64).map(|_|{let mut surface=photocraft_raster::Surface::new(photocraft_doc::PixelFormat::RGBA32F);surface.fill_rect(photocraft_geom::Rect::new(0,0,1,1),&[1.,0.,0.,1.]);surface}).collect();
   assert_eq!(photocraft_raster::spill::stats().resident_bytes,before);assert!(poisoned.iter().all(|surface|surface.scratch_health().is_err()));
   let mut engine=Headless::with_workspace(workspace);let doc=photocraft_doc::Document::new("Blocked result",photocraft_doc::Size::new(7,5),photocraft_doc::ColorMode::Rgb,photocraft_doc::SampleType::U8);engine.session.add_document(doc,None);
   assert!(crate::preview::encoded(&engine,&json!({"maxSide":16}),&mut crate::gpu::Renderer::default()).is_err());
   let output=root.join("keep.pcraft");fs::write(&output,b"Keep previous output").unwrap();assert!(engine.save(Some(0),Some(&output),None,&Default::default()).is_err());assert_eq!(fs::read(&output).unwrap(),b"Keep previous output");
   assert!(guard(&json!({"method":"canvas.render","params":{}})).is_err());assert!(guard(&json!({"method":"session.list"})).is_ok());
   let mut reply=json!({"id":7,"ok":false,"error":"original operation detail"});attach_failure(&json!({"id":7,"method":"canvas.render","params":{}}),&mut reply);assert_eq!(reply["error"]["code"],"CANVAS_OWNED_SCRATCH_FAILED");assert!(reply["error"]["message"].as_str().unwrap().contains("original operation detail"));

   photocraft_raster::spill::set_budget(usize::MAX);photocraft_raster::spill::set_size_cap(None);assert!(photocraft_raster::spill::owned_health().is_err());
   drop(poisoned);drop(first);
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
}
#[cfg(all(test,unix))]
mod roundtrip_tests{
 use std::{fs,os::unix::fs::{MetadataExt,symlink}};
 #[test]fn actual_owned_spill_crc_roundtrip_uses_the_fd_after_namespace_replacement(){
  let root=std::env::temp_dir().join(format!("canvas-owned-spill-roundtrip-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));let inside=root.join("inside");let outside=root.join("outside");fs::create_dir_all(&inside).unwrap();fs::create_dir(&outside).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let stage=inside.join("stage");fs::create_dir(&stage).unwrap();let path=stage.join("tiles.scratch");drop(fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap());let m=fs::metadata(&path).unwrap();
   let witness=photocraft_automation::SourceStageIdentity{dev:m.dev(),ino:m.ino(),mtime_ns:m.mtime()as i128*1_000_000_000+m.mtime_nsec()as i128,ctime_ns:m.ctime()as i128*1_000_000_000+m.ctime_nsec()as i128};
   let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(&inside),Some(&inside)).unwrap();
   workspace.configure_precreated_scratch(path.to_str().unwrap(),witness,&stage,64<<10,8<<20).unwrap();photocraft_raster::memory::configure_owned_process_ceiling(2<<30);
   let moved=inside.join("original-stage");fs::rename(&stage,&moved).unwrap();symlink(&outside,&stage).unwrap();
   let mut surface=photocraft_raster::Surface::new(photocraft_doc::PixelFormat::RGBA32F);
   let expected=[1.5,-0.25,0.125,0.37];let rect=photocraft_geom::Rect::new(0,0,512,512);
   surface.fill_rect(rect,&expected);for _ in 0..3{photocraft_raster::spill::maintain_budget();}
   assert!(photocraft_raster::spill::stats().written_bytes>0);let pixels=surface.read_region(rect);for pixel in pixels.chunks_exact(4){assert_eq!(pixel,&expected);}
   assert!(photocraft_raster::spill::stats().reloads>0);surface.scratch_health().unwrap();photocraft_raster::spill::owned_health().unwrap();
   assert_eq!(fs::read_dir(&outside).unwrap().count(),0);assert_eq!(fs::read_dir(&moved).unwrap().count(),0);
   // Neither legacy configure nor later budget setters may replace or enlarge the owner.
   assert!(photocraft_raster::spill::configure(Some(&outside),usize::MAX).is_err());
   photocraft_raster::spill::set_budget(usize::MAX);photocraft_raster::spill::set_size_cap(None);
   assert!(photocraft_raster::spill::stats().budget_bytes<=64<<10);assert_eq!(photocraft_raster::spill::stats().size_cap_bytes,Some(8<<20));
   drop(surface);assert_eq!(photocraft_raster::spill::stats().scratch_bytes,0);
   fs::remove_file(&stage).unwrap();
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
}

#[cfg(all(test,windows))]
mod windows_roundtrip_tests{
 use std::fs;
 #[test]fn windows_owned_scratch_roundtrip_never_reopens_replaced_namespace(){
  if std::env::var_os("CANVAS_WINDOWS_SPILL_CHILD").is_none(){
   let status=std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact","owned_scratch::windows_roundtrip_tests::windows_owned_scratch_roundtrip_never_reopens_replaced_namespace","--nocapture","--test-threads=1"]).env("CANVAS_WINDOWS_SPILL_CHILD","1").status().unwrap();
   assert!(status.success());return
  }
  let root=std::env::temp_dir().join(format!("canvas-win-spill-{}",std::process::id()));fs::create_dir(&root).unwrap();let stage=root.join("stage");fs::create_dir(&stage).unwrap();let path=stage.join("tiles.scratch");fs::write(&path,[]).unwrap();
  let file=fs::File::open(&path).unwrap();let stat=photocraft_raster::owned_windows::stat(&file).unwrap();drop(file);
  let expected=photocraft_automation::SourceStageIdentity{dev:stat.dev,ino:stat.ino,mtime_ns:stat.mtime_ns,ctime_ns:stat.ctime_ns};
  let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
  workspace.configure_precreated_scratch(path.to_str().unwrap(),expected,&stage,64<<10,8<<20).unwrap();assert!(!path.exists());
  let original=root.join("original-stage");fs::rename(&stage,&original).unwrap();fs::create_dir(&stage).unwrap();fs::write(stage.join("tiles.scratch"),b"foreign source is untouched").unwrap();
  let mut surface=photocraft_raster::Surface::new(photocraft_doc::PixelFormat::RGBA32F);let rect=photocraft_geom::Rect::new(0,0,512,512);let expected=[1.5,-0.25,0.125,0.37];surface.fill_rect(rect,&expected);
  for _ in 0..3{photocraft_raster::spill::maintain_budget();}
  assert!(photocraft_raster::spill::stats().written_bytes>0);
  for pixel in surface.read_region(rect).chunks_exact(4){assert_eq!(pixel,&expected);}
  assert!(photocraft_raster::spill::stats().reloads>0);surface.scratch_health().unwrap();photocraft_raster::spill::owned_health().unwrap();
  assert_eq!(fs::read(stage.join("tiles.scratch")).unwrap(),b"foreign source is untouched");assert_eq!(fs::read_dir(&original).unwrap().count(),0);
  assert!(photocraft_raster::spill::configure(Some(&stage),usize::MAX).is_err());photocraft_raster::spill::set_budget(usize::MAX);photocraft_raster::spill::set_size_cap(None);
  assert!(photocraft_raster::spill::stats().budget_bytes<=64<<10);assert_eq!(photocraft_raster::spill::stats().size_cap_bytes,Some(8<<20));
  drop(surface);assert_eq!(photocraft_raster::spill::stats().scratch_bytes,0);drop(workspace);fs::remove_dir_all(&root).unwrap();
 }
}


pub fn sync_stage(engine:&mut Headless,root:&Path,p:&Value)->Result<Value,String>{
    #[cfg(windows)]{
        if p.as_object().is_none_or(|o|o.len()!=2||o.keys().any(|k|!["stageDirectory","bindings"].contains(&k.as_str()))){return Err("Sync only the complete three original source-stage directory witnesses.".into())}
        let directory=p["stageDirectory"].as_str().ok_or("Keep the original owned stage directory spelling")?;
        let relative=Path::new(directory).strip_prefix(root).map_err(|_|"Keep stage syncing inside the original data-root capability")?;
        let parts=relative.components().map(|p|p.as_os_str().to_str()).collect::<Vec<_>>();
        if parts.len()!=2||parts[0]!=Some("source-stages"){return Err("Sync only the exact root/source-stages/UUID namespace.".into())}
        let uuid=parts[1].ok_or("Keep an exact stage UUID")?;let bytes=uuid.as_bytes();
        if bytes.len()!=36||bytes[14]!=b'4'||!matches!(bytes[19],b'8'|b'9'|b'a'|b'b')||bytes.iter().enumerate().any(|(i,b)|if[8,13,18,23].contains(&i){*b!=b'-'}else{!b.is_ascii_hexdigit()||b.is_ascii_uppercase()})||root.join("source-stages").join(uuid).to_str()!=Some(directory){return Err("Keep the exact lowercase UUIDv4 stage spelling before sync.".into())}
        let rows=p["bindings"].as_array().filter(|r|r.len()==3).ok_or("Keep all three exact directory witnesses")?;
        let paths=[root.to_path_buf(),root.join("source-stages"),Path::new(directory).to_path_buf()];let mut identities=[(0,0);3];
        for ((row,path),identity) in rows.iter().zip(paths).zip(identities.iter_mut()){
            if row.as_object().is_none_or(|o|o.len()!=3)||row["path"].as_str()!=path.to_str(){return Err("Preserve the three exact witnessed stage directory paths.".into())}
            let parse=|name:&str|row[name].as_str().and_then(|s|s.parse::<u64>().ok()).filter(|n|row[name].as_str()==Some(n.to_string().as_str())).ok_or("Keep canonical decimal directory identities");
            *identity=(parse("dev")?,parse("ino")?);
        }
        engine.source_workspace().map_err(|e|e.to_string())?.sync_source_stage_directories(directory,identities).map_err(|e|e.to_string())?;
        Ok(json!({"synced":true,"directories":3}))
    }
    #[cfg(not(windows))]{let _=(engine,root,p);Err("Use the existing held FileHandle directory flush on this platform.".into())}
}
