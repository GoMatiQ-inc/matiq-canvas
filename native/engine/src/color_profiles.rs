//! RGB profile/depth conversion using the pinned CMS with explicit linear float semantics.
use photocraft_automation::Headless;
use photocraft_cms::{Builtin,ColorSpace,Intent,Profile,Transform,TransformOptions,curve::Curve};
use photocraft_color::{ColorMode,SampleType};
use photocraft_doc::{Document,Layer,LayerContent};
use std::sync::Arc;
use photocraft_raster::Surface;
use serde_json::{Value,json};

pub(crate) fn source_profile(doc:&Document)->Result<Arc<Profile>,String>{
 let profile=match &doc.icc_profile{
  Some(bytes)=>photocraft_engine::color_cmds::profile_from_bytes(bytes).map_err(|e|format!("Restore a valid embedded RGB profile before conversion: {e}"))?,
  None=>Arc::new(Builtin::Srgb.profile().clone())
 };
 if doc.mode!=ColorMode::Rgb||profile.color_space!=ColorSpace::Rgb||!profile.is_matrix_shaper(){return Err("Use an RGB matrix/TRC source profile for this color conversion; preserve the original document.".into());}
 Ok(profile)
}

pub(crate) fn linear(profile:&Profile)->Profile{
 let mut result=profile.clone();result.trc=Some([Curve::Identity,Curve::Identity,Curve::Identity]);
 result.description=format!("{} (linear float)",profile.description);result.with_encoded_bytes()
}

// Mirrors the attributed pinned engine's image_cmds color-surface coverage.
// Masks and saved channels are scalar coverage, so they never receive RGB transfer curves.
fn color_surfaces(layers:&mut[Layer],f:&mut impl FnMut(&mut Surface)){
 for layer in layers{
  if let Some(cache)=&mut layer.fill_cache{f(&mut cache.surface);}
  if let Some(video)=&mut layer.video{for frame in video.frames.iter_mut().chain(video.original_frames.iter_mut().flatten()){f(frame);}}
  match &mut layer.content{
   LayerContent::Raster(surface)=>f(surface),
   LayerContent::Text(text)=>{if let Some(cache)=&mut text.cache{f(cache);}},
   LayerContent::Shape(shape)=>{if let Some(cache)=&mut shape.cache{f(cache);}},
   LayerContent::Smart(smart)=>{if let Some(cache)=&mut smart.cache{f(cache);}},
   LayerContent::Group(group)=>color_surfaces(&mut group.children,f),
   _=>{}
  }
 }
}

fn convert_patterns(patterns: &mut [photocraft_doc::Pattern], source: &Profile, destination: &Profile, depth: SampleType, intent: Intent, bpc: bool) -> Result<(), String> {
 for pattern in patterns {
  let format = pattern.surface.format();
  if format.mode != ColorMode::Rgb { continue; }
  if format.sample == depth && source.to_bytes() == destination.to_bytes() { continue; }
  if !pattern.is_paintable() { return Err("Restore a paintable RGB pattern before converting the document profile.".into()); }
  let from = if format.sample == SampleType::F32 { linear(source) } else { source.clone() };
  let to = if depth == SampleType::F32 { linear(destination) } else { destination.clone() };
  let transform = Transform::new(&from, &to, intent, bpc).map_err(|e| e.to_string())?;
  let target = photocraft_doc::PixelFormat::new(ColorMode::Rgb, depth, format.alpha);
  let mut surface = Surface::new(target);
  for y in (0..pattern.height as i32).step_by(256) {
   for x in (0..pattern.width as i32).step_by(256) {
    let area = photocraft_doc::Rect::new(x, y, (x + 256).min(pattern.width as i32), (y + 256).min(pattern.height as i32));
    let mut pixels = pattern.surface.read_region(area);
    for pixel in pixels.chunks_exact_mut(format.channels()) {
     let input = [pixel[0], pixel[1], pixel[2]];
     transform.eval(&input, &mut pixel[..3]);
     if pixel[..3].iter().any(|v| !v.is_finite()) { return Err("Keep the original: pattern color conversion returned a nonfinite sample.".into()); }
    }
    surface.write_region(area, &pixels);
   }
  }
  pattern.surface = surface;
 }
 Ok(())
}

pub fn convert(engine:&mut Headless,params:&Value)->Result<Value,String>{
 if !params.is_object()||params.as_object().unwrap().keys().any(|k|!matches!(k.as_str(),"profile"|"depth"|"intent"|"bpc")){return Err("Use only RGB profile, depth, intent and black point compensation settings.".into());}
 let builtin=match params["profile"].as_str(){
  Some("srgb")=>Builtin::Srgb,Some("display-p3")=>Builtin::DisplayP3,
  Some("adobe-rgb-compat")=>Builtin::AdobeRgbCompat,Some("prophoto-compat")=>Builtin::ProPhotoCompat,
  _=>return Err("Choose a bundled RGB destination profile.".into())
 };
 let active=engine.session.active().ok_or("Open the RGB document before converting its profile.")?;
 let source=source_profile(&active.doc)?;
 let depth=params.get("depth").map_or(Ok(active.doc.depth.bits()),|v|v.as_u64().and_then(|n|u32::try_from(n).ok()).ok_or("Choose an RGB output depth of 8, 16 or 32 bits."))?;
 if !matches!(depth,8|16|32){return Err("Choose an RGB output depth of 8, 16 or 32 bits.".into());}
 let intent=match params.get("intent"){None=>Intent::RelativeColorimetric,Some(v)=>v.as_str().and_then(Intent::parse).ok_or("Choose a supported RGB rendering intent.")?};
 let bpc=match params.get("bpc"){None=>true,Some(v)=>v.as_bool().ok_or("Choose an explicit black point compensation setting.")?};
 let sample = match depth { 8 => SampleType::U8, 16 => SampleType::U16, _ => SampleType::F32 };
 if active.doc.patterns.iter().all(|p| p.surface.format().mode != ColorMode::Rgb || p.surface.format().sample == sample)&&active.doc.depth.bits()==depth&&active.doc.icc_profile.as_ref().is_some_and(|p|p.as_slice()==builtin.profile().to_bytes().as_slice()){return Ok(json!({"profile":builtin.id(),"depth":depth}));}
 let mut original=(*active.doc).clone();
 convert_patterns(&mut original.patterns, &source, builtin.profile(), sample, intent, bpc)?;
 // Stage on an isolated session so a failed transform never partially edits the open document.
 let mut staged=Headless::new();staged.session.add_document(original,None);
 let was_float=staged.session.active().unwrap().doc.depth==SampleType::F32;
 staged.session.execute("image.mode.bits32",json!({})).map_err(|e|e.to_string())?;
 let dst=builtin.profile();
 staged.session.edit("Convert RGB profile",|doc,_|{
  if was_float{doc.icc_profile=Some(linear(&source).to_bytes());}
  else{color_surfaces(&mut doc.layers,&mut |surface|surface.map_color(photocraft_color::convert::linear_to_srgb));}
  let destination=if depth==32{linear(dst)}else{dst.clone()};
  photocraft_engine::color_cmds::convert_document(doc,&destination,intent,bpc)?;
  doc.icc_profile=Some(dst.to_bytes());
  if depth!=32{color_surfaces(&mut doc.layers,&mut |surface|surface.map_color(photocraft_color::convert::srgb_to_linear));}
  Ok(())
 }).map_err(|e|e.to_string())?;
 if depth!=32{staged.session.execute(&format!("image.mode.bits{depth}"),json!({})).map_err(|e|e.to_string())?;}
 let converted=(*staged.session.active().unwrap().doc).clone();
 engine.session.edit("Convert RGB profile",move |doc,_|{*doc=converted;Ok(())}).map_err(|e|e.to_string())?;
 Ok(json!({"profile":builtin.id(),"depth":depth}))
}


pub(crate) fn swatch_transform(doc:&Document,depth:SampleType)->Result<Arc<Transform>,String>{
 let profile=source_profile(doc)?;let destination=if depth==SampleType::F32{linear(&profile)}else{(*profile).clone()};
 photocraft_cms::cached(Builtin::Srgb.profile(),&destination,TransformOptions::default()).map_err(|e|e.to_string())
}

pub fn swatches(engine:&Headless,params:&Value)->Result<Value,String>{
 if !params.is_object()||params.as_object().unwrap().keys().any(|key|key!="colors"){return Err("Supply only the retained RGB swatch list.".into());}
 let colors=params["colors"].as_array().filter(|a|!a.is_empty()&&a.len()<=4096).ok_or("Prepare one to 4096 RGB swatches per image.")?;
 let doc=&engine.session.active().ok_or("Open the image before preparing RGB swatches.")?.doc;
 let transform=swatch_transform(doc,doc.depth)?;
 let mut converted=Vec::with_capacity(colors.len());let mut encoded=Vec::with_capacity(colors.len());
 for value in colors{
  let value=value.as_str().and_then(|s|s.strip_prefix('#')).filter(|s|matches!(s.len(),6|8)&&s.bytes().all(|c|c.is_ascii_hexdigit())).ok_or("Choose six- or eight-digit hexadecimal RGB swatches.")?;
  let sample=|start|u8::from_str_radix(&value[start..start+2],16).map(|v|f32::from(v)/255.0).map_err(|_|"Restore the hexadecimal RGB swatch.");
  let input=[sample(0)?,sample(2)?,sample(4)?];let mut color=[0.0f32;4];
  transform.eval(&input,&mut color[..3]);for c in &mut color[..3]{if !c.is_finite(){return Err("Keep the image: RGB swatch conversion returned a nonfinite value.".into());}*c=c.clamp(0.0,1.0);}
  color[3]=if value.len()==8{sample(6)?}else{1.0};converted.push(color);
  // Photo Filter decodes its tint with the sRGB curve, including in a float document.
  let mut tint=color;if doc.depth==SampleType::F32{for c in &mut tint[..3]{*c=photocraft_color::convert::linear_to_srgb(*c);}}encoded.push(tint);
 }
 Ok(json!({"colors":converted,"encoded":encoded}))
}


// Keep the established sRGB model path byte-stable; other RGB spaces convert at the tensor boundary.
pub(crate) fn model_input_transform(doc:&Document)->Result<Option<Arc<Transform>>,String>{
 let profile=source_profile(doc)?;
 if profile.to_bytes().as_slice()==Builtin::Srgb.profile().to_bytes().as_slice(){return Ok(None);}
 let source=if doc.depth==SampleType::F32{linear(&profile)}else{(*profile).clone()};
 photocraft_cms::cached(&source,Builtin::Srgb.profile(),TransformOptions::default()).map(Some).map_err(|e|e.to_string())
}
pub(crate) fn model_output_transform(doc:&Document)->Result<Option<Arc<Transform>>,String>{
 let profile=source_profile(doc)?;
 if profile.to_bytes().as_slice()==Builtin::Srgb.profile().to_bytes().as_slice(){return Ok(None);}
 swatch_transform(doc,doc.depth).map(Some)
}

// Only exact bundled profile bytes identify a working-space preset; descriptions are not identity.
pub fn working_profile(engine:&Headless)->Result<Value,String>{
 let active=engine.session.active().ok_or("Open an RGB document before reading its working profile.")?;
 let source=source_profile(&active.doc)?;
 let profile=[Builtin::Srgb,Builtin::DisplayP3,Builtin::AdobeRgbCompat,Builtin::ProPhotoCompat].into_iter().find(|p|p.profile().to_bytes().as_slice()==source.to_bytes().as_slice()).map(|p|p.id());
 Ok(json!({"profile":profile}))
}

// Matrix/TRC round trips can overshoot the SDR endpoints by a few float ulps.
// Leave real out-of-gamut/HDR samples intact for the model's existing rejection path.
pub(crate) fn model_roundoff(rgb:&mut[f32]){
 let epsilon=64.0*f32::EPSILON;
 for value in rgb{if *value>=-epsilon&&*value<=1.0+epsilon{*value=value.clamp(0.0,1.0);}}
}
#[cfg(test)]
mod model_tests{
 use super::*;
 #[test]
 fn converted_sdr_roundoff_does_not_hide_out_of_gamut_or_hdr(){
  let mut near=[-0.000005,1.000005,0.5];model_roundoff(&mut near);assert_eq!(near,[0.,1.,0.5]);
  let mut outside=[-0.0001,1.0001,2.];model_roundoff(&mut outside);assert_eq!(outside,[-0.0001,1.0001,2.]);
 }
}
