//! One pristine COW source snapshot owned only by this disposable native process.
use std::sync::Arc;
use photocraft_automation::Headless;
use photocraft_doc::{DocId, Document};
use serde_json::{Value, json};

const SHARED_AND_METADATA_LIMIT: usize = 512 << 20;
const METADATA_LIMIT: usize = 16 << 20;
struct Source { key: String, doc: Arc<Document>, shared: usize, metadata_charge: usize, source_read_only: bool }
#[derive(Default)]
pub struct SourceCache { source: Option<Source> }
impl SourceCache {
 pub fn request(&mut self, engine: &mut Headless, params: &Value) -> Result<Value, String> {
  let fields=params.as_object().ok_or("Request a native source cache action.")?;
  if fields.keys().any(|key|!["action","key"].contains(&key.as_str())) {return Err("Use only an explicit source cache action and immutable identity.".into());}
  let action=params["action"].as_str().ok_or("Choose retain, clone, health or clear for the native source cache.")?;
  if action=="clear" {
   if fields.len()!=1{return Err("Clear the owned source cache without a replacement identity.".into());}
   self.source=None; return Ok(json!({"cleared":true}));
  }
  if action=="health" {
   if fields.len()!=1{return Err("Check source cache health without changing its immutable identity.".into());}
   if let Some(source)=self.source.as_ref() {
    if let Err(error)=source.doc.scratch_health(){self.source=None;return Err(error.to_string());}
   }
   return Ok(json!({"healthy":true}));
  }
  let key=params["key"].as_str().filter(|key|key.len()==64&&key.bytes().all(|b|b.is_ascii_hexdigit()&&!b.is_ascii_uppercase())).ok_or("Bind the cache to a complete lowercase SHA-256 source identity.")?;
  match action {
   "retain" => {
    let active=engine.session.active().ok_or("Open the exact original before retaining its source.")?;
    let doc=&active.doc;
    if photocraft_raster::spill::owned_configured(){
     photocraft_raster::spill::owned_health()?;crate::import_admission::owned_geometry(doc.size.width,doc.size.height)?;
    }else if doc.size.width==0||doc.size.height==0||doc.size.width>4096||doc.size.height>4096{return Err("Keep retained source cache admission within the existing 4096-pixel workflow.".into());}
    let size=match photocraft_format::retained_footprint(doc,METADATA_LIMIT) {
     Ok(size)=>size,
     Err(error @ photocraft_format::RetainedFootprintError::MetadataLimit(_))=>{self.source=None;return Ok(json!({"retained":false,"reason":error.to_string()}));}
     Err(error)=>{self.source=None;return Err(error.to_string());}
    };
    // Container overhead is charged separately from shared allocations; it is deliberately
    // conservative serialized-metadata accounting, not a logical full-image multiplier.
    let metadata_charge=size.metadata_bytes.saturating_mul(8).saturating_add(std::mem::size_of::<Document>());
    if size.shared_bytes.saturating_add(metadata_charge)>SHARED_AND_METADATA_LIMIT {
     self.source=None;return Ok(json!({"retained":false,"reason":"Native source storage exceeds the bounded cache allowance."}));
    }
    self.source=Some(Source{key:key.to_owned(),doc:doc.clone(),shared:size.shared_bytes,metadata_charge,source_read_only:active.source_read_only});
    Ok(json!({"retained":true,"sharedBytes":size.shared_bytes,"metadataCharge":metadata_charge,"budget":SHARED_AND_METADATA_LIMIT}))
   },
   "clone" => {
    let Some(source)=self.source.as_ref().filter(|source|source.key==key) else {self.source=None;return Ok(json!({"cached":false}));};
    if let Err(error)=source.doc.scratch_health(){self.source=None;return Err(error.to_string());}
    let mut doc=(*source.doc).clone();
    doc.id=DocId::fresh();
    let (width,height,name)=(doc.size.width,doc.size.height,doc.name.clone());
    let index=engine.session.add_document(doc,None);
    engine.session.active_mut().ok_or("Restore the newly admitted cache clone before assigning its source provenance.")?.source_read_only=source.source_read_only;
    let identity=engine.session.documents()[index].instance_id.to_string();
    Ok(json!({"cached":true,"index":index,"identity":identity,"width":width,"height":height,"name":name,"warnings":[],"sharedBytes":source.shared,"metadataCharge":source.metadata_charge}))
   },
   _=>Err("Choose retain, clone, health or clear for the native source cache.".into())
  }
 }
}

#[cfg(test)]
mod tests {
 use super::*;
 use photocraft_doc::{ColorMode,Layer,SampleType,Size};
 use photocraft_geom::Rect;
 #[test]
 fn smart_contents_and_metadata_are_isolated_without_reidentifying_layers(){
  let mut engine=Headless::new();
  let mut doc=Document::new("Smart source",Size::new(16,12),ColorMode::Rgb,SampleType::U8);
  let mut layer=Layer::raster("Pixels",doc.pixel_format());layer.surface_mut().unwrap().fill_rect(Rect::new(0,0,16,12),&[0.2,0.4,0.6,1.]);let id=layer.id;doc.layers.push(layer);
  doc.metadata.exif=Some(Arc::new(vec![7;4096]));
  engine.session.add_document(doc,None);engine.session.set_active_layer(Some(id));
  engine.command_run("layer.smartObjects.convertToSmartObject",json!({"layer":id.0})).unwrap();
  let original=engine.session.active().unwrap().doc.clone();
  let mut cache=SourceCache::default();let key="c".repeat(64);
  cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap();
  cache.request(&mut engine,&json!({"action":"clone","key":key})).unwrap();
  let working=Arc::make_mut(&mut engine.session.active_mut().unwrap().doc);
  working.metadata.exif=Some(Arc::new(vec![8;8192]));
  if let photocraft_doc::LayerContent::Smart(smart)=&mut working.layers[0].content{
   smart.source=photocraft_doc::SmartSource::Embedded{file_name:"replacement.pcraft".into(),bytes:Arc::new(vec![1,2,3])};
   smart.transform.m[4]=3.0;
  }else{panic!("Keep the cloned source editable as Smart contents.");}
  assert_eq!(*cache.source.as_ref().unwrap().doc,*original);
  let cloned=cache.request(&mut engine,&json!({"action":"clone","key":key})).unwrap();
  assert_eq!(cloned["index"],2);
  let restored=&engine.session.active().unwrap().doc;
  assert_eq!(restored.layers,original.layers);assert_eq!(restored.metadata,original.metadata);
  assert!(cache.request(&mut engine,&json!({"action":"clone","key":key,"path":"/outside"})).is_err());
  assert_eq!(cache.request(&mut engine,&json!({"action":"clear"})).unwrap()["cleared"],true);
  assert!(cache.source.is_none());
 }
 #[test]
 fn pristine_source_cow_clone_preserves_layer_ids_pixels_and_fresh_document_ownership(){
  let mut engine=Headless::new();
  let mut doc=Document::new("Source",Size::new(16,12),ColorMode::Rgb,SampleType::U8);
  let mut layer=Layer::raster("Original",doc.pixel_format());
  layer.surface_mut().unwrap().fill_rect(Rect::new(0,0,16,12),&[1.,0.,0.,1.]);
  let layer_id=layer.id;doc.layers.push(layer);let original=doc.clone();
  engine.session.add_document(doc,None);
  let mut cache=SourceCache::default();let key="a".repeat(64);
  assert_eq!(cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap()["retained"],true);
  Arc::make_mut(&mut engine.session.active_mut().unwrap().doc).layers[0].opacity=0.25;
  let cloned=cache.request(&mut engine,&json!({"action":"clone","key":key})).unwrap();
  assert_eq!(cloned["index"],1);
  let copy=&engine.session.active().unwrap().doc;
  assert_ne!(copy.id,original.id);assert_eq!(copy.layers[0].id,layer_id);
  assert_eq!(copy.layers[0],original.layers[0]);assert_eq!(*cache.source.as_ref().unwrap().doc,original);
  let again=cache.request(&mut engine,&json!({"action":"clone","key":"b".repeat(64)})).unwrap();
  assert_eq!(again["cached"],false);assert!(cache.source.is_none());
 }
 #[test]
 fn actual_open_and_source_clone_preserve_initial_target_selection_workpath_channels_and_readonly_context(){
  use std::{fs,panic::{catch_unwind,AssertUnwindSafe}};
  let root=std::env::temp_dir().join(format!("canvas-source-state-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir(&root).unwrap();let file=root.join("source.pcraft");
  let result=catch_unwind(AssertUnwindSafe(||{
   let mut source=Headless::new();source.session.add_document(Document::new("Source state",Size::new(32,24),ColorMode::Rgb,SampleType::U8),None);
   source.command_run("layer.new.layer",json!({"name":"Top"})).unwrap();
   source.command_run("path.set",json!({"name":"canvas-work","path":{"subpaths":[{"knots":[[2,3],[20,4],[18,18]],"closed":true}]}})).unwrap();
   source.command_run("select.rect",json!({"x":3,"y":4,"width":10,"height":8,"feather":0,"antiAlias":false})).unwrap();
   let bytes=photocraft_format::save_to_bytes(&source.session.active().unwrap().doc,&Default::default()).unwrap();fs::write(&file,&bytes).unwrap();
   let mut engine=Headless::with_workspace(photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());
   engine.session.add_document(Document::new("Main",Size::new(7,5),ColorMode::Rgb,SampleType::F32),None);let main=engine.session.active().unwrap().doc.clone();
   let opened=engine.open_with_options_checked(&file,&Default::default(),|_,_|Ok(())).unwrap();assert_eq!(opened["index"],1);
   let baseline=engine.session.active().unwrap().clone();assert!(baseline.doc.selection.is_some());assert!(!baseline.doc.paths.is_empty());
   let mut cache=SourceCache::default();let key="d".repeat(64);
   assert_eq!(cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap()["retained"],true);
   engine.close(Some(1)).unwrap();cache.request(&mut engine,&json!({"action":"clone","key":key})).unwrap();
   let clone=engine.session.active().unwrap();
   assert_ne!(clone.instance_id,baseline.instance_id);assert_ne!(clone.doc.id,baseline.doc.id);
   assert_eq!(clone.active_layer,baseline.active_layer);assert_eq!(clone.selected_layers,baseline.selected_layers);assert_eq!(clone.layer_anchor,baseline.layer_anchor);assert_eq!(clone.channel_view,baseline.channel_view);
   assert_eq!(clone.doc.selection,baseline.doc.selection);assert_eq!(clone.doc.paths,baseline.doc.paths);assert_eq!(clone.source_read_only,baseline.source_read_only);
   engine.session.active_mut().unwrap().source_read_only=true;
   assert_eq!(cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap()["retained"],true);
   engine.close(Some(1)).unwrap();cache.request(&mut engine,&json!({"action":"clone","key":key})).unwrap();
   assert!(engine.session.active().unwrap().source_read_only);assert!(engine.session.active().unwrap().path.is_none());
   engine.close(Some(1)).unwrap();assert!(Arc::ptr_eq(&main,&engine.session.active().unwrap().doc));assert_eq!(fs::read(&file).unwrap(),bytes);
   assert_eq!(cache.request(&mut engine,&json!({"action":"health"})).unwrap(),json!({"healthy":true}));
   assert!(cache.request(&mut engine,&json!({"action":"health","key":key})).is_err());
  }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
 }
 #[test]
 fn actual_unique_source_storage_budget_declines_without_retaining_or_changing_the_open_document(){
  let mut engine=Headless::new();let mut doc=Document::new("Over cache storage budget",Size::new(16,16),ColorMode::Rgb,SampleType::F32);
  for index in 0..513 {
   let mut layer=Layer::raster(format!("Unique {index}"),doc.pixel_format());
   layer.surface_mut().unwrap().fill_rect(Rect::new(0,0,1,1),&[index as f32/1024.,0.2,0.4,1.]);
   doc.layers.push(layer);
  }
  engine.session.add_document(doc,None);let before=engine.session.active().unwrap().doc.clone();let refs=Arc::strong_count(&before);
  let mut cache=SourceCache::default();let key="e".repeat(64);
  let result=cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap();
  assert_eq!(result["retained"],false);assert_eq!(result["reason"],"Native source storage exceeds the bounded cache allowance.");
  assert!(cache.source.is_none());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert_eq!(Arc::strong_count(&before),refs);
  assert_eq!(cache.request(&mut engine,&json!({"action":"health"})).unwrap(),json!({"healthy":true}));
 }

}
#[cfg(test)]
mod generated_storage_tests{
 use super::*;
 use photocraft_doc::{ColorMode,SampleType,Size,Layer,LayerContent,GeneratedSmartSource,SmartSource};
 use photocraft_geom::Rect;
 use std::{fs,io::Write};
 #[test]fn generated_and_retained_child_storage_is_deduplicated_and_cannot_hide_under_small_parent_canvas(){
  let mut child=Document::new("Real retained child allocations",Size::new(16,16),ColorMode::Rgb,SampleType::F32);
  for index in 0..513{
   let mut layer=Layer::raster(format!("Child {index}"),child.pixel_format());
   layer.surface_mut().unwrap().fill_rect(Rect::new(0,0,1,1),&[index as f32/1024.,0.2,0.4,1.]);child.layers.push(layer);
  }
  let raw=photocraft_format::save_to_bytes(&child,&Default::default()).unwrap();
  let root=std::env::temp_dir().join(format!("canvas-child-cache-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   for retained in[false,true]{
    let raw_owner=if retained{
     let path=root.join("owned-child.pcraft");let mut writer=fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap();writer.write_all(&raw).unwrap();writer.sync_all().unwrap();drop(writer);
     let file=fs::File::open(&path).unwrap();fs::remove_file(&path).unwrap();
     let bytes=Arc::new(photocraft_engine::source_blob::OwnedBlob::from_owned_sealed_file(file).unwrap());
     Some(Arc::new(photocraft_format::sealed_source::SealedSource::new(bytes).unwrap()))
    }else{None};
    let source=Arc::new(match &raw_owner{Some(bytes)=>GeneratedSmartSource::from_retained(child.clone(),bytes.clone()),None=>GeneratedSmartSource::new(child.clone())});
    let weak=Arc::downgrade(&source);
    let mut engine=Headless::new();let mut parent=Document::new("Small parent",Size::new(16,16),ColorMode::Rgb,SampleType::F32);
    let mut pixels=Layer::raster("Seed",parent.pixel_format());pixels.surface_mut().unwrap().fill_rect(Rect::new(0,0,1,1),&[1.,0.,0.,1.]);parent.layers.push(pixels);engine.session.add_document(parent,None);
    let value=engine.command_run("layer.smartObjects.convertToSmartObject",json!({})).unwrap();let id=photocraft_doc::LayerId(value["layer"].as_u64().unwrap());
    engine.session.edit("Bind immutable child test",|doc,_|{
     let LayerContent::Smart(s)=&mut doc.layer_mut(id).unwrap().content else{panic!()};s.source=SmartSource::Generated{file_name:"child.pcraft".into(),source:source.clone()};
     let duplicate=doc.layer(id).unwrap().clone();doc.layers.push(duplicate);Ok(())
    }).unwrap();drop(source);
    let before=engine.session.active().unwrap().doc.clone();
    let footprint=photocraft_format::retained_footprint(&before,16<<20).unwrap();
    assert!(footprint.shared_bytes>=513<<20,"Include actual child storage for retained={retained}");
    assert!(footprint.shared_bytes<520<<20,"Count the shared child once, not once per parent Smart reference");
    let mut cache=SourceCache::default();let result=cache.request(&mut engine,&json!({"action":"retain","key":"b".repeat(64)})).unwrap();
    assert_eq!(result["retained"],false);assert_eq!(result["reason"],"Native source storage exceeds the bounded cache allowance.");assert!(cache.source.is_none());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
    drop(before);engine.close(Some(0)).unwrap();assert!(weak.upgrade().is_none());drop(raw_owner);
   }
   assert_eq!(fs::read_dir(&root).unwrap().count(),0);
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
}

#[cfg(all(test,unix))]
mod owned_frame_tests{
 use super::*;
 use photocraft_doc::{ColorMode,SampleType,Size,Layer};
 use photocraft_geom::Rect;
 use photocraft_automation::{AuthorizedWorkspace,SourceStageIdentity};
 use std::{fs,os::unix::fs::MetadataExt};
 fn configure(engine:&Headless,root:&std::path::Path){
  let startup=photocraft_raster::spill::capture_startup().unwrap();let stage=root.join("stage");fs::create_dir(&stage).unwrap();let file=stage.join("tiles.scratch");drop(fs::OpenOptions::new().write(true).create_new(true).open(&file).unwrap());let m=fs::metadata(&file).unwrap();let witness=SourceStageIdentity{dev:m.dev(),ino:m.ino(),mtime_ns:i128::from(m.mtime())*1_000_000_000+i128::from(m.mtime_nsec()),ctime_ns:i128::from(m.ctime())*1_000_000_000+i128::from(m.ctime_nsec())};engine.source_workspace().unwrap().configure_precreated_scratch_at_startup(file.to_str().unwrap(),witness,&stage,8<<20,16<<20,&startup).unwrap();
 }
 fn root(name:&str)->std::path::PathBuf{let root=std::env::temp_dir().join(format!("canvas-owned-cache-{name}-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();root}
 #[test]fn healthy_owned_24mp_source_keeps_exact_cow_pixels_layer_identity_and_readonly_context(){
  let root=root("positive");let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());configure(&engine,&root);let mut doc=Document::new("Sparse24MP",Size::new(6000,4000),ColorMode::Rgb,SampleType::F32);let mut layer=Layer::raster("Original",doc.pixel_format());layer.surface_mut().unwrap().fill_rect(Rect::new(5999,3999,6000,4000),&[0.25,0.5,0.75,1.]);let layer_id=layer.id;doc.layers.push(layer);engine.session.add_document(doc,None);engine.session.active_mut().unwrap().source_read_only=true;let original=engine.session.active().unwrap().doc.clone();let instance=engine.session.active().unwrap().instance_id;
   let mut cache=SourceCache::default();let key="7".repeat(64);let retained=cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap();assert_eq!(retained["retained"],true);assert_eq!(retained["budget"],512<<20);assert!(retained["sharedBytes"].as_u64().unwrap()<512<<20);let cloned=cache.request(&mut engine,&json!({"action":"clone","key":key})).unwrap();assert_eq!(cloned["width"],6000);let state=engine.session.active().unwrap();assert_ne!(state.instance_id,instance);assert_ne!(state.doc.id,original.id);assert_eq!(state.doc.layers[0].id,layer_id);assert!(state.source_read_only);
   Arc::make_mut(&mut engine.session.active_mut().unwrap().doc).layers[0].surface_mut().unwrap().fill_rect(Rect::new(5999,3999,6000,4000),&[1.,0.,0.,1.]);assert_eq!(cache.source.as_ref().unwrap().doc.layers[0].surface().unwrap().sample_channel(5999,3999,0),0.25);assert_eq!(*cache.source.as_ref().unwrap().doc,*original);cache.request(&mut engine,&json!({"action":"clear"})).unwrap();assert!(cache.source.is_none());
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
 #[test]fn owned_frame_keeps_512mib_decline_and_ordinary_4096_admission_unchanged(){
  let root=root("decline");let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());let mut cache=SourceCache::default();let key="8".repeat(64);engine.session.add_document(Document::new("Unconfigured",Size::new(6000,4000),ColorMode::Rgb,SampleType::F32),None);assert!(cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap_err().contains("4096"));assert!(cache.source.is_none());engine.close(Some(0)).unwrap();configure(&engine,&root);
   let mut doc=Document::new("Unique513MiB",Size::new(6000,4000),ColorMode::Rgb,SampleType::F32);for index in 0..513{let mut layer=Layer::raster(format!("Unique{index}"),doc.pixel_format());layer.surface_mut().unwrap().fill_rect(Rect::new(0,0,1,1),&[index as f32/1024.,0.2,0.4,1.]);doc.layers.push(layer);}engine.session.add_document(doc,None);let before=engine.session.active().unwrap().doc.clone();let refs=Arc::strong_count(&before);let result=cache.request(&mut engine,&json!({"action":"retain","key":key})).unwrap();assert_eq!(result["retained"],false);assert_eq!(result["reason"],"Native source storage exceeds the bounded cache allowance.");assert!(cache.source.is_none());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert_eq!(Arc::strong_count(&before),refs);assert_eq!(SHARED_AND_METADATA_LIMIT,512<<20);
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
}
