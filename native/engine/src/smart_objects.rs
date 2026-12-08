use std::cell::Cell;
use photocraft_automation::Headless;
use photocraft_doc::{LayerContent, LayerId, SmartSource};
use photocraft_engine::{EngineError, Session};
use serde_json::{Value,json};

type Gate=fn(&str,&Value)->Result<(),EngineError>;
#[derive(Clone,Copy)]
struct Bound{command:&'static str,layer:u64,previous:Gate}
thread_local!{static BOUND:Cell<Option<Bound>>=const{Cell::new(None)};}
fn gate(command:&str,params:&Value)->Result<(),EngineError>{
 BOUND.with(|slot|match slot.get(){
  Some(bound) if command==bound.command&&params.as_object().is_some_and(|o|o.len()==1)&&params["layer"].as_u64()==Some(bound.layer)=>Ok(()),
  Some(bound)=>(bound.previous)(command,params),
  None=>Err(EngineError::Other("Restore the owned smart-object operation scope.".into()))
 })
}
struct Scoped<'a>{session:&'a mut Session,previous:Gate}
impl Drop for Scoped<'_>{fn drop(&mut self){self.session.authorize=Some(self.previous);BOUND.with(|slot|slot.set(None));}}

/// Only a selected, memory-backed smart object may enter these operations.
/// Nested file reads retain the original gate; the general automation commands stay disabled.
pub fn action(engine:&mut Headless,params:&Value)->Result<Value,String>{
 if params["action"]=="capture-subtree-document"{return capture_subtree_document(engine,params);}
 if params["action"].as_str().is_some_and(|s|matches!(s,"stage-subtree-copy"|"bind-subtree-copy"|"cancel-subtree-copy")){return copy_action(engine,params);}
 if !params.as_object().is_some_and(|o|o.len()==2&&o.contains_key("layer")&&o.contains_key("action")){return Err("Choose a smart-object action and layer without file paths or extra parameters.".into());}
 let id=LayerId(params["layer"].as_u64().ok_or("Choose a retained native smart object.")?);
 let command=match params["action"].as_str(){Some("reset-transform")=>"layer.smartObjects.resetTransform",Some("independent-copy")=>"layer.smartObjects.newSmartObjectViaCopy",Some("embed")=>"layer.smartObjects.convertToEmbedded",_=>return Err("Choose Reset Transform, Independent Copy or Embed Contents.".into())};
 let active=engine.session.active().ok_or("Open the retained photo before editing its smart object.")?;
 if active.active_layer!=Some(id){return Err("Select this smart object before applying its action.".into());}
 if active.doc.size.width>4096||active.doc.size.height>4096{return Err("Keep this smart-object workflow within 4096 pixels per side.".into());}
 let layer=active.doc.layer(id).ok_or("Restore the retained smart object.")?;
 let LayerContent::Smart(smart)=&layer.content else{return Err("Choose an embedded smart object.".into());};
 let embedded=match &smart.source{SmartSource::Generated{..}|SmartSource::Embedded{..}=>true,SmartSource::Linked{path}=>photocraft_io::linked::find_linked_file(&active.doc.metadata,path).is_some()};
 if !embedded{return Err("Embed or replace the linked source before using this smart-object action.".into());}
 if command=="layer.smartObjects.resetTransform"{let locks=active.doc.effective_locks(id);if locks.all||locks.position{return Err("Unlock the smart object before resetting its transform.".into());}}
 let previous=engine.session.authorize.ok_or("Restore the native filesystem authorization boundary.")?;
 if BOUND.with(|slot|slot.get().is_some()){return Err("Finish the current scoped smart-object action first.".into());}
 if command=="layer.smartObjects.convertToEmbedded"{
  for(_,_,peer)in active.doc.walk(){if let LayerContent::Smart(other)=&peer.content{if other.contents_id==smart.contents_id{let locks=active.doc.effective_locks(peer.id);if locks.all{return Err("Unlock every shared instance before embedding contents.".into());}}}}
  if matches!(smart.source,SmartSource::Generated{..}|SmartSource::Embedded{..}){return Ok(json!({"layer":id.0,"embedded":false}));}
 }
 BOUND.with(|slot|slot.set(Some(Bound{command,layer:id.0,previous})));
 let scope=Scoped{session:&mut engine.session,previous};scope.session.authorize=Some(gate);
 scope.session.execute(command,json!({"layer":id.0})).map_err(|error|error.to_string())
}

#[cfg(test)]
mod tests{
 use super::*;
 use photocraft_doc::{Document,ColorMode,SampleType,Size,Rect,Layer,PixelFormat};
 use photocraft_raster::Surface;
 pub(super) fn seed()->(Headless,LayerId){
  let mut engine=Headless::new();let mut doc=Document::new("Owned source",Size::new(2,2),ColorMode::Rgb,SampleType::F32);let mut pixels=Surface::new(PixelFormat::RGBA32F);pixels.fill_rect(Rect::new(0,0,2,2),&[0.2,0.4,0.6,1.]);let layer=Layer::new("Pixels",LayerContent::Raster(pixels));let id=layer.id;doc.layers.push(layer);engine.session.add_document(doc,None);engine.session.set_active_layer(Some(id));let result=engine.command_run("layer.smartObjects.convertToSmartObject",json!({"layer":id.0})).unwrap();(engine,LayerId(result["layer"].as_u64().unwrap()))
 }
 #[test]fn memory_actions_restore_the_original_boundary(){
  let(mut engine,id)=seed();let result=action(&mut engine,&json!({"action":"independent-copy","layer":id.0})).unwrap();let copy=LayerId(result["layer"].as_u64().unwrap());let doc=&engine.session.active().unwrap().doc;let LayerContent::Smart(a)=&doc.layer(id).unwrap().content else{panic!()};let LayerContent::Smart(b)=&doc.layer(copy).unwrap().content else{panic!()};assert_ne!(a.contents_id,b.contents_id);
  engine.session.set_active_layer(Some(id));action(&mut engine,&json!({"action":"reset-transform","layer":id.0})).unwrap();
  for command in ["layer.smartObjects.resetTransform","layer.smartObjects.newSmartObjectViaCopy"]{assert!(engine.command_run(command,json!({"layer":id.0})).is_err());}assert!(BOUND.with(|slot|slot.get().is_none()));
 }
 #[test]fn embed_psd_memory_source_preserves_bytes_identity_and_boundary(){
  use photocraft_io::linked::{LinkedFile,encode_linked_file};
  let(mut engine,id)=seed();
  let embedded={
   let LayerContent::Smart(smart)=&engine.session.active().unwrap().doc.layer(id).unwrap().content else{panic!()};
   let SmartSource::Generated{file_name,source}=&smart.source else{panic!("Start the legacy PSD fixture from the actual generated source.")};
   SmartSource::Embedded{file_name:file_name.clone(),bytes:std::sync::Arc::new(photocraft_engine::smart_cmds::encode_source(source.document()).unwrap())}
  };
  engine.session.edit("Canonical embedded PSD test source",|doc,_|{let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else{panic!()};smart.source=embedded;Ok(())}).unwrap();
  let doc=&engine.session.active().unwrap().doc;let LayerContent::Smart(smart)=&doc.layer(id).unwrap().content else{panic!()};let SmartSource::Embedded{file_name,bytes}=&smart.source else{panic!()};let name=file_name.clone();let original=bytes.clone();let contents=smart.contents_id;let transform=smart.transform;
  let block=encode_linked_file(&LinkedFile{uuid:"owned-embedded-source".into(),file_name:name.clone(),bytes:original.to_vec()});
  engine.session.edit("Owned PSD embedded source",|doc,_|{doc.metadata.psd_global_blocks.push((*b"8BIM",*b"lnk2",std::sync::Arc::new(block)));let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else{panic!()};smart.source=SmartSource::Linked{path:"owned-embedded-source".into()};Ok(())}).unwrap();
  action(&mut engine,&json!({"action":"embed","layer":id.0})).unwrap();
  let doc=&engine.session.active().unwrap().doc;let LayerContent::Smart(smart)=&doc.layer(id).unwrap().content else{panic!()};let SmartSource::Embedded{file_name,bytes}=&smart.source else{panic!("Embedding must replace the UUID source with owned bytes.")};assert_eq!(file_name,&name);assert_eq!(bytes,&original);assert_eq!(smart.contents_id,contents);assert_eq!(smart.transform,transform);
  assert!(engine.command_run("layer.smartObjects.convertToEmbedded",json!({"layer":id.0})).is_err());assert!(BOUND.with(|slot|slot.get().is_none()));
  assert_eq!(action(&mut engine,&json!({"action":"embed","layer":id.0})).unwrap()["embedded"],false);
 }
 #[test]fn command_failure_restores_the_gate_and_does_not_commit(){
  let(mut engine,id)=seed();engine.session.edit("Owned invalid embedded source",|doc,_|{let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else{panic!()};smart.source=SmartSource::Embedded{file_name:"invalid.pcraft".into(),bytes:std::sync::Arc::new(vec![0,1,2,3])};Ok(())}).unwrap();let before=engine.session.active().unwrap().doc.clone();assert!(action(&mut engine,&json!({"action":"reset-transform","layer":id.0})).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert!(BOUND.with(|slot|slot.get().is_none()));assert!(engine.command_run("layer.smartObjects.resetTransform",json!({"layer":id.0})).is_err());
 }
 #[test]fn scoped_gate_delegates_paths_and_other_targets_to_the_original_boundary(){
  let(mut engine,id)=seed();let previous=engine.session.authorize.unwrap();{let scope=Scoped{session:&mut engine.session,previous};BOUND.with(|slot|slot.set(Some(Bound{command:"layer.smartObjects.resetTransform",layer:id.0,previous})));scope.session.authorize=Some(gate);assert!(gate("layer.smartObjects.resetTransform",&json!({"layer":id.0})).is_ok());for(command,params)in [("layer.smartObjects.resetTransform",json!({"layer":id.0,"path":"/outside"})),("layer.smartObjects.resetTransform",json!({"layer":id.0+1})),("layer.smartObjects.updateModifiedContent",json!({"path":"/outside"}))]{assert!(gate(command,&params).is_err());}}assert!(BOUND.with(|slot|slot.get().is_none()));
 }
 #[test]fn paths_extra_parameters_and_external_sources_fail_without_editing(){
  let(mut engine,id)=seed();for params in [json!({"action":"reset-transform","layer":id.0,"path":"/outside/source"}),json!({"action":"other","layer":id.0})]{let before=engine.session.active().unwrap().doc.clone();assert!(action(&mut engine,&params).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));}
  engine.session.edit("Owned external-source fixture",|doc,_|{let LayerContent::Smart(smart)=&mut doc.layer_mut(id).unwrap().content else{panic!()};smart.source=SmartSource::Linked{path:"/outside/never-read".into()};Ok(())}).unwrap();let before=engine.session.active().unwrap().doc.clone();for name in ["reset-transform","embed"]{assert!(action(&mut engine,&json!({"action":name,"layer":id.0})).unwrap_err().contains("linked source"));}assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert!(BOUND.with(|slot|slot.get().is_none()));
 }
}


#[cfg(test)]
mod coverage_tests {
 use photocraft_doc::{Layer,LayerContent,PixelFormat};
 use photocraft_compose::{text_gamma,psblend};

#[test]
fn converted_type_gamma_tag_is_narrow_and_versioned(){
    let source=photocraft_doc::SmartSource::Embedded{file_name:"type.pcraft".into(),bytes:std::sync::Arc::new(Vec::new())};
    let mut layer=Layer::new("Smart",LayerContent::Smart(photocraft_doc::SmartObject::new(source,photocraft_geom::Affine::IDENTITY,None)));
    assert_eq!(text_gamma(&layer),1.);
    layer.psd_blocks.push((*b"MqTG",std::sync::Arc::new(b"unrecognized".to_vec())));assert_eq!(text_gamma(&layer),1.);
    layer.psd_blocks[0].1=std::sync::Arc::new(b"Canvas text coverage v1\0".to_vec());assert_eq!(text_gamma(&layer),psblend::text_gamma());
    layer.content=LayerContent::Raster(photocraft_raster::Surface::new(PixelFormat::RGBA32F));assert_eq!(text_gamma(&layer),1.);
}

}

use std::{cell::RefCell,sync::Arc};
use photocraft_doc::{Document,Layer,SmartContentsId};

struct CopyReceipt{
 token:u64,source:usize,destination:usize,snapshot:Arc<Document>,before:Arc<Document>,
 snapshot_root:LayerId,original_root:LayerId,checkpoint:String,context:String,independent:bool,
}
thread_local!{
 static COPY_RECEIPT:RefCell<Option<CopyReceipt>>=const{RefCell::new(None)};
 static COPY_SEQUENCE:Cell<u64>=const{Cell::new(0)};
}
fn copy_error()->String{"Restore the exact staged native subtree and retry its owned copy.".into()}
fn hash_tag(value:&Value)->Result<String,String>{
 let text=value.as_str().ok_or_else(copy_error)?;
 if text.len()!=64||!text.bytes().all(|c|c.is_ascii_hexdigit()&& !c.is_ascii_uppercase()){return Err(copy_error());}
 Ok(text.into())
}
fn subtree<'a>(layer:&'a Layer,out:&mut Vec<&'a Layer>,depth:usize)->Result<(),String>{
 if depth>64||out.len()>=4096{return Err("Keep a copied subtree within 4096 layers and 64 groups.".into());}
 out.push(layer);if let Some(children)=layer.children(){for child in children{subtree(child,out,depth+1)?;}}Ok(())
}
fn same_shape(a:&Layer,b:&Layer)->bool{
 a.content.kind_name()==b.content.kind_name()&&match(a.children(),b.children()){
  (Some(x),Some(y))=>x.len()==y.len()&&x.iter().zip(y).all(|(x,y)|same_shape(x,y)),
  (None,None)=>true,_=>false,
 }
}
fn memory_contents<'a>(doc:&'a Document,source:&'a SmartSource)->Result<std::borrow::Cow<'a,[u8]>,String>{
 match source{
  SmartSource::Generated{source,..}=>{
   let size=photocraft_format::retained_footprint(source.document(),4<<20).map_err(|e|e.to_string())?;
   if size.shared_bytes.saturating_add(size.metadata_bytes)>32<<20{return Err("Keep copied generated contents within their existing thirty-two-MiB source proof.".into());}
   let bytes=photocraft_format::save_to_bytes(source.document(),&Default::default()).map_err(|e|e.to_string())?;
   if bytes.len()>32<<20{return Err("Keep copied generated source bytes within thirty-two MiB.".into());}
   Ok(std::borrow::Cow::Owned(bytes))
  },
  SmartSource::Embedded{bytes,..}=>Ok(std::borrow::Cow::Borrowed(bytes.as_slice())),
  SmartSource::Linked{path}=>photocraft_io::linked::embedded_payload(&doc.metadata,path).map(|(_,bytes)|std::borrow::Cow::Borrowed(bytes)).ok_or("Embed copied Smart contents before retaining this subtree.".into()),
 }
}
// Reconstructed native conversions assign fresh document/layer identities. Compare their
// complete typed content, with bounded decoding, before accepting only those identity changes.
fn matching_contents(left:&[u8],right:&[u8],budget:&mut u64,depth:usize)->Result<bool,String>{
 if left==right{return Ok(true);}
 if depth>=8||*budget==0{return Err("Keep reconstructed copied contents within eight levels and 32 MiB of decoded source data.".into());}
 let load=|bytes:&[u8],remaining:&mut u64|->Result<Document,String>{
  let options=photocraft_format::LoadOptions{max_manifest_bytes:4<<20,max_blob_bytes:32<<20,max_total_bytes:*remaining,preserve_ids:true,max_canvas_side:4096,max_canvas_pixels:4096*4096};
  let(doc,used)=photocraft_format::load_from_bytes_measured(bytes,&options).map_err(|_|"Restore bounded native project contents before proving their copied identities.".to_string())?;
  *remaining=remaining.checked_sub(used).ok_or("Keep copied content decoding within its retained byte budget.")?;Ok(doc)
 };
 let a=load(left,budget)?;let mut b=load(right,budget)?;
 // Opaque metadata and cross-layer references require their own identity remapping.
 let references=|d:&Document|!d.layer_comps.is_empty()||d.last_document_state.is_some()||d.last_applied_comp.is_some()||!d.variables.defs.is_empty()||!d.slices.is_empty()||d.metadata.import_conversion.is_some()||!d.metadata.psd_global_blocks.is_empty()||!d.metadata.psd_resources.is_empty();
 if references(&a)||references(&b){return Err("Preserve exact source bytes for copied contents with cross-layer or opaque metadata.".into());}
 let(mut forward,mut reverse)=(std::collections::BTreeMap::new(),std::collections::BTreeMap::new());
 let(mut layer_a,mut layer_b)=(std::collections::BTreeSet::new(),std::collections::BTreeSet::new());
 fn align(a:&[Layer],b:&mut[Layer],budget:&mut u64,depth:usize,forward:&mut std::collections::BTreeMap<SmartContentsId,SmartContentsId>,reverse:&mut std::collections::BTreeMap<SmartContentsId,SmartContentsId>,seen_a:&mut std::collections::BTreeSet<LayerId>,seen_b:&mut std::collections::BTreeSet<LayerId>,group_depth:usize)->Result<bool,String>{
  if group_depth>64{return Err("Keep reconstructed copied contents within 64 nested groups.".into());}
  if a.len()!=b.len()||a.len()>4096{return Ok(false);}
  for(a,b)in a.iter().zip(b){
   if seen_a.len()>=4096||!seen_a.insert(a.id)||!seen_b.insert(b.id){return Err("Restore unique bounded member identities before copying reconstructed contents.".into());}
   if a.psd_blocks.iter().chain(&b.psd_blocks).any(|(key,_)|key!=b"MqTG"){return Err("Preserve exact native contents carrying opaque layer metadata.".into());}
   b.id=a.id;
   match(&a.content,&mut b.content){
    (LayerContent::Group(x),LayerContent::Group(y))=>if !align(&x.children,&mut y.children,budget,depth,forward,reverse,seen_a,seen_b,group_depth+1)?{return Ok(false);},
    (LayerContent::Smart(x),LayerContent::Smart(y))=>{
     if forward.get(&x.contents_id).is_some_and(|id|*id!=y.contents_id)||reverse.get(&y.contents_id).is_some_and(|id|*id!=x.contents_id){return Err("Preserve every nested copied Smart contents sharing relationship.".into());}
     forward.insert(x.contents_id,y.contents_id);reverse.insert(y.contents_id,x.contents_id);
     match(&x.source,&y.source){
      (SmartSource::Embedded{file_name:a,bytes:left},SmartSource::Embedded{file_name:b,bytes:right})=>{
       if a!=b||!matching_contents(left,right,budget,depth+1)?{return Ok(false);}y.source=x.source.clone();
      },
      _=>if x.source!=y.source{return Ok(false);}
     }
     y.contents_id=x.contents_id;
    },
    _=>{}
   }
  }Ok(true)
 }
 if !align(&a.layers,&mut b.layers,budget,depth,&mut forward,&mut reverse,&mut layer_a,&mut layer_b,0)?{return Ok(false);}
 b.id=a.id;Ok(a==b)
}
fn smart_pairs(snapshot:&Document,original:&Document,a:&[&Layer],b:&[&Layer])->Result<Vec<(LayerId,SmartContentsId)>,String>{
 let mut budget=32<<20;let mut result=Vec::new();let(mut forward,mut reverse)=(std::collections::BTreeMap::new(),std::collections::BTreeMap::new());
 for (a,b) in a.iter().zip(b){if let(LayerContent::Smart(x),LayerContent::Smart(y))=(&a.content,&b.content){
  let left=memory_contents(snapshot,&x.source)?;let right=memory_contents(original,&y.source)?;
  if !std::ptr::eq(left.as_ref(),right.as_ref())&&!matching_contents(&left,&right,&mut budget,0)?{return Err("Restore matching in-memory Smart contents before copying this subtree.".into());}
  if forward.get(&x.contents_id).is_some_and(|id|*id!=y.contents_id)||reverse.get(&y.contents_id).is_some_and(|id|*id!=x.contents_id){return Err("Preserve the captured subtree's shared Smart contents identities.".into());}
  forward.insert(x.contents_id,y.contents_id);reverse.insert(y.contents_id,x.contents_id);result.push((a.id,y.contents_id));
 }}Ok(result)
}
fn copy_action(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let name=p["action"].as_str().ok_or_else(copy_error)?;
 if name=="cancel-subtree-copy"{
  if !p.as_object().is_some_and(|o|o.len()==2&&o.contains_key("token")){return Err(copy_error());}
  let token=p["token"].as_u64().ok_or_else(copy_error)?;
  return COPY_RECEIPT.with(|slot|{let mut slot=slot.borrow_mut();if slot.as_ref().is_some_and(|r|r.token==token){slot.take();Ok(json!({"released":true}))}else{Err(copy_error())}});
 }
 if name=="stage-subtree-copy"{
  if !p.as_object().is_some_and(|o|(o.len()==7||o.len()==8&&o.get("independent").is_some_and(Value::is_boolean))&&["action","source","destination","layer","original","checkpointHash","contextHash"].iter().all(|k|o.contains_key(*k))){return Err(copy_error());}
  let independent=p.get("independent").and_then(Value::as_bool).unwrap_or(false);
  let source=usize::try_from(p["source"].as_u64().ok_or_else(copy_error)?).map_err(|_|copy_error())?;
  let destination=usize::try_from(p["destination"].as_u64().ok_or_else(copy_error)?).map_err(|_|copy_error())?;
  let snapshot_root=LayerId(p["layer"].as_u64().ok_or_else(copy_error)?);
  let original_root=LayerId(p["original"].as_u64().ok_or_else(copy_error)?);
  let checkpoint=hash_tag(&p["checkpointHash"])?;let context=hash_tag(&p["contextHash"])?;
  if destination.checked_add(1)!=Some(source)||source.checked_add(1)!=Some(engine.session.documents().len())||engine.session.active_index()!=Some(source){return Err(copy_error());}
  let from=&engine.session.documents()[source];let to=&engine.session.documents()[destination];
  if to.active_layer.is_some()||from.active_layer!=Some(snapshot_root)||from.doc.size!=to.doc.size||from.doc.size.width>4096||from.doc.size.height>4096{return Err(copy_error());}
  let a=from.doc.layer(snapshot_root).ok_or_else(copy_error)?;let b=to.doc.layer(original_root).ok_or_else(copy_error)?;
  if !matches!(a.content,LayerContent::Group(_)|LayerContent::Smart(_))||!same_shape(a,b){return Err(copy_error());}
  let(mut aa,mut bb)=(Vec::new(),Vec::new());subtree(a,&mut aa,0)?;subtree(b,&mut bb,0)?;
  if independent{if aa.len()!=1||bb.len()!=1||!matches!(a.content,LayerContent::Smart(_)){return Err("Retain one immutable Smart root for independent contents.".into());}}else{smart_pairs(&from.doc,&to.doc,&aa,&bb)?;}
  if engine.session.smart_links.iter().any(|l|l.parent==from.doc.id||l.parent==to.doc.id||l.child==from.doc.id||l.child==to.doc.id){return Err("Close Smart contents editors before retaining a subtree copy.".into());}
  return COPY_RECEIPT.with(|slot|{let mut slot=slot.borrow_mut();if slot.is_some(){return Err("Finish or cancel the staged subtree copy first.".into());}
   let token=COPY_SEQUENCE.with(|v|{let next=v.get().checked_add(1).ok_or_else(copy_error)?;v.set(next);Ok::<u64,String>(next)})?;
   *slot=Some(CopyReceipt{token,source,destination,snapshot:from.doc.clone(),before:to.doc.clone(),snapshot_root,original_root,checkpoint,context,independent});Ok(json!({"token":token,"members":aa.len()}))
  });
 }
 if name!="bind-subtree-copy"||!p.as_object().is_some_and(|o|o.len()==5&&["action","token","layer","checkpointHash","contextHash"].iter().all(|k|o.contains_key(*k))){return Err(copy_error());}
 let token=p["token"].as_u64().ok_or_else(copy_error)?;let root=LayerId(p["layer"].as_u64().ok_or_else(copy_error)?);
 let checkpoint=hash_tag(&p["checkpointHash"])?;let context=hash_tag(&p["contextHash"])?;
 COPY_RECEIPT.with(|slot|{
  let mut slot=slot.borrow_mut();let receipt=slot.as_ref().ok_or_else(copy_error)?;
  if token!=receipt.token||checkpoint!=receipt.checkpoint||context!=receipt.context||engine.session.active_index()!=Some(receipt.destination)||engine.session.documents().len()!=receipt.source+1{return Err(copy_error());}
  let from=&engine.session.documents()[receipt.source];let to=&engine.session.documents()[receipt.destination];
  if !Arc::ptr_eq(&from.doc,&receipt.snapshot)||to.active_layer!=Some(root)||receipt.before.layer(root).is_some()||to.history.undo_label()!=Some("Duplicate Layer"){return Err(copy_error());}
  let n=to.history.entries().len();let previous=n.checked_sub(2).and_then(|i|to.history.state(i)).ok_or_else(copy_error)?;
  if !Arc::ptr_eq(&previous,&receipt.before){return Err(copy_error());}
  let a=from.doc.layer(receipt.snapshot_root).ok_or_else(copy_error)?;let b=to.doc.layer(root).ok_or_else(copy_error)?;
  if !same_shape(a,b)||to.doc.layer(receipt.original_root)!=receipt.before.layer(receipt.original_root){return Err(copy_error());}
  let(mut aa,mut bb,mut oo)=(Vec::new(),Vec::new(),Vec::new());subtree(a,&mut aa,0)?;subtree(b,&mut bb,0)?;subtree(receipt.before.layer(receipt.original_root).ok_or_else(copy_error)?,&mut oo,0)?;
  let added:std::collections::BTreeSet<_>=to.doc.walk().into_iter().filter(|(_,_,l)|receipt.before.layer(l.id).is_none()).map(|(_,_,l)|l.id).collect();
  if added.len()!=bb.len()||bb.iter().any(|l|!added.contains(&l.id)){return Err(copy_error());}
  smart_pairs(&from.doc,&to.doc,&aa,&bb)?;
  let targets=if receipt.independent{
   let LayerContent::Smart(copied)=&b.content else{return Err(copy_error());};
   if aa.len()!=1||bb.len()!=1||receipt.before.walk().iter().any(|(_,_,layer)|matches!(&layer.content,LayerContent::Smart(smart) if smart.contents_id==copied.contents_id)){return Err("Restore a fresh independent Smart contents identity.".into());}
   Vec::new()
  }else{smart_pairs(&from.doc,&receipt.before,&aa,&oo)?};
  let links:Vec<_>=aa.iter().zip(&bb).filter_map(|(a,b)|targets.iter().find(|(id,_)|*id==a.id).map(|(_,contents)|(b.id,*contents))).collect();
  let original_root=receipt.original_root;let clipped=a.clipped;
  engine.session.edit(if receipt.independent{"Retain independent Smart contents"}else{"Retain copied Smart contents sharing"},|doc,_|{
   let mut copied=doc.remove(root).ok_or(EngineError::NoLayer(root))?;copied.clipped=clipped;photocraft_engine::layer_place::insert_new(doc,Some(original_root),copied,photocraft_engine::layer_place::Place::Above);
   for (id,contents) in &links{let LayerContent::Smart(smart)=&mut doc.layer_mut(*id).ok_or(EngineError::NoLayer(*id))?.content else{return Err(EngineError::Other(copy_error()));};smart.contents_id=*contents;}Ok(())
  }).map_err(|e|e.to_string())?;
  slot.take();Ok(json!({"layer":root.0,"shared":links.len()}))
 })
}

#[cfg(test)]
mod subtree_copy_tests{
 use super::*;
 use super::tests::seed;
 use photocraft_doc::Group;
 fn setup()->(Headless,LayerId,LayerId,LayerId){
  let(mut engine,smart)=seed();
  engine.session.edit("Owned Smart appearance",|doc,_|{let layer=doc.layer_mut(smart).unwrap();layer.opacity=0.43;layer.locks.all=true;layer.mask=Some(photocraft_doc::LayerMask{density:0.67,linked:false,..photocraft_doc::LayerMask::reveal_all()});Ok(())}).unwrap();
  let group=Layer::new("Mixed",LayerContent::Group(Group{children:vec![engine.session.active().unwrap().doc.layer(smart).unwrap().clone()],expanded:true,artboard:None,frame_stroke:None}));
  let root=group.id;
  engine.session.edit("Owned group",|doc,_|{doc.layers=vec![group];Ok(())}).unwrap();
  engine.session.set_active_layer(None);
  let mut snapshot=(*engine.session.active().unwrap().doc).clone();
  // A captured document has its own identity; retained layer IDs intentionally survive.
  snapshot.id=photocraft_doc::DocId::fresh();
  engine.session.add_document(snapshot,None);engine.session.set_active_layer(Some(root));
  (engine,root,smart,root)
 }
 fn stage(engine:&mut Headless,root:LayerId)->Value{action(engine,&json!({"action":"stage-subtree-copy","source":1,"destination":0,"layer":root.0,"original":root.0,"checkpointHash":"a".repeat(64),"contextHash":"b".repeat(64)})).unwrap()}
 fn bind(engine:&mut Headless,token:&Value,root:LayerId)->Result<Value,String>{action(engine,&json!({"action":"bind-subtree-copy","token":token["token"],"layer":root.0,"checkpointHash":"a".repeat(64),"contextHash":"b".repeat(64)}))}
 fn duplicate(engine:&mut Headless,root:LayerId)->LayerId{
  let result=engine.command_run("layer.copyToDocument",json!({"source":1,"document":0,"layers":[root.0]})).unwrap();
  let _=result;engine.session.active().unwrap().active_layer.unwrap()
 }
 #[test]fn copied_subtree_shares_real_contents_preserves_properties_and_roundtrips(){
  let(mut engine,root,smart,_)=setup();let token=stage(&mut engine,root);let copy=duplicate(&mut engine,root);
  let before=engine.session.active().unwrap().doc.clone();
  let LayerContent::Smart(original)=&before.layer(smart).unwrap().content else{panic!()};
  let copied_smart=before.layer(copy).unwrap().children().unwrap()[0].id;
  let LayerContent::Smart(independent)=&before.layer(copied_smart).unwrap().content else{panic!()};
  assert_ne!(original.contents_id,independent.contents_id);
  assert_eq!(bind(&mut engine,&token,copy).unwrap()["shared"],1);
  let after=engine.session.active().unwrap().doc.clone();
  let mut expected=before.layer(copied_smart).unwrap().clone();
  let LayerContent::Smart(value)=&mut expected.content else{panic!()};value.contents_id=original.contents_id;
  assert_eq!(after.layer(copied_smart).unwrap(),&expected);
  assert_eq!(after.layer(smart),before.layer(smart));
  assert!(engine.session.undo());assert_eq!(engine.session.active().unwrap().doc.layer(copied_smart),before.layer(copied_smart));
  assert!(engine.session.redo());
  // The public memory replacement path updates both instances, proving semantic sharing.
  let bytes=photocraft_format::save_to_bytes(&Document::new("Replacement",photocraft_doc::Size::new(2,2),photocraft_doc::ColorMode::Rgb,photocraft_doc::SampleType::F32),&Default::default()).unwrap();
  let result=photocraft_engine::smart_cmds::replace_contents_bytes(&mut engine.session,smart,"replacement.pcraft",bytes).unwrap();
  assert_eq!(result["instances"].as_array().unwrap().len(),2);
  let doc=&engine.session.active().unwrap().doc;
  let native=photocraft_format::save_to_bytes(doc,&Default::default()).unwrap();
  let reopened=photocraft_format::load_from_bytes(&native).unwrap();
  let LayerContent::Smart(a)=&reopened.layer(smart).unwrap().content else{panic!()};let LayerContent::Smart(b)=&reopened.layer(copied_smart).unwrap().content else{panic!()};assert_eq!(a.contents_id,b.contents_id);
  let psd=photocraft_io::export(doc,"psd",&photocraft_io::ExportOptions{read_linked_files:false,..Default::default()}).unwrap();
  let reopened=photocraft_io::import("copy.psd",&psd.bytes).unwrap().document;
  let smart_ids:Vec<_>=reopened.walk().into_iter().filter_map(|(_,_,l)|if let LayerContent::Smart(s)=&l.content{Some(s.contents_id)}else{None}).collect();
  assert_eq!(smart_ids.len(),2);assert_eq!(smart_ids[0],smart_ids[1]);
  assert!(COPY_RECEIPT.with(|s|s.borrow().is_none()));
 }
 #[test]fn independent_smart_root_restores_frozen_source_without_rebinding_changed_original(){
  let(mut engine,root)=seed();let original=engine.session.active().unwrap().doc.clone();
  action(&mut engine,&json!({"action":"capture-subtree-document","layer":root.0})).unwrap();
  engine.session.set_active(0);engine.session.edit("Synthetic later original contents",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(root).unwrap().content else{unreachable!()};sm.source=SmartSource::Embedded{file_name:"changed.pcraft".into(),bytes:Arc::new(photocraft_format::save_to_bytes(&Document::new("Changed",photocraft_doc::Size::new(2,2),photocraft_doc::ColorMode::Rgb,photocraft_doc::SampleType::F32),&Default::default()).unwrap())};Ok(())}).unwrap();engine.session.set_active_layer(None);engine.session.set_active(1);
  let base=json!({"action":"stage-subtree-copy","source":1,"destination":0,"layer":root.0,"original":root.0,"checkpointHash":"a".repeat(64),"contextHash":"b".repeat(64)});
  assert!(action(&mut engine,&base).is_err());let mut bad=base.clone();bad["source"]=json!(usize::MAX);assert!(action(&mut engine,&bad).is_err());bad=base.clone();bad["destination"]=json!(usize::MAX);assert!(action(&mut engine,&bad).is_err());assert!(COPY_RECEIPT.with(|s|s.borrow().is_none()));
  let mut request=base;request["independent"]=json!(true);let token=action(&mut engine,&request).unwrap();let copy=duplicate(&mut engine,root);let before=engine.session.active().unwrap().doc.clone();assert_eq!(bind(&mut engine,&token,copy).unwrap()["shared"],0);
  let after=&engine.session.active().unwrap().doc;assert_eq!(after.layer(root),before.layer(root));let LayerContent::Smart(a)=&after.layer(root).unwrap().content else{panic!()};let LayerContent::Smart(b)=&after.layer(copy).unwrap().content else{panic!()};let LayerContent::Smart(frozen)=&original.layer(root).unwrap().content else{panic!()};assert_ne!(a.contents_id,b.contents_id);assert_eq!(b.source,frozen.source);assert_ne!(b.source,a.source);assert!(COPY_RECEIPT.with(|s|s.borrow().is_none()));
 }
 #[test]fn reconstructed_contents_normalize_only_bijective_identities_and_keep_every_source_field(){
  let(engine,root)=seed();let doc=engine.session.active().unwrap().doc.clone();
  let LayerContent::Smart(smart)=&doc.layer(root).unwrap().content else{panic!()};
  let bytes=memory_contents(&doc,&smart.source).unwrap();
  let original=photocraft_format::load_from_bytes(&bytes).unwrap();
  let mut changed=original.clone();changed.id=photocraft_doc::DocId::fresh();changed.layers[0].id=LayerId::fresh();
  let encode=|d:&Document|photocraft_format::save_to_bytes(d,&Default::default()).unwrap();
  let a=encode(&original);let b=encode(&changed);assert_ne!(a,b);assert!(matching_contents(&a,&b,&mut(32<<20),0).unwrap());
  changed.layers[0].opacity=0.35;assert!(!matching_contents(&a,&encode(&changed),&mut(32<<20),0).unwrap());
  changed.layers[0].opacity=original.layers[0].opacity;changed.layers[0].mask=Some(photocraft_doc::LayerMask::hide_all());assert!(!matching_contents(&a,&encode(&changed),&mut(32<<20),0).unwrap());
  changed.layers[0].mask=None;changed.layers[0].name.push_str(" changed");assert!(!matching_contents(&a,&encode(&changed),&mut(32<<20),0).unwrap());
  assert!(matching_contents(&a,&b,&mut 0,0).is_err());
  assert!(matching_contents(&a,&b,&mut(32<<20),8).is_err());
  let mut refs=original.clone();refs.variables.defs.push(photocraft_doc::variables::VariableDef{name:"visible".into(),layer:refs.layers[0].id,kind:photocraft_doc::variables::VarKind::Visibility});
  let mut other=refs.clone();other.id=photocraft_doc::DocId::fresh();assert!(matching_contents(&encode(&refs),&encode(&other),&mut(32<<20),0).unwrap_err().contains("cross-layer"));
 }
 #[test]fn reconstructed_nested_smart_sharing_is_bijective(){
  let(engine,root)=seed();let mut a=(*engine.session.active().unwrap().doc).clone();
  let mut second=a.layer(root).unwrap().clone();second.id=LayerId::fresh();a.layers.push(second);
  let mut b=a.clone();b.id=photocraft_doc::DocId::fresh();let fresh=SmartContentsId::fresh();
  for layer in &mut b.layers{layer.id=LayerId::fresh();let LayerContent::Smart(s)=&mut layer.content else{panic!()};s.contents_id=fresh;}
  let encode=|d:&Document|photocraft_format::save_to_bytes(d,&Default::default()).unwrap();let left=encode(&a);
  assert!(matching_contents(&left,&encode(&b),&mut(32<<20),0).unwrap());
  let LayerContent::Smart(s)=&mut b.layers[1].content else{panic!()};s.contents_id=SmartContentsId::fresh();
  assert!(matching_contents(&left,&encode(&b),&mut(32<<20),0).unwrap_err().contains("sharing"));
 }
 #[test]fn smart_root_capture_and_copy_keep_filter_appearance_and_shared_contents(){
  let(mut engine,root)=seed();
  engine.command_run("filter.blur.gaussianBlur",json!({"radius":2})).unwrap();
  let before=engine.session.active().unwrap().doc.clone();
  let capture=action(&mut engine,&json!({"action":"capture-subtree-document","layer":root.0})).unwrap();
  assert_eq!(capture["members"],1);
  assert_eq!(engine.session.active().unwrap().doc.layers[0],*before.layer(root).unwrap());
  engine.session.set_active(0);engine.session.set_active_layer(None);engine.session.set_active(1);
  let token=stage(&mut engine,root);let copy=duplicate(&mut engine,root);
  assert_eq!(bind(&mut engine,&token,copy).unwrap()["shared"],1);
  let doc=&engine.session.active().unwrap().doc;
  let LayerContent::Smart(a)=&doc.layer(root).unwrap().content else{panic!()};
  let LayerContent::Smart(b)=&doc.layer(copy).unwrap().content else{panic!()};
  assert_eq!(a.contents_id,b.contents_id);
  assert_eq!(a.smart_filters,b.smart_filters);
  let bytes=photocraft_format::save_to_bytes(&Document::new("Changed shared source",photocraft_doc::Size::new(2,2),photocraft_doc::ColorMode::Rgb,photocraft_doc::SampleType::F32),&Default::default()).unwrap();
  let changed=photocraft_engine::smart_cmds::replace_contents_bytes(&mut engine.session,root,"changed.pcraft",bytes).unwrap();
  assert_eq!(changed["instances"].as_array().unwrap().len(),2);
  assert!(COPY_RECEIPT.with(|s|s.borrow().is_none()));
 }
 #[test]fn stale_or_malformed_copy_receipts_refuse_without_mutation(){
  let(mut engine,root,_,_)=setup();let token=stage(&mut engine,root);let copy=duplicate(&mut engine,root);
  engine.session.edit("Intervening mutation",|doc,_|{doc.name="Changed".into();Ok(())}).unwrap();
  let before=engine.session.active().unwrap().doc.clone();
  assert!(bind(&mut engine,&token,copy).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  assert!(action(&mut engine,&json!({"action":"cancel-subtree-copy","token":token["token"],"path":"/outside"})).is_err());
  action(&mut engine,&json!({"action":"cancel-subtree-copy","token":token["token"]})).unwrap();
  assert!(bind(&mut engine,&token,copy).is_err());
 }
 #[test]fn stage_rejects_external_or_mismatched_contents_and_extra_authority(){
  let(mut engine,root,smart,_)=setup();
  let before=engine.session.active().unwrap().doc.clone();
  let mut invalid=json!({"action":"stage-subtree-copy","source":1,"destination":0,"layer":root.0,"original":root.0,"checkpointHash":"a".repeat(64),"contextHash":"b".repeat(64),"path":"/outside"});
  assert!(action(&mut engine,&invalid).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  invalid.as_object_mut().unwrap().remove("path");invalid["destination"]=json!(1);assert!(action(&mut engine,&invalid).is_err());
  engine.session.edit("Owned external checkpoint",|doc,_|{let LayerContent::Smart(s)=&mut doc.layer_mut(smart).unwrap().content else{panic!()};s.source=SmartSource::Linked{path:"/never/read".into()};Ok(())}).unwrap();
  invalid["destination"]=json!(0);let before=engine.session.active().unwrap().doc.clone();
  assert!(action(&mut engine,&invalid).unwrap_err().contains("Embed"));assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  assert!(COPY_RECEIPT.with(|s|s.borrow().is_none()));
 }

 #[test]fn captured_subtree_document_keeps_editable_members_and_memory_payloads_only(){
  let(mut engine,root,_,_)=setup();engine.session.set_active(0);engine.session.set_active_layer(Some(root));
  engine.session.edit("Owned unrelated sibling",|doc,_|{doc.layers.push(Layer::new("Unrelated",LayerContent::Raster(photocraft_raster::Surface::new(photocraft_doc::PixelFormat::RGBA32F))));Ok(())}).unwrap();
  let before=engine.session.active().unwrap().doc.clone();let result=action(&mut engine,&json!({"action":"capture-subtree-document","layer":root.0})).unwrap();
  let captured=&engine.session.active().unwrap().doc;assert_eq!(captured.layers.len(),1);assert_eq!(captured.layers[0],*before.layer(root).unwrap());assert_ne!(captured.id,before.id);assert!(Arc::ptr_eq(&before,&engine.session.documents()[0].doc));assert_eq!(result["members"],2);assert_eq!(result["identity"],engine.session.active().unwrap().instance_id.to_string());assert_ne!(engine.session.active().unwrap().instance_id,engine.session.documents()[0].instance_id);
  assert!(action(&mut engine,&json!({"action":"capture-subtree-document","layer":root.0,"path":"/outside"})).is_err());
 }

}

fn capture_subtree_document(engine:&mut Headless,p:&Value)->Result<Value,String>{
 if !p.as_object().is_some_and(|o|o.len()==2&&o.contains_key("layer")){return Err("Capture one selected native group without extra authority.".into());}
 let root=LayerId(p["layer"].as_u64().ok_or_else(copy_error)?);
 let active=engine.session.active().ok_or_else(copy_error)?;
 if active.active_layer!=Some(root)||active.doc.size.width>4096||active.doc.size.height>4096||engine.session.smart_links.iter().any(|l|l.parent==active.doc.id||l.child==active.doc.id){return Err(copy_error());}
 let layer=active.doc.layer(root).ok_or_else(copy_error)?;if !matches!(layer.content,LayerContent::Group(_)|LayerContent::Smart(_)){return Err(copy_error());}
 let mut members=Vec::new();subtree(layer,&mut members,0)?;for member in &members{if let LayerContent::Smart(smart)=&member.content{memory_contents(&active.doc,&smart.source)?;}}
 // Document resources remain attached; unrelated layer trees never enter the checkpoint.
 let mut doc=(*active.doc).clone();doc.id=photocraft_doc::DocId::fresh();doc.name="Retained editable subtree".into();doc.layers=vec![layer.clone()];doc.selection=None;
 let count=members.len();let index=engine.session.add_document(doc,None);engine.session.set_active_layer(Some(root));let identity=engine.session.documents()[index].instance_id.to_string();Ok(json!({"document":index,"identity":identity,"layer":root.0,"members":count}))
}
