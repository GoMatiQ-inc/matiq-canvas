use std::sync::Arc;
use photocraft_doc::Document;
#[cfg(test)]
mod tests {
 use super::*;
 use photocraft_doc::{ColorMode,SampleType,Size,Layer,LayerContent};
 use photocraft_geom::Rect;
 fn document(depth:SampleType)->Document{
  let mut doc=Document::new("Generated immutable source",Size::new(64,48),ColorMode::Rgb,depth);
  doc.icc_profile=Some(photocraft_cms::Builtin::DisplayP3.profile().to_bytes());
  doc.metadata.exif=Some(Arc::new(vec![3,1,4,1,5]));
  let mut layer=Layer::raster("Source pixels",doc.pixel_format());
  layer.surface_mut().unwrap().fill_rect(Rect::new(-3,-2,59,43),&[1.4,-0.15,0.37,0.43]);
  doc.layers.push(layer);doc
 }
 // Trusted native Session component oracles; no product filesystem gate is changed.
 fn native_generated(depth:SampleType)->(photocraft_engine::Session,u64){
  let mut engine=photocraft_engine::Session::new();engine.add_document(document(depth),None);
  let id=engine.execute("layer.smartObjects.convertToSmartObject",serde_json::json!({})).unwrap()["layer"].as_u64().unwrap();(engine,id)
 }
 #[test]fn actual_generated_smart_filter_matches_old_encoded_source_and_portable_bytes(){
  for depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
   let(mut generated,id)=native_generated(depth);
   let mut old=(*generated.active().unwrap().doc).clone();
   let LayerContent::Smart(smart)=&mut old.layers[0].content else{panic!("Keep the converted native Smart layer")};
   let photocraft_doc::SmartSource::Generated{file_name,source}=&smart.source else{panic!("Use actual private generated-source producer")};
   let source_snapshot=source.shared_document().clone();let source_token=source.runtime_id();
   let bytes=photocraft_engine::smart_cmds::encode_source(source.document()).unwrap();
   smart.source=photocraft_doc::SmartSource::Embedded{file_name:file_name.clone(),bytes:Arc::new(bytes)};smart.cache=None;
   assert!(photocraft_engine::smart_cmds::refresh(&mut old,photocraft_doc::LayerId(id)).unwrap());
   let mut legacy=photocraft_engine::Session::new();legacy.add_document(old,None);
   for engine in [&mut generated,&mut legacy]{engine.execute("filter.blur.gaussianBlur",serde_json::json!({"layer":id,"radius":1.7})).unwrap();}
   let current=&generated.active().unwrap().doc;let control=&legacy.active().unwrap().doc;let rect=current.bounds();
   assert_eq!(photocraft_compose::render(current,rect).px,photocraft_compose::render(control,rect).px);
   let LayerContent::Smart(smart)=&current.layers[0].content else{panic!()};
   let photocraft_doc::SmartSource::Generated{source,..}=&smart.source else{panic!()};
   assert_eq!(source.runtime_id(),source_token);assert_eq!(*source.shared_document(),source_snapshot);
   let actual=photocraft_format::save_to_bytes(current,&Default::default()).unwrap();
   let expected=photocraft_format::save_to_bytes(control,&Default::default()).unwrap();
   assert_eq!(actual,expected,"Preserve exact existing embedded-source format bytes");
   let reopened=photocraft_format::load_from_bytes(&actual).unwrap();
   assert_eq!(photocraft_compose::render(&reopened,rect).px,photocraft_compose::render(control,rect).px);
  }
 }

 #[cfg(unix)]
 #[test]fn generated_source_sealed_descriptor_stream_matches_exact_legacy_portable_and_releases_fd(){
  use std::{fs,io::{Cursor,Write},collections::HashMap};
  for depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
   let(engine,_)=native_generated(depth);let doc=engine.active().unwrap().doc.clone();
   let LayerContent::Smart(smart)=&doc.layers[0].content else{panic!()};
   let photocraft_doc::SmartSource::Generated{source,..}=&smart.source else{panic!()};
   let bytes=photocraft_engine::smart_cmds::encode_source(source.document()).unwrap();
   let root=std::env::temp_dir().join(format!("canvas-generated-seal-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
   fs::create_dir(&root).unwrap();let stage=root.join("owned-source");
   let outcome=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
    let mut out=fs::OpenOptions::new().write(true).create_new(true).open(&stage).unwrap();
    out.write_all(&bytes).unwrap();out.sync_all().unwrap();drop(out);
    let file=fs::File::open(&stage).unwrap();fs::remove_file(&stage).unwrap();
    let blob=Arc::new(photocraft_engine::source_blob::OwnedBlob::from_owned_sealed_file(file).unwrap());
    let weak=Arc::downgrade(&blob);let sealed=Arc::new(photocraft_format::sealed_source::SealedSource::new(blob.clone()).unwrap());drop(blob);
    let expected=photocraft_format::save_to_bytes(&doc,&Default::default()).unwrap();
    let mut writer=photocraft_format::PcraftWriter::new();
    writer.set_generated_sources(HashMap::from([(source.runtime_id(),sealed)]));
    assert!(writer.save_zip(&doc,&Default::default()).unwrap_err().to_string().contains("seekable"));
    let mut output=Cursor::new(Vec::new());
    writer.save_zip_stream(&doc,&Default::default(),&mut output).unwrap();
    let actual=output.into_inner();assert_eq!(actual,expected);
    let reopened=photocraft_format::load_from_bytes(&actual).unwrap();
    assert_eq!(photocraft_compose::render(&reopened,doc.bounds()).px,photocraft_compose::render(&doc,doc.bounds()).px);
    drop(writer);assert!(weak.upgrade().is_none(),"The writer must not leak sealed source descriptors");
    assert_eq!(fs::read_dir(&root).unwrap().count(),0);
   }));
   fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=outcome{std::panic::resume_unwind(error)}
  }
 }

 #[cfg(unix)]
 #[test]fn capability_source_seal_is_new_bounded_readonly_anonymous_and_recoverable(){
  use std::{fs,io::{Read,Write},os::unix::fs::MetadataExt};
  use photocraft_automation::{AuthorizedWorkspace,OutputHooks,OutputStage};
  struct Fault(OutputStage);
  impl OutputHooks for Fault{fn stage(&self,stage:OutputStage)->std::io::Result<()>{if stage==self.0{Err(std::io::Error::other("Controlled source-stage ownership failure"))}else{Ok(())}}}
  let root=std::env::temp_dir().join(format!("canvas-capability-seal-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir(&root).unwrap();fs::create_dir(root.join("stage")).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let workspace=AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
   let mut file=workspace.seal_source_stream("stage/source.pcraft",10,&mut|out|out.write_all(b"exact")).unwrap();
   assert_eq!(file.metadata().unwrap().nlink(),0);assert!(!root.join("stage/source.pcraft").exists());
   assert!(file.write_all(b"denied").is_err());let mut bytes=Vec::new();file.read_to_end(&mut bytes).unwrap();assert_eq!(bytes,b"exact");drop(file);
   fs::write(root.join("stage/foreign.pcraft"),b"foreign").unwrap();
   let mut called=false;assert!(workspace.seal_source_stream("stage/foreign.pcraft",10,&mut|_|{called=true;Ok(())}).is_err());assert!(!called);assert_eq!(fs::read(root.join("stage/foreign.pcraft")).unwrap(),b"foreign");
   assert!(workspace.seal_source_stream("../outside.pcraft",10,&mut|_|panic!("Never invoke denied path")).is_err());
   std::os::unix::fs::symlink(root.join("stage"),root.join("alias")).unwrap();
   assert!(workspace.seal_source_stream("alias/denied.pcraft",10,&mut|_|panic!("Never adopt a symlink stage")).is_err());assert!(!root.join("stage/denied.pcraft").exists());
   assert!(workspace.seal_source_stream("stage/oversized.pcraft",10,&mut|out|out.write_all(b"elevenbytes")).is_err());
   assert!(!root.join("stage/oversized.pcraft").exists());assert!(!workspace.cleanup_pending());
   struct KeepOpen;
   impl OutputHooks for KeepOpen{
    fn close(&self,file:&mut Option<std::fs::File>)->std::io::Result<()>{assert!(file.is_some());Err(std::io::Error::other("Controlled source writer remains open"))}
   }
   assert!(workspace.seal_source_stream_with("stage/held.pcraft",10,&mut|out|out.write_all(b"exact"),&KeepOpen).is_err());
   assert!(workspace.cleanup_pending());assert_eq!(fs::metadata(root.join("stage/held.pcraft")).unwrap().len(),5);
   let count_held=||fs::read_dir("/proc/self/fd").unwrap().filter_map(|e|fs::read_link(e.ok()?.path()).ok()).filter(|p|p==&root.join("stage/held.pcraft")).count();
   assert_eq!(count_held(),1,"Keep the real unclosed writer FD while recovery is pending");
   workspace.retry_owned_cleanup().unwrap();assert_eq!(count_held(),0);assert!(!root.join("stage/held.pcraft").exists());assert!(!workspace.cleanup_pending());
   for stage in [OutputStage::SyncFile,OutputStage::Remove,OutputStage::SyncDirectory]{
    let failure=workspace.seal_source_stream_with("stage/fault.pcraft",10,&mut|out|out.write_all(b"exact"),&Fault(stage)).unwrap_err();
    assert!(failure.to_string().contains("Controlled"));
    if stage!=OutputStage::SyncFile{assert!(workspace.cleanup_pending());}
    workspace.retry_owned_cleanup().unwrap();assert!(!workspace.cleanup_pending());assert!(!root.join("stage/fault.pcraft").exists());
   }
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
 #[cfg(unix)]
 #[test]fn source_descriptor_slots_are_reserved_before_open_and_released_only_by_last_arc(){
  use photocraft_engine::source_blob::{reserve_source_slots,OwnedBlob};
  use std::{fs,io::Write};
  let mut slots=reserve_source_slots(64).unwrap();assert!(reserve_source_slots(1).is_err());
  let root=std::env::temp_dir().join(format!("canvas-source-slot-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();let path=root.join("owned");
  let mut writer=fs::OpenOptions::new().create_new(true).write(true).open(&path).unwrap();writer.write_all(b"source").unwrap();writer.sync_all().unwrap();drop(writer);
  let file=fs::File::open(&path).unwrap();fs::remove_file(&path).unwrap();
  let owner=Arc::new(OwnedBlob::from_owned_sealed_file_with_slot(file,slots.pop().unwrap()).unwrap());let copy=owner.clone();
  drop(owner);assert!(reserve_source_slots(1).is_err());drop(copy);let one=reserve_source_slots(1).unwrap();assert!(reserve_source_slots(1).is_err());
  drop(one);drop(slots);let all=reserve_source_slots(64).unwrap();drop(all);fs::remove_dir(&root).unwrap();assert!(!root.exists());
 }

 #[cfg(unix)]
 #[test]fn nested_generated_sources_seal_before_outer_writer_with_exact_portable_bytes_and_no_named_files(){
  use std::{fs,io::Cursor};
  let(engine,_)=native_generated(SampleType::F32);let mut doc=(*engine.active().unwrap().doc).clone();
  let outer=photocraft_engine::smart_cmds::layers_to_smart(&doc,"Outer",doc.layers.clone()).unwrap();doc.layers=vec![outer];
  let expected=photocraft_format::save_to_bytes(&doc,&Default::default()).unwrap();
  let root=std::env::temp_dir().join(format!("canvas-nested-seal-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();fs::create_dir(root.join("stage")).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
   let sources=crate::generated_sources::seal(&workspace,&doc,&root.join("stage")).unwrap();assert_eq!(sources.len(),2);
   assert_eq!(fs::read_dir(root.join("stage")).unwrap().count(),0);assert!(!workspace.cleanup_pending());
   let mut writer=photocraft_format::PcraftWriter::new();writer.set_generated_sources(sources.clone());
   let mut output=Cursor::new(Vec::new());writer.save_zip_stream(&doc,&Default::default(),&mut output).unwrap();
   assert_eq!(output.into_inner(),expected,"Nested staged source encoding preserves exact original PCraft bytes");
   drop(writer);drop(sources);
   let slots=photocraft_engine::source_blob::reserve_source_slots(64).unwrap();
   assert!(crate::generated_sources::seal(&workspace,&doc,&root.join("stage")).err().expect("Refuse exhausted descriptors").contains("64"));
   assert_eq!(fs::read_dir(root.join("stage")).unwrap().count(),0,"Refuse descriptor pressure before any creating callback");
   drop(slots);
   let residual:Vec<_>=fs::read_dir("/proc/self/fd").unwrap().filter_map(|entry|fs::read_link(entry.ok()?.path()).ok()).filter(|path|path.to_string_lossy().contains(root.to_str().unwrap())&&path.to_string_lossy().contains("source-")).collect();
   assert!(residual.is_empty(),"Release actual source FDs after last writer/Arc: {residual:?}");
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }

 #[cfg(unix)]
 #[test]fn actual_headless_workspace_save_uses_seals_without_changing_bytes_main_or_session_ownership(){
  use std::{fs,collections::HashMap};
  let(native,_)=native_generated(SampleType::F32);let doc=native.active().unwrap().doc.clone();
  let legacy=photocraft_format::load_from_bytes(&photocraft_format::save_to_bytes(&doc,&Default::default()).unwrap()).unwrap();
  let root=std::env::temp_dir().join(format!("canvas-headless-seal-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();fs::create_dir(root.join("stage")).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();let mut engine=photocraft_automation::Headless::with_workspace(workspace);
   engine.session.add_document(Document::new("Main",Size::new(7,5),ColorMode::Rgb,SampleType::U8),None);let main=engine.session.active().unwrap().doc.clone();
   engine.session.add_document(legacy,None);let target=root.join("output.pcraft");
   engine.save(Some(1),Some(&target),None,&Default::default()).unwrap();let expected=fs::read(&target).unwrap();engine.close(Some(1)).unwrap();
   engine.session.add_document((*doc).clone(),None);let identity=engine.session.active().unwrap().instance_id;
   assert!(engine.set_sealed_generated_sources(1,identity+1,HashMap::new()).is_err());assert!(Arc::ptr_eq(&doc,&native.active().unwrap().doc));
   assert_eq!(crate::generated_sources::prepare(&mut engine,&root.join("stage")).unwrap(),1);
   assert_eq!(fs::read_dir(root.join("stage")).unwrap().count(),0);
   let same_id=(*engine.session.documents()[1].doc).clone();engine.session.add_document(same_id,None);
   engine.close(Some(2)).unwrap();
   assert!(photocraft_engine::source_blob::reserve_source_slots(64).is_err(),"Closing a different session instance with the same portable DocId must not release the original source owner");
   engine.save(Some(1),Some(&target),None,&Default::default()).unwrap();assert_eq!(fs::read(&target).unwrap(),expected);
   engine.close(Some(1)).unwrap();assert!(Arc::ptr_eq(&main,&engine.session.active().unwrap().doc));assert_eq!(engine.session.documents().len(),1);
   let slots=photocraft_engine::source_blob::reserve_source_slots(64).unwrap();drop(slots);
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }

 #[cfg(unix)]
 #[test]fn planned_precreated_source_handoff_refuses_changed_focus_instance_and_metadata_before_write(){
  use std::{fs,os::unix::fs::MetadataExt};
  use serde_json::json;
  let(native,_)=native_generated(SampleType::F32);let source=native.active().unwrap().doc.clone();
  let root=std::env::temp_dir().join(format!("canvas-planned-seal-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();
  let stage=root.join("source-stages/01234567-89ab-4cde-8abc-0123456789ab");fs::create_dir_all(&stage).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();let mut engine=photocraft_automation::Headless::with_workspace(workspace);
   engine.session.add_document(Document::new("Main",Size::new(7,5),ColorMode::Rgb,SampleType::U8),None);let main=engine.session.active().unwrap().doc.clone();
   engine.session.add_document((*source).clone(),None);let identity=engine.session.active().unwrap().instance_id.to_string();
   let target=json!({"index":1,"identity":identity});let plan=crate::generated_sources::plan_request(&engine,&target).unwrap();assert_eq!(plan["count"],1);
   let mut rows=Vec::new();
   for row in plan["sources"].as_array().unwrap(){
    let path=stage.join(row["name"].as_str().unwrap());let file=fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap();drop(file);
    let m=fs::symlink_metadata(&path).unwrap();
    rows.push(json!({"token":row["token"],"name":row["name"],"dev":m.dev().to_string(),"ino":m.ino().to_string(),"mtimeNs":(m.mtime()as i128*1_000_000_000+m.mtime_nsec()as i128).to_string(),"ctimeNs":(m.ctime()as i128*1_000_000_000+m.ctime_nsec()as i128).to_string(),"size":0}));
   }
   let request=json!({"index":1,"identity":identity,"stageDirectory":stage.to_str().unwrap(),"files":rows});
   let mut changed=request.clone();changed["identity"]=json!((identity.parse::<u64>().unwrap()+1).to_string());
   assert!(crate::generated_sources::request(&mut engine,&root,&changed).is_err());
   engine.session.set_active(0);assert!(crate::generated_sources::request(&mut engine,&root,&request).is_err());engine.session.set_active(1);
   changed=request.clone();changed["files"][0]["ctimeNs"]=json!("0");assert!(crate::generated_sources::request(&mut engine,&root,&changed).is_err());
   assert_eq!(fs::read_dir(&stage).unwrap().count(),1);assert_eq!(fs::metadata(stage.join(plan["sources"][0]["name"].as_str().unwrap())).unwrap().len(),0);
   let reply=crate::generated_sources::request(&mut engine,&root,&request).unwrap();assert_eq!(reply,json!({"prepared":true,"index":1,"identity":identity,"count":1}));
   assert_eq!(fs::read_dir(&stage).unwrap().count(),0);assert!(Arc::ptr_eq(&main,&engine.session.documents()[0].doc));
   let repeat=crate::generated_sources::plan_request(&engine,&target).unwrap();assert_eq!(repeat["count"],0);
   let free=photocraft_engine::source_blob::remaining_source_bytes();
   let all_bytes=photocraft_engine::source_blob::reserve_source_bytes(free).unwrap();
   let all_slots=photocraft_engine::source_blob::reserve_source_slots(63).unwrap();
   let repeated=json!({"index":1,"identity":identity,"stageDirectory":stage.to_str().unwrap(),"files":[]});
   assert_eq!(crate::generated_sources::request(&mut engine,&root,&repeated).unwrap()["count"],0,"Reuse the exact existing seal even when no new byte/FD leases are available");
   drop(all_slots);drop(all_bytes);assert_eq!(photocraft_engine::source_blob::remaining_source_bytes(),free);
   let output=root.join("repeat.pcraft");engine.save(Some(1),Some(&output),None,&Default::default()).unwrap();let bytes=fs::read(&output).unwrap();
   assert_eq!(crate::generated_sources::plan_request(&engine,&target).unwrap()["count"],0);
   crate::generated_sources::request(&mut engine,&root,&repeated).unwrap();engine.save(Some(1),Some(&output),None,&Default::default()).unwrap();assert_eq!(fs::read(&output).unwrap(),bytes);
   assert_eq!(photocraft_engine::source_blob::remaining_source_bytes(),free);
   engine.close(Some(1)).unwrap();let slots=photocraft_engine::source_blob::reserve_source_slots(64).unwrap();drop(slots);
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }

 #[cfg(unix)]
 #[test]fn pinned_zip_zstd_source_stream_into_capability_slot_is_exact_and_damaged_inputs_never_publish(){
  use std::{fs,os::unix::fs::MetadataExt};
  use photocraft_automation::{AuthorizedWorkspace,SourceStageIdentity};
  let(native,_)=native_generated(SampleType::F32);let doc=native.active().unwrap().doc.clone();
  let LayerContent::Smart(smart)=&doc.layers[0].content else{panic!()};let photocraft_doc::SmartSource::Generated{source,..}=&smart.source else{panic!()};
  let raw=photocraft_engine::smart_cmds::encode_source(source.document()).unwrap();
  let outer=photocraft_format::save_to_bytes(&doc,&Default::default()).unwrap();
  let index=photocraft_format::zip::ZipReader::new(&outer).unwrap();
  let manifest=photocraft_format::read_manifest(&outer).unwrap();
  let photocraft_format::manifest::ContentM::Smart{source:photocraft_format::manifest::SmartSourceM::Embedded{blob,..},..}=&manifest.document.layers[0].content else{panic!("Retain the actual generated source blob reference")};
  let member=format!("blobs/{blob}.zst");
  let encoded=index.read_by_name(&member,raw.len()+4096).unwrap();
  let root=std::env::temp_dir().join(format!("canvas-blob-stream-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();fs::create_dir(root.join("stage")).unwrap();
  let outcome=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let workspace=AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
   for kind in ["valid","crc","truncated","limit","hash"]{
    let mut payload=encoded.clone();if kind=="truncated"{payload.truncate(payload.len()-3)}
    let mut zip=photocraft_format::zip::ZipWriter::new();zip.add(&member,&payload).unwrap();let mut input=zip.finish().unwrap();
    if kind=="crc"{input[14]^=1;input[30+member.len()+payload.len()+16]^=1;}
    let source_path=root.join(format!("{kind}-original.pcraft"));fs::write(&source_path,&input).unwrap();let original=fs::metadata(&source_path).unwrap();
    let file=fs::File::open(&source_path).unwrap();let checked=photocraft_format::zip::FileReadAt::new(&file).unwrap();let zip=photocraft_format::zip::ZipReader::from_read_at(&checked).unwrap();
    let path=root.join("stage/slot-000.pcraft");drop(fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap());let m=fs::metadata(&path).unwrap();
    let identity=SourceStageIdentity{dev:m.dev(),ino:m.ino(),mtime_ns:m.mtime()as i128*1_000_000_000+m.mtime_nsec()as i128,ctime_ns:m.ctime()as i128*1_000_000_000+m.ctime_nsec()as i128};
    let slot=photocraft_engine::source_blob::reserve_source_slots(1).unwrap().pop().unwrap();let limit=raw.len()-usize::from(kind=="limit");
    let result=workspace.seal_precreated_source_stream(path.to_str().unwrap(),limit as u64,identity,&mut|output|{
     zip.visit_by_name(&member,raw.len()+raw.len()/8+4096,&mut|reader|{
      photocraft_format::decode_blob_stream(reader,limit,"immutable Smart source",output).map_err(std::io::Error::other)?;Ok(())
     }).map_err(std::io::Error::other)
    });
    if kind=="valid"||kind=="hash"{
     let owned=Arc::new(photocraft_engine::source_blob::OwnedBlob::from_owned_sealed_file_with_slot(result.unwrap(),slot).unwrap());
     let expected=if kind=="hash"{"0".repeat(64)}else{blob.clone()};
     let sealed=photocraft_format::sealed_source::SealedSource::new_checked(owned.clone(),&expected);
     if kind=="hash"{assert!(sealed.is_err());drop(sealed);drop(owned);}
     else{
      let sealed=sealed.unwrap();let mut actual=Vec::new();owned.copy_to(&mut actual).unwrap();assert_eq!(actual,raw);
      let manifest=photocraft_format::zip::ZipReader::from_read_at(owned.as_ref()).unwrap().read_by_name("manifest.json",1<<20).unwrap();assert!(!manifest.is_empty());drop(sealed);drop(owned);
     }
    }else{assert!(result.is_err(),"Refuse {kind} before adopting a deferred source");drop(result);drop(slot);}
    assert!(!path.exists());assert!(!workspace.cleanup_pending());
    let after=fs::metadata(&source_path).unwrap();assert_eq!((after.dev(),after.ino(),after.len(),after.ctime(),after.ctime_nsec()),(original.dev(),original.ino(),original.len(),original.ctime(),original.ctime_nsec()));assert_eq!(fs::read(&source_path).unwrap(),input);
   }
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=outcome{std::panic::resume_unwind(error)}
 }

 #[cfg(unix)]
 #[test]fn retained_document_source_keeps_original_bytes_in_small_byte_and_stream_routes(){
  use std::{fs,io::{Cursor,Write}};
  let(native,_)=native_generated(SampleType::F32);let original=native.active().unwrap().doc.clone();
  let expected=photocraft_format::save_to_bytes(&original,&Default::default()).unwrap();
  let manifest=photocraft_format::read_manifest(&expected).unwrap();let photocraft_format::manifest::ContentM::Smart{source:photocraft_format::manifest::SmartSourceM::Embedded{blob,..},..}=&manifest.document.layers[0].content else{panic!()};
  let mut doc=(*original).clone();let LayerContent::Smart(smart)=&mut doc.layers[0].content else{panic!()};
  let photocraft_doc::SmartSource::Generated{file_name,source}=&smart.source else{panic!()};let name=file_name.clone();let raw=photocraft_engine::smart_cmds::encode_source(source.document()).unwrap();
  let root=std::env::temp_dir().join(format!("canvas-retained-body-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();let path=root.join("owned.pcraft");
  let outcome=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let mut writer=fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap();writer.write_all(&raw).unwrap();writer.sync_all().unwrap();drop(writer);
   let file=fs::File::open(&path).unwrap();fs::remove_file(&path).unwrap();let bytes=Arc::new(photocraft_engine::source_blob::OwnedBlob::from_owned_sealed_file(file).unwrap());
   let sealed=Arc::new(photocraft_format::sealed_source::SealedSource::new_checked(bytes,blob).unwrap());
   let body=photocraft_format::load_from_bytes(&raw).unwrap();
   let LayerContent::Smart(smart)=&mut doc.layers[0].content else{panic!()};smart.source=photocraft_doc::SmartSource::Generated{file_name:name,source:Arc::new(photocraft_doc::GeneratedSmartSource::from_retained(body,sealed))};
   assert_eq!(photocraft_compose::render(&doc,doc.bounds()).px,photocraft_compose::render(&original,original.bounds()).px);
   let actual=photocraft_format::save_to_bytes(&doc,&Default::default()).unwrap();assert!(actual==expected,"Do not omit retained source bytes from the legacy byte API");
   let mut output=Cursor::new(Vec::new());photocraft_format::PcraftWriter::new().save_zip_stream(&doc,&Default::default(),&mut output).unwrap();assert!(output.into_inner()==expected,"Preserve original raw source bytes in the streamed route");
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=outcome{std::panic::resume_unwind(error)}
 }
 #[test]fn actual_independent_generated_contents_edit_uses_new_cow_body_and_preserves_original(){
  let(mut engine,original)=native_generated(SampleType::F32);
  let original_doc=engine.active().unwrap().doc.clone();
  let copy=engine.execute("layer.smartObjects.newSmartObjectViaCopy",serde_json::json!({"layer":original})).unwrap()["layer"].as_u64().unwrap();
  let child=engine.execute("layer.smartObjects.editContents",serde_json::json!({"layer":copy})).unwrap()["document"].as_u64().unwrap()as usize;
  let child_identity=engine.active().unwrap().instance_id;
  Arc::make_mut(&mut engine.active_mut().unwrap().doc).layers[0].opacity=0.2;
  assert!(photocraft_engine::smart_cmds::commit_child(&mut engine,child).unwrap());
  engine.set_active(0);
  let doc=&engine.active().unwrap().doc;
  let LayerContent::Smart(original_source)=&doc.layer(photocraft_doc::LayerId(original)).unwrap().content else{panic!()};
  let LayerContent::Smart(copy_source)=&doc.layer(photocraft_doc::LayerId(copy)).unwrap().content else{panic!()};
  let LayerContent::Smart(expected_original)=&original_doc.layers[0].content else{panic!()};
  assert_eq!(original_source,expected_original);assert_ne!(original_source.contents_id,copy_source.contents_id);
  let photocraft_doc::SmartSource::Generated{source:a,..}=&original_source.source else{panic!()};
  let photocraft_doc::SmartSource::Generated{source:b,..}=&copy_source.source else{panic!()};
  assert_ne!(a.runtime_id(),b.runtime_id());assert_eq!(b.document().layers[0].opacity,0.2);assert_ne!(a.document().layers[0].opacity,0.2);
  assert_eq!(engine.documents()[child].instance_id,child_identity);
  let size=photocraft_format::retained_footprint(doc,16<<20).unwrap();assert!(size.shared_bytes>0);
 }

 #[cfg(unix)]
 #[test]fn pinned_filereadat_anonymous_blob_decodes_and_streams_exactly_without_reopening_source_paths(){
  use std::{fs,io::Write,panic::{catch_unwind,AssertUnwindSafe}};
  use photocraft_engine::source_blob::OwnedBlob;
  let root=std::env::temp_dir().join(format!("canvas-smart-blob-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir(&root).unwrap();let stage=root.join("owned-source.pcraft");
  let result=catch_unwind(AssertUnwindSafe(||{
   let original=document(SampleType::F32);let bytes=photocraft_format::save_to_bytes(&original,&Default::default()).unwrap();
   let mut writer=fs::OpenOptions::new().write(true).create_new(true).open(&stage).unwrap();writer.write_all(&bytes).unwrap();writer.sync_all().unwrap();drop(writer);
   let reader=fs::File::open(&stage).unwrap();fs::remove_file(&stage).unwrap();
   let source=Arc::new(OwnedBlob::from_owned_sealed_file(reader).unwrap());let weak=Arc::downgrade(&source);let clone=source.clone();drop(source);
   struct Zip<'a>(photocraft_format::zip::ZipReader<'a>);
   impl photocraft_format::ByteSource for Zip<'_>{
    fn get(&self,path:&str,max:usize)->photocraft_format::Result<Vec<u8>>{self.0.read_by_name(path,max)}
   }
   let zip=Zip(photocraft_format::zip::ZipReader::from_read_at(clone.as_ref()).unwrap());
   let decoded=photocraft_format::load_bytes_source(&zip,&Default::default()).unwrap();assert_eq!(decoded,original);
   let mut output=Vec::new();clone.copy_to(&mut output).unwrap();assert_eq!(output,bytes);
   // Reusing the old owned name cannot redirect a retained, anonymous capability handle.
   fs::write(&stage,b"foreign new file at previous name").unwrap();let mut again=Vec::new();clone.copy_to(&mut again).unwrap();assert_eq!(again,bytes);assert_eq!(fs::read(&stage).unwrap(),b"foreign new file at previous name");
   drop(zip);drop(clone);assert!(weak.upgrade().is_none());
   #[cfg(target_os="linux")]for fd in fs::read_dir("/proc/self/fd").unwrap(){
    if let Ok(name)=fs::read_link(fd.unwrap().path()){assert!(!name.to_string_lossy().starts_with(&root.to_string_lossy().to_string()),"Release every owned anonymous source descriptor");}
   }
  }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
 }
 #[cfg(unix)]
 #[test]fn pinned_filereadat_source_limit_mutation_and_actual_workspace_copy_failure_preserve_ownership(){
  use std::{fs,io::{self,Write},panic::{catch_unwind,AssertUnwindSafe}};
  use photocraft_engine::source_blob::OwnedBlob;
  let root=std::env::temp_dir().join(format!("canvas-smart-blob-fault-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir(&root).unwrap();let stage=root.join("owned-source");
  let result=catch_unwind(AssertUnwindSafe(||{
   let sparse=fs::OpenOptions::new().write(true).read(true).create_new(true).open(&stage).unwrap();sparse.set_len((1<<30)+1).unwrap();fs::remove_file(&stage).unwrap();
   assert!(OwnedBlob::from_owned_sealed_file(sparse).unwrap_err().contains("one-GiB"));
   let mut writer=fs::OpenOptions::new().read(true).write(true).create_new(true).open(&stage).unwrap();writer.write_all(&vec![41;256<<10]).unwrap();writer.sync_all().unwrap();
   let reader=fs::File::open(&stage).unwrap();fs::remove_file(&stage).unwrap();
   let source=OwnedBlob::from_owned_sealed_file(reader).unwrap();
   let output=root.join("previous.pcraft");fs::write(&output,b"keep previous saved file").unwrap();
   let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();
   struct Denied<'a>{inner:&'a mut dyn Write,left:usize}
   impl Write for Denied<'_>{
    fn write(&mut self,bytes:&[u8])->io::Result<usize>{
     if self.left==0{return Err(io::Error::other("Synthetic sink fault after a real streamed source chunk"));}
     let n=bytes.len().min(self.left);let done=self.inner.write(&bytes[..n])?;self.left-=done;Ok(done)
    }
    fn flush(&mut self)->io::Result<()>{self.inner.flush()}
   }
   let error=workspace.write_stream(output.to_str().unwrap(),&mut|sink|source.copy_to(&mut Denied{inner:sink,left:65536}).map_err(io::Error::other)).unwrap_err();
   assert!(error.to_string().contains("Synthetic sink fault"));assert!(!workspace.cleanup_pending());assert_eq!(fs::read(&output).unwrap(),b"keep previous saved file");
   let before=writer.metadata().unwrap().modified().unwrap();std::os::unix::fs::FileExt::write_at(&writer,b"x",0).unwrap();writer.sync_all().unwrap();writer.set_times(fs::FileTimes::new().set_modified(before)).unwrap();
   let mut byte=[0];assert!(source.read_exact_at(0,&mut byte).unwrap_err().contains("changed"));
   drop(writer);drop(source);drop(workspace);
   assert_eq!(fs::read_dir(&root).unwrap().count(),1,"Only the preserved old output remains; no unowned or partial temp");
  }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
 }
 #[test]fn actual_generated_first_filter_keeps_selection_through_visibility_and_parameter_refresh(){
  for depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
   let(mut generated,id)=native_generated(depth);
   let original=generated.active().unwrap().doc.clone();
   let original_pixels=photocraft_compose::render(&original,original.bounds()).into_px();
   let mut old=(*original).clone();
   let LayerContent::Smart(sm)=&mut old.layers[0].content else{panic!()};
   let photocraft_doc::SmartSource::Generated{file_name,source}=&sm.source else{panic!()};
   let source_snapshot=source.shared_document().clone();let token=source.runtime_id();
   sm.source=photocraft_doc::SmartSource::Embedded{file_name:file_name.clone(),bytes:Arc::new(photocraft_engine::smart_cmds::encode_source(source.document()).unwrap())};sm.cache=None;
   assert!(photocraft_engine::smart_cmds::refresh(&mut old,photocraft_doc::LayerId(id)).unwrap());
   let mut legacy=photocraft_engine::Session::new();legacy.add_document(old,None);
   for session in [&mut generated,&mut legacy]{
    session.execute("select.rect",serde_json::json!({"x":0,"y":0,"width":16,"height":48})).unwrap();
    session.execute("filter.blur.gaussianBlur",serde_json::json!({"layer":id,"radius":1.7})).unwrap();
    session.execute("select.deselect",serde_json::json!({})).unwrap();
   }
   let rendered=|session:&photocraft_engine::Session|{let doc=&session.active().unwrap().doc;photocraft_compose::render(doc,doc.bounds()).into_px()};
   let filter_mask=|session:&photocraft_engine::Session|{let LayerContent::Smart(sm)=&session.active().unwrap().doc.layers[0].content else{panic!()};sm.filter_mask.clone()};
   let mask=filter_mask(&generated);assert!(mask.is_some(),"The first generated Smart filter must retain its actual selection mask at {depth:?}");assert_eq!(mask,filter_mask(&legacy));
   let first=rendered(&generated);assert_eq!(first,rendered(&legacy));assert_ne!(first,original_pixels);
   for visible in [false,true]{
    for session in [&mut generated,&mut legacy]{session.execute("layer.smartFilter.setVisible",serde_json::json!({"layer":id,"index":0,"visible":visible})).unwrap();}
    assert_eq!(rendered(&generated),rendered(&legacy));assert_eq!(rendered(&generated),if visible{first.clone()}else{original_pixels.clone()});assert_eq!(filter_mask(&generated),mask);
   }
   for radius in [3.5,1.7]{
    for session in [&mut generated,&mut legacy]{session.execute("layer.smartFilter.setParams",serde_json::json!({"layer":id,"index":0,"params":{"radius":radius}})).unwrap();}
    let pixels=rendered(&generated);assert_eq!(pixels,rendered(&legacy));assert_eq!(filter_mask(&generated),mask);
    if radius==1.7{assert_eq!(pixels,first);}else{assert_ne!(pixels,first);}
   }
   let LayerContent::Smart(sm)=&generated.active().unwrap().doc.layers[0].content else{panic!()};
   let photocraft_doc::SmartSource::Generated{source,..}=&sm.source else{panic!()};
   assert_eq!(source.runtime_id(),token);assert_eq!(*source.shared_document(),source_snapshot);
  }
 }

}
