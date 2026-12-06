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
 if !params.as_object().is_some_and(|o|o.len()==2&&o.contains_key("layer")&&o.contains_key("action")){return Err("Choose a smart-object action and layer without file paths or extra parameters.".into());}
 let id=LayerId(params["layer"].as_u64().ok_or("Choose a retained native smart object.")?);
 let command=match params["action"].as_str(){Some("reset-transform")=>"layer.smartObjects.resetTransform",Some("independent-copy")=>"layer.smartObjects.newSmartObjectViaCopy",Some("embed")=>"layer.smartObjects.convertToEmbedded",_=>return Err("Choose Reset Transform, Independent Copy or Embed Contents.".into())};
 let active=engine.session.active().ok_or("Open the retained photo before editing its smart object.")?;
 if active.active_layer!=Some(id){return Err("Select this smart object before applying its action.".into());}
 if active.doc.size.width>4096||active.doc.size.height>4096{return Err("Keep this smart-object workflow within 4096 pixels per side.".into());}
 let layer=active.doc.layer(id).ok_or("Restore the retained smart object.")?;
 let LayerContent::Smart(smart)=&layer.content else{return Err("Choose an embedded smart object.".into());};
 let embedded=match &smart.source{SmartSource::Embedded{..}=>true,SmartSource::Linked{path}=>photocraft_io::linked::find_linked_file(&active.doc.metadata,path).is_some()};
 if !embedded{return Err("Embed or replace the linked source before using this smart-object action.".into());}
 if command=="layer.smartObjects.resetTransform"{let locks=active.doc.effective_locks(id);if locks.all||locks.position{return Err("Unlock the smart object before resetting its transform.".into());}}
 let previous=engine.session.authorize.ok_or("Restore the native filesystem authorization boundary.")?;
 if BOUND.with(|slot|slot.get().is_some()){return Err("Finish the current scoped smart-object action first.".into());}
 if command=="layer.smartObjects.convertToEmbedded"{
  for(_,_,peer)in active.doc.walk(){if let LayerContent::Smart(other)=&peer.content{if other.contents_id==smart.contents_id{let locks=active.doc.effective_locks(peer.id);if locks.all{return Err("Unlock every shared instance before embedding contents.".into());}}}}
  if matches!(smart.source,SmartSource::Embedded{..}){return Ok(json!({"layer":id.0,"embedded":false}));}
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
 fn seed()->(Headless,LayerId){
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
