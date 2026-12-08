use base64::Engine as _;
use photocraft_algo::Image;
use photocraft_geom::Rect;
use serde_json::{Value,json};
use std::sync::Arc;
pub const KEY:&str="__canvasLensDepth";
const MAX_PIXELS:usize=1_048_576;
pub fn encode(image:&Image)->Result<Value,String>{
 let w=image.rect.width() as usize;let h=image.rect.height() as usize;
 if image.ch!=1||w==0||h==0||w>4096||h>4096||w.checked_mul(h).is_none_or(|n|n>MAX_PIXELS)||image.data.len()!=w*h{return Err("Use Lens Blur depth snapshots up to one megapixel and 4096 pixels per side.".into());}
 let mut bytes=Vec::with_capacity(w*h*4);
 for &v in &image.data {if !v.is_finite()||!(0.0..=1.0).contains(&v){return Err("Restore finite depth samples between zero and one.".into());}bytes.extend_from_slice(&v.to_le_bytes());}
 Ok(json!({"version":1,"rect":[image.rect.x0,image.rect.y0,w,h],"f32le":base64::engine::general_purpose::STANDARD.encode(bytes)}))
}
pub fn decode(params:&Value)->Option<Arc<Image>>{
 let value=params.get(KEY)?;if value["version"].as_u64()?!=1{return None;}
 let rect=value["rect"].as_array()?;if rect.len()!=4{return None;}let x=i32::try_from(rect[0].as_i64()?).ok()?;let y=i32::try_from(rect[1].as_i64()?).ok()?;
 if x.unsigned_abs()>100000||y.unsigned_abs()>100000{return None;}let w=usize::try_from(rect[2].as_u64()?).ok()?;let h=usize::try_from(rect[3].as_u64()?).ok()?;
 let n=w.checked_mul(h)?;if w==0||h==0||w>4096||h>4096||n>MAX_PIXELS{return None;}
 let text=value["f32le"].as_str()?;if text.len()>(MAX_PIXELS*4).div_ceil(3)*4{return None;}
 let bytes=base64::engine::general_purpose::STANDARD.decode(text).ok()?;if bytes.len()!=n*4||base64::engine::general_purpose::STANDARD.encode(&bytes)!=text{return None;}
 let mut data=Vec::with_capacity(n);for b in bytes.chunks_exact(4){let v=f32::from_le_bytes(b.try_into().ok()?);if !v.is_finite()||!(0.0..=1.0).contains(&v){return None;}data.push(v);}
 Some(Arc::new(Image{rect:Rect::new(x,y,x.checked_add(w as i32)?,y.checked_add(h as i32)?),ch:1,data}))
}
pub fn validate(params:&Value)->Result<(),String>{if params.get(KEY).is_some()&&decode(params).is_none(){return Err("Restore the complete bounded Lens Blur depth snapshot before rendering.".into());}Ok(())}
pub fn embed(params:&Value,image:&Image)->Result<Value,String>{let mut params=params.clone();params.as_object_mut().ok_or("Restore Lens Blur parameters.")?.insert(KEY.into(),encode(image)?);Ok(params)}

pub fn validate_stored(params:&Value)->Result<(),String>{if matches!(params["depthMap"].as_str(),Some("channel"|"layerMask"))&&params.get(KEY).is_none(){return Err("Restore the stored Lens Blur depth snapshot before rendering.".into());}validate(params)}
