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

fn convert_metadata_document(mut doc:Document,source:&Profile,destination:&Profile,depth:SampleType,intent:Intent,bpc:bool)->Result<Document,String>{
 let was_float=doc.depth==SampleType::F32;
 if !was_float{photocraft_engine::image_cmds::change_depth(&mut doc,SampleType::F32);}
 if was_float{doc.icc_profile=Some(linear(source).to_bytes());}
 else{color_surfaces(&mut doc.layers,&mut |surface|surface.map_color(photocraft_color::convert::linear_to_srgb));}
 let target=if depth==SampleType::F32{linear(destination)}else{destination.clone()};
 photocraft_engine::color_cmds::convert_document_with_extended_rgb(&mut doc,&target,intent,bpc,depth==SampleType::F32).map_err(|e|e.to_string())?;
 doc.icc_profile=Some(destination.to_bytes());
 if depth!=SampleType::F32{
  color_surfaces(&mut doc.layers,&mut |surface|surface.map_color(photocraft_color::convert::srgb_to_linear));
  photocraft_engine::image_cmds::change_depth(&mut doc,depth);
 }
 Ok(doc)
}

// Keep the exact U8 sample/transfer operations, evaluated once per possible stored value.
fn stage_u8_rgb(surface:&Surface,decode:photocraft_compose::adjust::Transfer)->Surface{
 let format=surface.format();debug_assert!(format.mode==ColorMode::Rgb&&format.sample==SampleType::U8);
 let rgb:[f32;256]=std::array::from_fn(|i|photocraft_color::convert::linear_to_srgb(decode.decode(photocraft_color::read_sample(&[i as u8],SampleType::U8,0))));
 let alpha:[f32;256]=std::array::from_fn(|i|photocraft_color::read_sample(&[i as u8],SampleType::U8,0));
 let mut default=surface.default_pixel();for value in default.iter_mut().take(3){*value=photocraft_color::convert::linear_to_srgb(decode.decode(*value));}
 let mut output=Surface::with_default(format.with_sample(SampleType::F32),&default);
 let mut done=std::collections::HashMap::new();let channels=format.channels();
 for (coordinate,tile) in surface.tiles(){
  let key=Arc::as_ptr(tile);if let Some(mapped)=done.get(&key){output.put_tiles([(*coordinate,Arc::clone(mapped))]);continue;}
  {
   let source=tile.bytes();let mut destination=output.tile_mut(*coordinate).bytes_mut();
   for (i,pixel) in source.chunks_exact(channels).enumerate(){
    for channel in 0..3{photocraft_color::write_sample(&mut destination,SampleType::F32,i*channels+channel,rgb[pixel[channel] as usize]);}
    if format.alpha{photocraft_color::write_sample(&mut destination,SampleType::F32,i*channels+3,alpha[pixel[3] as usize]);}
   }
  }
  done.insert(key,output.tile(*coordinate).unwrap().clone());
 }
 output
}

// Compose the existing surface operations while each distinct tile stays hot.
fn convert_owned_document(mut doc:Document,source:&Profile,destination:&Profile,depth:SampleType,intent:Intent,bpc:bool)->Result<Document,String>{
 let was_float=doc.depth==SampleType::F32;
 let decode=photocraft_compose::adjust::Transfer::for_document(doc.mode,doc.depth);
 let encode=photocraft_compose::adjust::Transfer::for_document(doc.mode,depth);
 let mut originals=Vec::new();
 color_surfaces(&mut doc.layers,&mut |surface|{
  originals.push(surface.clone());
  *surface=Surface::with_default(surface.format(),&surface.default_pixel());
 });
 let original_profile=source_profile(&doc)?;
 let mut converted=convert_metadata_document(doc,source,destination,depth,intent,bpc)?;
 let from=if was_float{
  photocraft_engine::color_cmds::profile_from_bytes(&linear(source).to_bytes()).map_err(|e|e.to_string())?
 }else{original_profile};
 let to=if depth==SampleType::F32{linear(destination)}else{destination.clone()};
 let transform=Transform::new(&from,&to,intent,bpc).map_err(|e|e.to_string())?;
 let mut originals=originals.into_iter();let mut failure=None;
 color_surfaces(&mut converted.layers,&mut |surface|{
  if failure.is_some(){return;}
  let Some(original)=originals.next() else{failure=Some("Restore the same color-surface traversal before publishing conversion.".to_string());return;};
  let target=surface.format();let mut output=Surface::with_default(target,&surface.default_pixel());
  let mut distinct=Vec::new();let mut positions=Vec::new();let mut slots=std::collections::HashMap::new();
  for (coordinate,tile) in original.tiles(){
   let index=*slots.entry(Arc::as_ptr(tile)).or_insert_with(||{let index=distinct.len();distinct.push(tile.clone());index});
   positions.push((*coordinate,index));
  }
  let mut results=Vec::with_capacity(distinct.len());let generation=photocraft_raster::spill::read_error_generation();
  for batch in distinct.chunks(32){
   if photocraft_raster::spill::paused(){failure=Some("Restore the bounded scratch volume before continuing color conversion.".to_string());return;}
   let mut current=Surface::with_default(original.format(),&original.default_pixel());
   current.put_tiles(batch.iter().enumerate().map(|(i,tile)|(photocraft_geom::TileCoord::new(i as i32,0),tile.clone())));
   if !was_float{
    if current.format().mode==ColorMode::Rgb&&current.format().sample==SampleType::U8{
     current=stage_u8_rgb(&current,decode);
    }else{
     current=current.convert(current.format().with_sample(SampleType::F32));
     current.map_color(|v|decode.decode(v));
     current.map_color(photocraft_color::convert::linear_to_srgb);
    }
   }
   current=photocraft_engine::color_cmds::convert_surface(&current,ColorMode::Rgb,photocraft_doc::PixelFormat::new(ColorMode::Rgb,SampleType::F32,current.format().alpha),&transform);
   if depth!=SampleType::F32{
    current.map_color(photocraft_color::convert::srgb_to_linear);
    current.map_color(|v|encode.encode(v).clamp(0.0,1.0));
    current=current.convert(target);
   }
   if let Err(error)=original.scratch_health().and_then(|_|photocraft_raster::spill::check_since(generation)){failure=Some(error);return;}
   for i in 0..batch.len(){
    let Some(tile)=current.tile(photocraft_geom::TileCoord::new(i as i32,0)) else{failure=Some("Retain every staged color tile before publishing conversion.".to_string());return;};
    results.push(tile.clone());
   }
  }
  output.put_tiles(positions.into_iter().map(|(coordinate,index)|(coordinate,results[index].clone())));
  *surface=output;
 });
 if let Some(error)=failure{return Err(error);}
 if originals.next().is_some(){return Err("Retain every original color surface while staging conversion.".into());}
 converted.scratch_health()?;Ok(converted)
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
 let same_space=source.to_bytes().as_slice()==builtin.profile().to_bytes().as_slice();
 let patterns_ready=active.doc.patterns.iter().all(|p|p.surface.format().mode!=ColorMode::Rgb||p.surface.format().sample==sample);
 if same_space&&active.doc.depth.bits()==depth{
  if patterns_ready&&active.doc.icc_profile.is_some(){return Ok(json!({"profile":builtin.id(),"depth":depth}));}
  // An untagged RGB source already means sRGB. Tagging it must not transform or clip colors.
  let mut tagged=(*active.doc).clone();convert_patterns(&mut tagged.patterns,&source,builtin.profile(),sample,intent,bpc)?;tagged.icc_profile=Some(builtin.profile().to_bytes());
  engine.session.edit("Assign RGB profile",move|doc,_|{*doc=tagged;Ok(())}).map_err(|e|e.to_string())?;
  return Ok(json!({"profile":builtin.id(),"depth":depth}));
 }
 let mut original=(*active.doc).clone();
 convert_patterns(&mut original.patterns, &source, builtin.profile(), sample, intent, bpc)?;
 // Stage on an isolated document; intermediate conversion surfaces need no undo snapshots.
 let converted=convert_owned_document(original,&source,builtin.profile(),sample,intent,bpc)?;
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

#[cfg(test)]
mod retained_paint_tests {
 use super::*;
 use photocraft_doc::{Size,Color,Fill,GradientStyle,LayerId,text_styles::CharacterStyleDef};
 fn fixture()->(Headless,u64) {
  let mut engine=Headless::new();engine.session.add_document(Document::new("Native color",Size::new(160,60),ColorMode::Rgb,SampleType::F32),None);
  let id=engine.command_run("type.create",json!({"text":"Native color","font":"Inter","size":20,"box":[0,0,160,60],"color":[1.6,-0.3,0.8,0.43]})).unwrap()["layer"].as_u64().unwrap();
  let paint=Fill::Gradient {stops:vec![(0.,Color::rgba(1.3,-0.2,0.1234567,0.46)),(1.,Color::rgba(-0.17,1.4,0.71,0.91))],angle:37.3,scale:1.37,style:GradientStyle::Linear,reverse:false,opacity_stops:vec![(0.,0.12),(1.,0.92)],midpoints:vec![0.27],offset:(0.13,-0.21),dither:false,align:true};
  engine.command_run("type.setStyle",json!({"layer":id,"gradient":paint})).unwrap();
  engine.session.edit("Retain named paint",|doc,_|{doc.text_styles.character.push(CharacterStyleDef{id:1,name:"Native palette".into(),attrs:json!({"color":Color::rgba(1.6,-0.3,0.8,0.43),"gradient":paint}).as_object().unwrap().clone()});Ok(())}).unwrap();
  (engine,id)
 }
 fn read(engine:&mut Headless,id:u64)->Value {engine.command_run("type.info",json!({"layer":id})).unwrap()}
 #[test]
 fn assumed_srgb_assignment_preserves_native_paint_bits_and_repeated_conversion_is_noop() {
  let (mut engine,id)=fixture();let before=read(&mut engine,id);let styles=engine.session.active().unwrap().doc.text_styles.clone();
  assert!(engine.session.active().unwrap().doc.icc_profile.is_none());
  convert(&mut engine,&json!({"profile":"srgb","depth":32})).unwrap();
  assert_eq!(read(&mut engine,id)["runs"],before["runs"]);assert_eq!(engine.session.active().unwrap().doc.text_styles,styles);
  assert!(engine.session.active().unwrap().doc.icc_profile.is_some());let snapshot=engine.session.active().unwrap().doc.clone();
  convert(&mut engine,&json!({"profile":"srgb","depth":32})).unwrap();assert!(Arc::ptr_eq(&snapshot,&engine.session.active().unwrap().doc));
 }
 #[test]
 fn equivalent_profile_assignment_still_converts_retained_pattern_depth() {
  let(mut engine,id)=fixture();let before=read(&mut engine,id);
  let area=photocraft_doc::Rect::new(0,0,1,1);
  let mut surface=Surface::new(photocraft_doc::PixelFormat::new(ColorMode::Rgb,SampleType::U8,true));
  surface.write_region(area,&[0.5,0.25,0.75,0.6]);let original=surface.read_region(area);
  let pattern=photocraft_doc::Pattern::new("Retained tile",surface,1,1);let identity=pattern.id.clone();
  engine.session.edit("Retain tile",|doc,_|{doc.patterns.push(pattern);Ok(())}).unwrap();
  convert(&mut engine,&json!({"profile":"srgb","depth":32})).unwrap();
  let doc=&engine.session.active().unwrap().doc;let tile=&doc.patterns[0];
  assert_eq!(tile.id,identity);assert_eq!(tile.surface.format().sample,SampleType::F32);
  let pixels=tile.surface.read_region(area);
  for(c,input)in pixels[..3].iter().zip(&original[..3]){assert!((c-photocraft_color::convert::srgb_to_linear(*input)).abs()<1e-5);}
  assert_eq!(pixels[3],original[3]);assert_eq!(read(&mut engine,id)["runs"],before["runs"]);
 }
 #[test]
 fn float_profile_conversion_keeps_extended_run_and_named_style_colors() {
  let (mut engine,id)=fixture();let original=engine.session.active().unwrap().doc.clone();
  let source=linear(Builtin::Srgb.profile());let destination=linear(Builtin::DisplayP3.profile());let transform=Transform::new(&source,&destination,Intent::RelativeColorimetric,true).unwrap();
  let mut expected=[0.;3];transform.eval(&[1.6,-0.3,0.8],&mut expected);assert!(expected.iter().any(|c|*c<0.)&&expected.iter().any(|c|*c>1.));
  convert(&mut engine,&json!({"profile":"display-p3","depth":32})).unwrap();
  let doc=&engine.session.active().unwrap().doc;let LayerContent::Text(text)=&doc.layer(LayerId(id)).unwrap().content else {panic!()};
  for (c,expected)in text.runs[0].style.color.c[..3].iter().zip(expected){assert!((c-expected).abs()<1e-6);}
  let LayerContent::Text(old)=&original.layer(LayerId(id)).unwrap().content else {panic!()};
  let (Some(Fill::Gradient{stops:a,..}),Some(Fill::Gradient{stops:b,..}))=(&old.runs[0].style.gradient,&text.runs[0].style.gradient)else {panic!()};
  for ((_,a),(_,b))in a.iter().zip(b){let mut expected=[0.;3];transform.eval(&a.c[..3],&mut expected);for(c,e)in b.c[..3].iter().zip(expected){assert!((c-e).abs()<1e-6);}assert_eq!(a.alpha,b.alpha);}
  let named=&doc.text_styles.character[0].attrs;assert_eq!(named["color"],serde_json::to_value(text.runs[0].style.color).unwrap());assert_eq!(named["gradient"],serde_json::to_value(&text.runs[0].style.gradient).unwrap());
 }
 #[test]
 fn integer_destination_keeps_the_bounded_paint_policy() {
  let(mut engine,id)=fixture();convert(&mut engine,&json!({"profile":"srgb","depth":16})).unwrap();
  let doc=&engine.session.active().unwrap().doc;assert_eq!(doc.depth,SampleType::U16);let LayerContent::Text(text)=&doc.layer(LayerId(id)).unwrap().content else {panic!()};
  assert!(text.runs[0].style.color.c.iter().all(|c|(0.0..=1.0).contains(c)));
  let Some(Fill::Gradient{stops,..})=&text.runs[0].style.gradient else {panic!()};assert!(stops.iter().all(|(_,c)|c.c.iter().all(|c|(0.0..=1.0).contains(c))));
 }
}


// Sample through the pinned engine's document-depth, alpha-weighted averaging.
// Display conversion is separate: never clip or encode the retained working sample.
pub fn sample_color(engine:&mut Headless,params:&Value)->Result<Value,String>{
 if !params.is_object()||params.as_object().unwrap().keys().any(|key|!matches!(key.as_str(),"x"|"y"|"size"|"sampleLayer")){return Err("Choose only a sampling point, size and layer source.".into());}
 let value=engine.command_run("document.sampleColor",params.clone()).map_err(|e|e.to_string())?;
 let rgba:[f32;4]=serde_json::from_value(value).map_err(|_|"Restore four finite native color sample channels.")?;
 if rgba.iter().any(|v|!v.is_finite()){return Err("Preserve the image: native color sampling returned nonfinite channels.".into());}
 let doc=&engine.session.active().ok_or("Open a photo before sampling its color.")?.doc;
 let profile=source_profile(doc)?;let mut srgb=rgba;
 if let Some(transform)=model_input_transform(doc)?{transform.eval(&rgba[..3],&mut srgb[..3]);}
 else if doc.depth==SampleType::F32{for v in &mut srgb[..3]{*v=photocraft_color::convert::linear_to_srgb(*v);}}
 if srgb.iter().any(|v|!v.is_finite()){return Err("Preserve the native sample: display color conversion returned nonfinite channels.".into());}
 for v in &mut srgb{*v=v.clamp(0.0,1.0);}
 let depth=match doc.depth{SampleType::U8=>8,SampleType::U16=>16,SampleType::F32=>32};
 Ok(json!({"rgba":rgba,"srgb":srgb,"profile":profile.description,"depth":depth}))
}

#[cfg(test)]
mod sample_color_tests{
 use super::*;
 use photocraft_doc::{Size,PixelFormat};
 use photocraft_geom::Rect;
 #[test]
 fn sample_keeps_signed_float_values_and_document_identity(){
  let mut engine=Headless::new();let mut doc=Document::new("Sample original",Size::new(3,3),ColorMode::Rgb,SampleType::F32);
  let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));
  surface.write_region(Rect::new(0,0,3,3),&[1.4,-0.2,0.1,0.5].repeat(9));let layer=Layer::new("Original",LayerContent::Raster(surface));doc.layers.push(layer);engine.session.add_document(doc,None);
  let before=engine.session.active().unwrap().doc.clone();
  let raw=engine.command_run("document.sampleColor",json!({"x":1,"y":1,"size":3})).unwrap();
  let sampled=sample_color(&mut engine,&json!({"x":1,"y":1,"size":3,"sampleLayer":"all"})).unwrap();
  assert_eq!(sampled["rgba"],raw);assert!(sampled["rgba"][0].as_f64().unwrap()>1.0);assert!(sampled["rgba"][1].as_f64().unwrap()<0.0);
  assert_eq!(sampled["srgb"][0],1.0);assert_eq!(sampled["srgb"][1],0.0);assert_eq!(sampled["depth"],32);
  assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  assert!(sample_color(&mut engine,&json!({"x":1,"y":1,"size":2})).is_err());assert!(sample_color(&mut engine,&json!({"x":1,"y":1,"path":"unrelated"})).is_err());
  assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
 }
}

#[cfg(test)]
mod owned_conversion_tests{
 use super::*;
 use photocraft_doc::{Size,PixelFormat};
 use photocraft_geom::Rect;
 #[test]
 fn u8_lookup_matches_actual_staging_for_every_default_sample_alpha_and_shared_signed_tiles(){
  let decode=photocraft_compose::adjust::Transfer::for_document(ColorMode::Rgb,SampleType::U8);
  let expected=|surface:&Surface|{let mut result=surface.convert(surface.format().with_sample(SampleType::F32));result.map_color(|v|decode.decode(v));result.map_color(photocraft_color::convert::linear_to_srgb);result};
  for alpha in [false,true]{
   let format=PixelFormat::new(ColorMode::Rgb,SampleType::U8,alpha);
   for sample in 0..256{
    let value=sample as f32/255.0;let default=if alpha{vec![value,1.0-value,value,value]}else{vec![value,1.0-value,value]};
    let surface=Surface::with_default(format,&default);assert_eq!(stage_u8_rgb(&surface,decode),expected(&surface));
   }
   let mut surface=Surface::with_default(format,&[0.17,0.42,0.83,0.375]);
   let coordinate=photocraft_geom::TileCoord::new(-2,1);
   {let mut bytes=surface.tile_mut(coordinate).bytes_mut();for (i,value) in bytes.iter_mut().enumerate(){*value=((i*73+i/format.channels())%256) as u8;}}
   let shared=surface.tile(coordinate).unwrap().clone();let other=photocraft_geom::TileCoord::new(3,-1);surface.put_tiles([(other,shared)]);
   let before=surface.clone();let actual=stage_u8_rgb(&surface,decode);let reference=expected(&surface);
   assert_eq!(actual,reference);assert_eq!(surface,before);
   assert!(Arc::ptr_eq(actual.tile(coordinate).unwrap(),actual.tile(other).unwrap()));
  }
 }
 fn legacy(original:Document,source:&Profile,builtin:Builtin,depth:u32,intent:Intent,bpc:bool)->Result<Document,String>{
 let mut staged=Headless::new();staged.session.add_document(original,None);
 let was_float=staged.session.active().unwrap().doc.depth==SampleType::F32;
 staged.session.execute("image.mode.bits32",json!({})).map_err(|e|e.to_string())?;
 let dst=builtin.profile();
 staged.session.edit("Convert RGB profile",|doc,_|{
  if was_float{doc.icc_profile=Some(linear(&source).to_bytes());}
  else{color_surfaces(&mut doc.layers,&mut |surface|surface.map_color(photocraft_color::convert::linear_to_srgb));}
  let destination=if depth==32{linear(dst)}else{dst.clone()};
  photocraft_engine::color_cmds::convert_document_with_extended_rgb(doc,&destination,intent,bpc,depth==32)?;
  doc.icc_profile=Some(dst.to_bytes());
  if depth!=32{color_surfaces(&mut doc.layers,&mut |surface|surface.map_color(photocraft_color::convert::srgb_to_linear));}
  Ok(())
 }).map_err(|e|e.to_string())?;
 if depth!=32{staged.session.execute(&format!("image.mode.bits{depth}"),json!({})).map_err(|e|e.to_string())?;}
 Ok((*staged.session.active().unwrap().doc).clone())

 }
 #[test]
 fn isolated_document_conversion_matches_native_session_staging_without_mutating_source(){
  for source_depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
   for source_profile in [Builtin::Srgb,Builtin::DisplayP3]{
    let mut doc=Document::new("Exact conversion",Size::new(5,3),ColorMode::Rgb,source_depth);
    let format=PixelFormat::new(ColorMode::Rgb,source_depth,true);
    let mut surface=Surface::new(format);
    let pixels=if source_depth==SampleType::F32{[-0.2,0.3,1.4,0.375]}else{[0.12,0.4,0.83,0.375]};
    surface.write_region(Rect::new(0,0,5,3),&pixels.repeat(15));
    doc.layers.push(Layer::new("Fractional alpha",LayerContent::Raster(surface)));
    if source_depth==SampleType::F32{
     let mut cached=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::U8,true));
     cached.fill_rect(Rect::new(1,1,4,3),&[0.35,0.7,0.2,0.375]);
     doc.layers.push(Layer::new("Retained mixed-depth cache",LayerContent::Raster(cached)));
    }
    doc.icc_profile=Some(source_profile.profile().to_bytes());
    let original=doc.clone();
    for destination in [Builtin::Srgb,Builtin::DisplayP3,Builtin::AdobeRgbCompat,Builtin::ProPhotoCompat]{
     for depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
      let expected=legacy(doc.clone(),source_profile.profile(),destination,depth.bits(),Intent::RelativeColorimetric,true).unwrap();
      let actual=convert_owned_document(doc.clone(),source_profile.profile(),destination.profile(),depth,Intent::RelativeColorimetric,true).unwrap();
      assert!(actual==expected,"Keep exact native pixels/profile/alpha/depth for {source_depth:?} to {depth:?}");
      assert!(doc==original,"Never mutate the source while staging");
     }
    }
   }
  }
 }
 #[test]
 fn fused_sparse_defaults_shared_tiles_masks_channels_and_selection_match_native_staging(){
  for source_depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
   let mut doc=Document::new("Sparse scalar and color state",Size::new(7,5),ColorMode::Rgb,source_depth);
   doc.icc_profile=Some(Builtin::DisplayP3.profile().to_bytes());
   let mut surface=Surface::with_default(PixelFormat::new(ColorMode::Rgb,source_depth,true),&[0.17,0.42,0.83,0.375]);
   surface.fill_rect(Rect::new(0,0,256,256),&[0.31,0.18,0.72,0.625]);
   let tile=surface.tile(photocraft_geom::TileCoord::new(0,0)).unwrap().clone();
   surface.put_tiles([(photocraft_geom::TileCoord::new(-2,1),tile.clone()),(photocraft_geom::TileCoord::new(3,-1),tile)]);
   let mut layer=Layer::new("Shared original pixels",LayerContent::Raster(surface));
   let mut mask=photocraft_doc::LayerMask::reveal_all();mask.surface.fill_rect(Rect::new(-3,2,9,11),&[0.37]);mask.density=0.73;mask.feather=1.25;layer.mask=Some(mask);doc.layers.push(layer);
   let mut scalar=Surface::with_default(PixelFormat::GRAY8,&[0.62]);scalar.fill_rect(Rect::new(1,0,4,2),&[0.23]);
   doc.channels.push(photocraft_doc::AlphaChannel::new("Original alpha",scalar.clone()));doc.quick_mask=Some(photocraft_doc::AlphaChannel::new("Original quick mask",scalar.clone()));doc.selection=Some(scalar);
   let original=doc.clone();
   for destination in [Builtin::Srgb,Builtin::ProPhotoCompat]{
    for depth in [SampleType::U8,SampleType::U16,SampleType::F32]{
     let expected=legacy(doc.clone(),Builtin::DisplayP3.profile(),destination,depth.bits(),Intent::RelativeColorimetric,true).unwrap();
     let actual=convert_owned_document(doc.clone(),Builtin::DisplayP3.profile(),destination.profile(),depth,Intent::RelativeColorimetric,true).unwrap();
     assert!(actual==expected,"Keep sparse default pixels, sharing, scalar masks/channels/selection and metadata for {source_depth:?} to {depth:?}");
     assert!(doc==original);
     let LayerContent::Raster(surface)=&actual.layers[0].content else{panic!("Preserve original raster content")};
     assert!(Arc::ptr_eq(surface.tile(photocraft_geom::TileCoord::new(0,0)).unwrap(),surface.tile(photocraft_geom::TileCoord::new(-2,1)).unwrap()));
    }
   }
  }
 }
}
