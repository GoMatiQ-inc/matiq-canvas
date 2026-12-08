//! Validate immutable scalar coverage without rendering or copying the source RGB image.
use photocraft_automation::Headless;
use photocraft_doc::{ColorMode, LayerContent, SampleType};
use serde_json::{Value,json};
pub fn info(engine:&Headless)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the retained coverage checkpoint.")?.doc;
 let (width,height)=(doc.size.width,doc.size.height);
 let admitted=if photocraft_raster::spill::owned_configured(){
  photocraft_raster::spill::owned_health()?;crate::import_admission::owned_geometry(width,height).is_ok()
 }else{width>0&&height>0&&width<=4096&&height<=4096&&u64::from(width)*u64::from(height)<=16_000_000};
 if !admitted||doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::U8||doc.channels.len()!=1||doc.layers.len()!=1||doc.selection.is_some()||doc.quick_mask.is_some()||!doc.patterns.is_empty(){
  return Err("Restore one Gray8 coverage channel in a blank RGB8 original-size checkpoint.".into());
 }
 let layer=&doc.layers[0];
 let LayerContent::Raster(surface)=&layer.content else{return Err("Keep coverage separate from retained RGB or smart-object image pixels.".into());};
 let format=surface.format();
 if format.mode!=ColorMode::Rgb||format.sample!=SampleType::U8||!format.alpha||surface.tile_count()!=0||surface.default_pixel().iter().any(|v|*v!=0.0)||layer.mask.is_some()||layer.vector_mask.is_some()||layer.frame.is_some()||!layer.psd_blocks.is_empty()||layer.fill_cache.is_some()||layer.effects!=(photocraft_doc::Effects{enabled:true,..Default::default()}){
  return Err("Keep the coverage checkpoint RGB surface empty and transparent, without image content or effects.".into());
 }
 let channel=&doc.channels[0];let format=channel.surface.format();
 if channel.name!="Canvas coverage"||channel.spot.is_some()||format.mode!=ColorMode::Grayscale||format.sample!=SampleType::U8||format.alpha||channel.surface.channels()!=1||channel.surface.default_pixel().iter().any(|value|*value!=0.0)||!doc.bounds().contains_rect(&channel.surface.content_bounds()){
  return Err("Restore exactly the original canvas Gray8 Canvas coverage plane with zero coverage outside its frame.".into());
 }
 Ok(json!({"width":width,"height":height,"depth":8,"channel":0,"name":"Canvas coverage","format":"Gray8","blankRgb":true}))
}

/// Read one original-frame scalar selection byte without rendering source RGB.
pub fn selection_sample(engine:&Headless,params:&Value)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the retained original before sampling its selection.")?.doc;
 if !params.is_object()||params.as_object().unwrap().keys().any(|key|!["x","y"].contains(&key.as_str())){return Err("Sample one original-frame selection pixel using only x and y.".into());}
 let coordinate=|key:&str,max:u32|params[key].as_u64().filter(|value|*value<u64::from(max)).map(|value|value as i32).ok_or("Keep the selection sample inside the retained original canvas.");
 let (x,y)=(coordinate("x",doc.size.width)?,coordinate("y",doc.size.height)?);
 let alpha=doc.selection.as_ref().map_or(0,|selection|(selection.sample_channel(x,y,0).clamp(0.0,1.0)*255.0).round() as u8);
 Ok(json!({"alpha":alpha}))
}

/// A transient display PNG of the scalar channel; never a replacement for retained coverage.
pub fn preview(engine:&Headless,params:&Value)->Result<Value,String>{
 use base64::Engine as _;
 use photocraft_algo::resample::{Resample,resize_surface_in_canvas};
 use photocraft_codecs::{ChannelLayout,EncodeOptions,Image,PngRows};
 use std::{io::{self,Write},time::{Duration,Instant}};
 info(engine)?;
 if !params.is_object()||params.as_object().unwrap().keys().any(|key|key!="maxSide"){return Err("Request only a bounded scalar coverage preview size.".into());}
 let side=params.get("maxSide").map(|v|v.as_u64().filter(|n|*n>0&&*n<=2048).ok_or("Keep coverage previews within 2048 pixels per side.")).transpose()?.unwrap_or(2048) as u32;
 let doc=&engine.session.active().ok_or("Open retained coverage before previewing.")?.doc;
 let (w,h)=(doc.size.width,doc.size.height);let scale=(f64::from(side)/f64::from(w.max(h))).min(1.0);
 let (width,height)=((f64::from(w)*scale).round().max(1.0) as u32,(f64::from(h)*scale).round().max(1.0) as u32);
 // The pinned resampler reads at most 64 MiB per source window; retain only a Gray8 output.
 let _budget=photocraft_raster::memory::try_reserve_operation(96*1024*1024).map_err(|e|e.to_string())?;
 let deadline=Instant::now()+Duration::from_secs(110);
 let source=&doc.channels[0].surface;
 let plane=if width==w&&height==h{source.clone()}else{resize_surface_in_canvas(source,f64::from(width)/f64::from(w),f64::from(height)/f64::from(h),Resample::Bilinear,doc.bounds())};
 struct Bounded(Vec<u8>);
 impl Write for Bounded{
  fn write(&mut self,data:&[u8])->io::Result<usize>{if data.len()>(24*1024*1024usize).saturating_sub(self.0.len()){return Err(io::Error::other("Keep transient coverage PNG bytes within 24 MiB."));}self.0.extend_from_slice(data);Ok(data.len())}
  fn flush(&mut self)->io::Result<()>{Ok(())}
 }
 let mut bytes=Bounded(Vec::new());
 let first=Image::from_u8(width,1,ChannelLayout::Rgba,vec![0;width as usize*4]).map_err(|e|e.to_string())?;
 let mut png=PngRows::new(&mut bytes,&first,height,&EncodeOptions::default()).map_err(|e|e.to_string())?;
 for y in 0..height{
  if Instant::now()>=deadline{return Err("Coverage preview exceeded its finite display budget. Keep the retained coverage and retry.".into());}
  let mut row=vec![0;width as usize*4];
  for x in 0..width{let alpha=(plane.sample_channel(x as i32,y as i32,0)*255.0).round() as u8;row[x as usize*4..x as usize*4+4].copy_from_slice(&[255,255,255,alpha]);}
  png.push(&Image::from_u8(width,1,ChannelLayout::Rgba,row).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
 }
 png.finish().map_err(|e|e.to_string())?;
 Ok(json!({"width":width,"height":height,"mime":"image/png","base64":base64::engine::general_purpose::STANDARD.encode(bytes.0)}))
}

#[cfg(test)]
mod tests{
 use super::*;
 use photocraft_doc::{Document,Layer,AlphaChannel,PixelFormat,Size};
 use photocraft_geom::Rect;
 use photocraft_raster::Surface;
 fn engine(default:f32,white:bool)->Headless{
  let mut doc=Document::new("Coverage invariant",Size::new(8,6),ColorMode::Rgb,SampleType::U8);
  doc.layers.push(Layer::raster("Empty RGB",doc.pixel_format()));
  let mut plane=Surface::with_default(PixelFormat::new(ColorMode::Grayscale,SampleType::U8,false),&[default]);
  if white{plane.fill_rect(Rect::new(0,0,8,6),&[1.0]);}
  doc.channels.push(AlphaChannel::new("Canvas coverage",plane));
  let mut engine=Headless::new();engine.session.add_document(doc,None);engine
 }
 #[test]
 fn large_scalar_frame_requires_owned_scratch_and_keeps_legacy_validation(){
  let mut engine=engine(0.0,false);engine.session.edit("Set sparse source frame",|doc,_|{doc.size=Size::new(6000,4000);Ok(())}).unwrap();
  let before=engine.session.active().unwrap().doc.clone();assert!(info(&engine).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  engine.session.edit("Restore legacy source frame",|doc,_|{doc.size=Size::new(8,6);Ok(())}).unwrap();assert_eq!(info(&engine).unwrap()["format"],"Gray8");
 }
 #[cfg(unix)]
 #[test]
 fn owned_scalar_frame_preserves_exact_corner_alpha_and_rejects_oversized_or_nonblank_planes(){
  use photocraft_automation::{AuthorizedWorkspace,SourceStageIdentity};
  use std::{fs,os::unix::fs::MetadataExt};
  let root=std::env::temp_dir().join(format!("canvas-owned-coverage-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();let stage=root.join("stage");fs::create_dir(&stage).unwrap();let file=stage.join("tiles.scratch");drop(fs::OpenOptions::new().write(true).create_new(true).open(&file).unwrap());
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());let startup=photocraft_raster::spill::capture_startup().unwrap();let m=fs::metadata(&file).unwrap();let witness=SourceStageIdentity{dev:m.dev(),ino:m.ino(),mtime_ns:i128::from(m.mtime())*1_000_000_000+i128::from(m.mtime_nsec()),ctime_ns:i128::from(m.ctime())*1_000_000_000+i128::from(m.ctime_nsec())};
   engine.source_workspace().unwrap().configure_precreated_scratch_at_startup(file.to_str().unwrap(),witness,&stage,8<<20,16<<20,&startup).unwrap();
   let mut doc=Document::new("Owned coverage",Size::new(6000,4000),ColorMode::Rgb,SampleType::U8);doc.layers.push(Layer::raster("Empty RGB",doc.pixel_format()));let mut plane=Surface::with_default(PixelFormat::new(ColorMode::Grayscale,SampleType::U8,false),&[0.0]);plane.fill_rect(Rect::new(5999,3999,6000,4000),&[191.0/255.0]);doc.channels.push(AlphaChannel::new("Canvas coverage",plane));engine.session.add_document(doc,None);
   let before=engine.session.active().unwrap().doc.clone();assert_eq!(info(&engine).unwrap()["width"],6000);assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));assert_eq!((before.channels[0].surface.sample_channel(5999,3999,0)*255.).round()as u8,191);assert_eq!(before.channels[0].surface.sample_channel(6000,3999,0),0.0);
   engine.session.edit("Reject oversized frame",|doc,_|{doc.size=Size::new(6001,4000);Ok(())}).unwrap();assert!(info(&engine).is_err());engine.session.edit("Reject RGB pixels",|doc,_|{doc.size=Size::new(6000,4000);if let LayerContent::Raster(surface)=&mut doc.layers[0].content{surface.fill_rect(Rect::new(0,0,1,1),&[1.,0.,0.,1.]);}Ok(())}).unwrap();assert!(info(&engine).is_err());
  }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
 #[test]
 fn full_white_and_empty_planes_keep_zero_outside_the_original_frame(){
  for white in [false,true]{let engine=engine(0.0,white);assert_eq!(info(&engine).unwrap()["blankRgb"],true);let plane=&engine.session.active().unwrap().doc.channels[0].surface;assert_eq!(plane.sample_channel(-1,0,0),0.0);assert_eq!(plane.sample_channel(8,0,0),0.0);assert_eq!(plane.sample_channel(3,2,0),if white{1.0}else{0.0});}
 }
 #[test]
 fn nonzero_default_coverage_is_refused_before_expanded_frame_sampling(){
  for default in [0.5,1.0]{assert!(info(&engine(default,false)).is_err());}
 }
 #[test]
 fn scalar_selection_sampling_preserves_byte_values_without_rgb_rendering(){
  let mut engine=engine(0.0,false);
  let mut selection=Surface::with_default(PixelFormat::new(ColorMode::Grayscale,SampleType::U8,false),&[0.0]);
  for x in 0..8{selection.fill_rect(Rect::new(x,0,x+1,1),&[x as f32/255.0]);}
  engine.session.edit("Set scalar test selection",|doc,_|{doc.selection=Some(selection);Ok(())}).unwrap();
  for x in 0..8{assert_eq!(selection_sample(&engine,&json!({"x":x,"y":0})).unwrap()["alpha"],x);}
  assert_eq!(selection_sample(&engine,&json!({"x":7,"y":5})).unwrap()["alpha"],0);
  for params in [json!({"x":8,"y":0}),json!({"x":0.5,"y":0}),json!({"x":-1,"y":0}),json!({"x":0,"y":0,"other":1})]{assert!(selection_sample(&engine,&params).is_err());}
 }

}
