//! One explicitly owned, bounded encoded display preview; every control reply stays small.
use base64::Engine as _;
use photocraft_automation::{Headless,security::content_sha256};
use serde_json::{Value,json};
const MAX_BYTES:usize=20<<20;
const CHUNK_BYTES:usize=512<<10;
struct Entry{token:String,bytes:Vec<u8>,next:usize}
#[derive(Default)]
pub struct PreviewTransport{entry:Option<Entry>}
fn token(params:&Value)->Result<&str,String>{
 let token=params["token"].as_str().ok_or("Supply the owned display preview token.")?;
 if token.len()!=36||!token.bytes().enumerate().all(|(i,b)|if [8,13,18,23].contains(&i){b==b'-'}else{b.is_ascii_digit()||(b'a'..=b'f').contains(&b)})||token.as_bytes()[14]!=b'4'||!b"89ab".contains(&token.as_bytes()[19]){
  return Err("Use a fresh UUID4 for the owned display preview.".into());
 }Ok(token)
}
impl PreviewTransport{
 pub fn begin(&mut self,engine:&Headless,params:&Value,renderer:&mut crate::gpu::Renderer)->Result<Value,String>{
  if self.entry.is_some(){return Err("Finish the existing owned display preview before rendering another.".into());}
  let token=token(params)?.to_owned();
  if params.as_object().is_none_or(|p|p.keys().any(|k|k!="token"&&k!="render")){return Err("Supply only a preview token and bounded render settings.".into());}
  let render=&params["render"];
  let side=render.get("maxSide").and_then(Value::as_u64).unwrap_or(2048);
  if !render.is_object()||!(1..=2048).contains(&side)||["jpeg","avif"].iter().any(|k|render.get(k).is_some_and(|v|!v.is_null())){return Err("Use the chunked transport only for PNG display previews up to 2048 pixels per side.".into());}
  let (mut metadata,bytes)=crate::preview::encoded(engine,render,renderer)?;
  if bytes.len()>MAX_BYTES||metadata["mime"]!="image/png"{return Err("Keep the encoded display preview within twenty MiB.".into());}
  metadata["previewToken"]=json!(token);metadata["encodedBytes"]=json!(bytes.len());metadata["sha256"]=json!(content_sha256(&bytes));
  self.entry=Some(Entry{token,bytes,next:0});Ok(metadata)
 }
 pub fn chunk(&mut self,params:&Value)->Result<Value,String>{
  let token=token(params)?;
  let entry=self.entry.as_mut().filter(|e|e.token==token).ok_or("Read only the exact owned display preview.")?;
  let offset=params["offset"].as_u64().and_then(|v|usize::try_from(v).ok()).ok_or("Supply the exact next preview byte offset.")?;
  if offset!=entry.next||offset>=entry.bytes.len(){return Err("Read display preview chunks once, in their original byte order.".into());}
  let end=offset.saturating_add(CHUNK_BYTES).min(entry.bytes.len());
  let result=json!({"offset":offset,"base64":base64::engine::general_purpose::STANDARD.encode(&entry.bytes[offset..end])});
  entry.next=end;Ok(result)
 }
 pub fn finish(&mut self,params:&Value)->Result<Value,String>{
  let token=token(params)?;
  if self.entry.as_ref().is_some_and(|e|e.token!=token){return Err("Preserve the other owned display preview; finish only its exact token.".into());}
  self.entry=None;Ok(json!({"finished":true}))
 }
}
#[cfg(test)]
mod tests{
 use super::*;
 use photocraft_doc::{Document,Size,ColorMode,SampleType,Layer,LayerContent};
 use std::sync::Arc;
 #[test]fn exact_chunked_bytes_and_foreign_token_refusal_preserve_document(){
  let mut engine=Headless::new();let mut doc=Document::new("Preview",Size::new(16,12),ColorMode::Rgb,SampleType::U8);
  let mut layer=Layer::raster("Original",doc.pixel_format());if let LayerContent::Raster(surface)=&mut layer.content{surface.fill_rect(photocraft_geom::Rect::new(0,0,16,12),&[0.3,0.6,0.9,0.375]);}doc.layers.push(layer);engine.session.add_document(doc,None);
  let before=engine.session.active().unwrap().doc.clone();let mut renderer=crate::gpu::Renderer::default();let render=json!({"maxSide":2048,"mode":"cpu"});
  let expected=crate::preview::render(&engine,&render,&mut renderer).unwrap();let mut slot=PreviewTransport::default();
  let owner="12345678-1234-4234-8234-123456789abc";let other="12345678-1234-4234-8234-123456789abd";
  let metadata=slot.begin(&engine,&json!({"token":owner,"render":render}),&mut renderer).unwrap();
  assert!(slot.begin(&engine,&json!({"token":other,"render":render}),&mut renderer).is_err());assert!(slot.finish(&json!({"token":other})).is_err());assert!(slot.chunk(&json!({"token":other,"offset":0})).is_err());assert!(slot.chunk(&json!({"token":owner,"offset":1})).is_err());
  let mut bytes=Vec::new();while bytes.len()<metadata["encodedBytes"].as_u64().unwrap() as usize{let chunk=slot.chunk(&json!({"token":owner,"offset":bytes.len()})).unwrap();let encoded=chunk["base64"].as_str().unwrap();assert!(encoded.len()<=CHUNK_BYTES.div_ceil(3)*4);bytes.extend(base64::engine::general_purpose::STANDARD.decode(encoded).unwrap());}
  assert_eq!(content_sha256(&bytes),metadata["sha256"]);assert_eq!(base64::engine::general_purpose::STANDARD.encode(bytes),expected["base64"]);
  slot.finish(&json!({"token":owner})).unwrap();slot.finish(&json!({"token":owner})).unwrap();assert!(slot.entry.is_none());assert!(slot.begin(&engine,&json!({"token":owner,"render":{"maxSide":2049}}),&mut renderer).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
 }
}
