//! Atomic process-instance guards for closing and restoring temporary native documents.
use photocraft_automation::Headless;
use serde_json::{Value,json};
pub fn request(engine:&mut Headless,params:&Value,activate:bool)->Result<Value,String>{
 let fields=params.as_object().ok_or("Identify the exact owned native document before cleanup.")?;
 if fields.keys().any(|key|!["index","identity","expectedActiveIdentity"].contains(&key.as_str()))||!activate&&fields.contains_key("expectedActiveIdentity"){
  return Err("Use only the owned document index, instance identity and guarded restore focus.".into());
 }
 let index=params["index"].as_u64().and_then(|index|usize::try_from(index).ok()).ok_or("Choose the exact owned native document index.")?;
 let identity=params["identity"].as_str().filter(|identity|!identity.is_empty()&&identity.len()<=20).ok_or("Retain the process-local opening identity before native cleanup.")?;
 let state=engine.session.documents().get(index).ok_or("The owned native document is no longer at this index. Preserve other open documents.")?;
 if state.instance_id.to_string()!=identity{return Err("The native document instance changed. Preserve the replacement and reconcile owned cleanup.".into());}
 if activate{
  let expected=match params.get("expectedActiveIdentity"){
   Some(Value::Null)=>None,
   Some(Value::String(value)) if !value.is_empty()&&value.len()<=20=>Some(value.as_str()),
   _=>return Err("Restore native focus only with its exact observed active instance or null.".into())
  };
  let active=engine.session.active().map(|state|state.instance_id.to_string());
  if active.as_deref()!=expected{return Err("Native focus changed. Preserve the user's active document instead of restoring an older selection.".into());}
  engine.select(index).map_err(|error|error.to_string())
 }else{
  let was_active=engine.session.active_index()==Some(index);
  let mut result=engine.close(Some(index)).map_err(|error|error.to_string())?;
  result["wasActive"]=json!(was_active);Ok(result)
 }
}

#[cfg(test)]
mod tests{
 use super::*;
 use photocraft_doc::{Document,ColorMode,SampleType,Size};
 #[test]
 fn closing_and_reopening_persisted_doc_id_creates_distinct_instances_and_guards_focus(){
  let mut engine=Headless::new();let doc=Document::new("Same persisted identity",Size::new(7,5),ColorMode::Rgb,SampleType::U8);let persisted=doc.id;
  engine.session.add_document(doc.clone(),None);let first=engine.session.active().unwrap().instance_id.to_string();
  let cloned_state=engine.session.active().unwrap().clone();assert_eq!(cloned_state.instance_id.to_string(),first);
  engine.close(Some(0)).unwrap();engine.session.add_document(doc.clone(),None);assert_eq!(engine.session.active().unwrap().doc.id,persisted);
  let second=engine.session.active().unwrap().instance_id.to_string();assert_ne!(second,first);
  let before=engine.session_list();assert!(request(&mut engine,&json!({"index":0,"identity":first}),false).is_err());assert_eq!(engine.session_list(),before);
  engine.session.add_document(Document::new("Foreign focused",Size::new(3,2),ColorMode::Rgb,SampleType::U8),None);
  let foreign=engine.session.active().unwrap().instance_id.to_string();let before=engine.session_list();
  assert!(request(&mut engine,&json!({"index":0,"identity":second,"expectedActiveIdentity":first}),true).is_err());assert_eq!(engine.session_list(),before);
  let result=request(&mut engine,&json!({"index":0,"identity":second}),false).unwrap();assert_eq!(result["wasActive"],false);assert_eq!(engine.session.active().unwrap().instance_id.to_string(),foreign);
  assert!(request(&mut engine,&json!({"index":0,"identity":second}),false).is_err());assert_eq!(engine.session.active().unwrap().instance_id.to_string(),foreign);
  let result=request(&mut engine,&json!({"index":0,"identity":foreign}),false).unwrap();assert_eq!(result["wasActive"],true);assert!(engine.session.documents().is_empty());
 }
}
