//! One pristine COW source snapshot owned only by this disposable native process.
use std::sync::Arc;
use photocraft_automation::Headless;
use photocraft_doc::{DocId, Document};
use serde_json::{Value, json};

const SHARED_AND_METADATA_LIMIT: usize = 512 << 20;
const METADATA_LIMIT: usize = 16 << 20;
struct Source { key: String, doc: Arc<Document>, shared: usize, metadata_charge: usize }
#[derive(Default)]
pub struct SourceCache { source: Option<Source> }
impl SourceCache {
 pub fn request(&mut self, engine: &mut Headless, params: &Value) -> Result<Value, String> {
  let fields=params.as_object().ok_or("Request a native source cache action.")?;
  if fields.keys().any(|key|!["action","key"].contains(&key.as_str())) {return Err("Use only an explicit source cache action and immutable identity.".into());}
  let action=params["action"].as_str().ok_or("Choose retain, clone or clear for the native source cache.")?;
  if action=="clear" {
   if fields.len()!=1{return Err("Clear the owned source cache without a replacement identity.".into());}
   self.source=None; return Ok(json!({"cleared":true}));
  }
  let key=params["key"].as_str().filter(|key|key.len()==64&&key.bytes().all(|b|b.is_ascii_hexdigit()&&!b.is_ascii_uppercase())).ok_or("Bind the cache to a complete lowercase SHA-256 source identity.")?;
  match action {
   "retain" => {
    let active=engine.session.active().ok_or("Open the exact original before retaining its source.")?;
    let doc=&active.doc;
    if doc.size.width==0||doc.size.height==0||doc.size.width>4096||doc.size.height>4096{return Err("Keep retained source cache admission within the existing 4096-pixel workflow.".into());}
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
    self.source=Some(Source{key:key.to_owned(),doc:doc.clone(),shared:size.shared_bytes,metadata_charge});
    Ok(json!({"retained":true,"sharedBytes":size.shared_bytes,"metadataCharge":metadata_charge,"budget":SHARED_AND_METADATA_LIMIT}))
   },
   "clone" => {
    let Some(source)=self.source.as_ref().filter(|source|source.key==key) else {self.source=None;return Ok(json!({"cached":false}));};
    if let Err(error)=source.doc.scratch_health(){self.source=None;return Err(error.to_string());}
    let mut doc=(*source.doc).clone();
    doc.id=DocId::fresh();
    let (width,height,name)=(doc.size.width,doc.size.height,doc.name.clone());
    let index=engine.session.add_document(doc,None);
    let identity=engine.session.documents()[index].instance_id.to_string();
    Ok(json!({"cached":true,"index":index,"identity":identity,"width":width,"height":height,"name":name,"warnings":[],"sharedBytes":source.shared,"metadataCharge":source.metadata_charge}))
   },
   _=>Err("Choose retain, clone or clear for the native source cache.".into())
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
}
