use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, Format, Image};
use photocraft_color::{ColorMode, SampleType};
use photocraft_cms::{Builtin,Intent,Transform};
use serde_json::{Value, json};

pub(crate) struct DisplayRgb { transform: Option<Transform>, linear_srgb: bool }
impl DisplayRgb {
    pub(crate) fn new(doc: &photocraft_doc::Document) -> Result<Self, String> {
        let source = crate::color_profiles::source_profile(doc)?;
        let srgb = Builtin::Srgb.profile().to_bytes();
        let is_srgb = source.to_bytes().as_slice() == srgb.as_slice();
        let transform = if is_srgb { None } else {
            let source = if doc.depth == SampleType::F32 { crate::color_profiles::linear(&source) } else { (*source).clone() };
            Some(Transform::new(&source, Builtin::Srgb.profile(), Intent::RelativeColorimetric, true).map_err(|e| e.to_string())?)
        };
        Ok(Self { transform, linear_srgb: is_srgb && doc.depth == SampleType::F32 })
    }
    fn soft_proof(doc:&photocraft_doc::Document)->Result<Self,String>{
        let source=crate::color_profiles::source_profile(doc)?;
        let source=if doc.depth==SampleType::F32{crate::color_profiles::linear(&source)}else{(*source).clone()};
        let transform=Transform::proof(&source,Builtin::CoatedCmyk.profile(),Builtin::Srgb.profile(),Intent::RelativeColorimetric,true,false).map_err(|e|e.to_string())?;
        Ok(Self{transform:Some(transform),linear_srgb:false})
    }
    pub(crate) fn apply(&self, buffer: &mut photocraft_compose::Buffer) {
        if self.linear_srgb {
            for pixel in &mut buffer.px { for value in &mut pixel[..3] { *value = photocraft_color::convert::linear_to_srgb(value.max(0.0)); } }
        } else if let Some(transform) = &self.transform {
            for pixel in &mut buffer.px { let original = *pixel; transform.eval(&original[..3], &mut pixel[..3]); }
        }
    }
}

/// Convert document RGB to display sRGB before raster encoding; float samples are linear.
pub(crate) fn encoded(engine: &Headless, params: &Value, renderer: &mut crate::gpu::Renderer) -> Result<(Value,Vec<u8>), String> {
    photocraft_raster::spill::owned_health()?;
    let side = params.get("maxSide").and_then(Value::as_u64).unwrap_or(2048);
    if !(1..=4096).contains(&side) { return Err("Choose a native preview side from 1 to 4096 pixels.".into()); }
    let matte=match params.get("matte"){None|Some(Value::Null)=>false,Some(Value::String(value)) if value=="white"=>true,_=>return Err("Choose a white matte or preserve alpha for native rendering.".into())};
    let jpeg=match params.get("jpeg"){
        None|Some(Value::Null)=>None,
        Some(value)=>{
            if !matte{return Err("Choose a white matte before JPEG encoding.".into());}
            let quality=value["quality"].as_u64().filter(|q|(1..=100).contains(q)).ok_or("Choose JPEG quality from 1 to 100.")? as u8;
            let progressive=match value.get("progressive"){None=>false,Some(Value::Bool(v))=>*v,_=>return Err("Choose a boolean progressive JPEG option.".into())};
            let max_bytes=match value.get("maxBytes"){None|Some(Value::Null)=>None,Some(v)=>Some(v.as_u64().filter(|n|(1..=67_108_864).contains(n)).ok_or("Choose a JPEG byte budget from 1 to 64 MiB.")? as usize)};
            Some((quality,progressive,max_bytes))
        }
    };
    let avif=match params.get("avif"){
        None|Some(Value::Null)=>None,
        Some(value)=>{
            if jpeg.is_some(){return Err("Choose one native raster encoder per export.".into());}
            let quality=value["quality"].as_u64().filter(|q|(1..=100).contains(q)).ok_or("Choose AVIF quality from 1 to 100.")? as u8;
            let max_bytes=match value.get("maxBytes"){None|Some(Value::Null)=>None,Some(v)=>Some(v.as_u64().filter(|n|(1..=67_108_864).contains(n)).ok_or("Choose an AVIF byte budget from 1 to 64 MiB.")? as usize)};
            Some((quality,max_bytes))
        }
    };
    let active = engine.session.active().ok_or("Open an image before rendering.")?;
    crate::lens_depth::validate(engine)?;
    let doc = &active.doc;
    // An isolated opaque backdrop preserves the compositor's glyph and layer blending.
    let matte_doc=matte.then(||{let mut copy=(**doc).clone();copy.layers.insert(0,photocraft_doc::Layer::new("Raster white matte",photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Solid(photocraft_color::Color::rgb(1.,1.,1.)))));copy});
    let doc=matte_doc.as_ref().unwrap_or(doc);

    if doc.mode != ColorMode::Rgb { return Err("Convert the image to an RGB working space before previewing.".into()); }
    let proof=match params.get("proof"){None|Some(Value::Null)=>false,Some(Value::Bool(value))=>*value,_=>return Err("Choose an explicit native soft-proof display state.".into())};
    if proof&&(matte||jpeg.is_some()||avif.is_some()){return Err("Soft proof is a display preview. Export the retained working-space image through the ordinary encoder.".into());}
    let display = if proof{DisplayRgb::soft_proof(doc)?}else{DisplayRgb::new(doc)?};
    let srgb = Builtin::Srgb.profile().to_bytes();
    let mode = match params.get("mode") { Some(value) => value.as_str().ok_or("Choose Auto or CPU only in Canvas Rendering settings.")?, None => "cpu" };
    let (mut buffer, rendering) = renderer.composite(doc, side as u32, mode)?;
    display.apply(&mut buffer);
    let image = buffer.to_rgba8();
    let (mime,bytes)=if let Some((quality,progressive,max_bytes))=jpeg{
        if u64::from(image.width)*u64::from(image.height)>16_000_000{return Err("Keep JPEG output within sixteen megapixels.".into());}
        let rgb:Vec<u8>=image.pixels.chunks_exact(4).flat_map(|p|p[..3].iter().copied()).collect();
        let encode=|q|photocraft_codecs::web::encode_jpeg_rgb8(image.width,image.height,&rgb,q,progressive,false,Some(&srgb),None,None,None).map_err(|e|e.to_string());
        ("image/jpeg",fit_raster(quality,max_bytes,"JPEG",encode)?)
    }else if let Some((quality,max_bytes))=avif{
        if u64::from(image.width)*u64::from(image.height)>16_000_000{return Err("Keep AVIF output within sixteen megapixels.".into());}
        let pixels:Vec<ravif::RGBA8>=image.pixels.chunks_exact(4).map(|p|ravif::RGBA8::new(p[0],p[1],p[2],p[3])).collect();
        let encode=|q|ravif::Encoder::new().with_quality(f32::from(q)).with_alpha_quality(100.).with_speed(8).with_bit_depth(ravif::BitDepth::Eight).with_num_threads(Some(2)).encode_rgba(ravif::Img::new(pixels.as_slice(),image.width as usize,image.height as usize)).map(|encoded|encoded.avif_file).map_err(|e|e.to_string());
        ("image/avif",fit_raster(quality,max_bytes,"AVIF",encode)?)
    }else{
        let encoded=Image::from_u8(image.width,image.height,ChannelLayout::Rgba,image.pixels).map_err(|e|e.to_string())?.with_icc(Some(srgb.to_vec()));
        ("image/png",photocraft_codecs::encode(&encoded,Format::Png,&Default::default()).map_err(|e|e.to_string())?)
    };
    let bounds=doc.bounds();
    let geometry=json!({"version":1,"canvasSize":[doc.size.width,doc.size.height],"sourceBounds":[bounds.x0,bounds.y0,bounds.x1,bounds.y1],"previewSize":[image.width,image.height],"scale":[f64::from(image.width)/f64::from(bounds.width()),f64::from(image.height)/f64::from(bounds.height())]});
    let mut result=json!({"mime":mime,"width":image.width,"height":image.height,"previewGeometry":geometry,"profile":"sRGB","progressive":jpeg.map(|(_,progressive,_)|progressive),"rendering":rendering});
    if proof{result["proof"]=json!({"enabled":true,"target":"coated-cmyk","profile":Builtin::CoatedCmyk.profile().description,"intent":"relative","bpc":true,"simulatePaper":false});}
    Ok((result,bytes))
}

pub fn render(engine:&Headless,params:&Value,renderer:&mut crate::gpu::Renderer)->Result<Value,String>{
 let (mut result,bytes)=encoded(engine,params,renderer)?;
 result["base64"]=json!(base64::engine::general_purpose::STANDARD.encode(bytes));Ok(result)
}

fn fit_raster(quality:u8,max_bytes:Option<usize>,format:&str,encode:impl Fn(u8)->Result<Vec<u8>,String>)->Result<Vec<u8>,String>{
    let bytes=encode(quality)?;
    let Some(limit)=max_bytes.filter(|limit|bytes.len()>*limit) else{return Ok(bytes)};
    let(mut lo,mut hi)=(1i16,i16::from(quality)-1);let mut best=None;
    while lo<=hi{let q=(lo+hi)/2;let candidate=encode(q as u8)?;if candidate.len()<=limit{best=Some(candidate);lo=q+1;}else{hi=q-1;}}
    best.ok_or_else(||format!("The {format} cannot fit this byte budget. Increase the budget or reduce output dimensions."))
}


pub fn layer_states(engine: &Headless) -> Result<Value, String> {
    let active = engine.session.active().ok_or("Open an image before inspecting layer locks.")?;
    Ok(json!(active.doc.walk().into_iter().map(|(_, _, layer)| {
        let effective = active.doc.effective_locks(layer.id);
        let bounds = photocraft_engine::transform_cmds::transform_bounds(&active.doc, layer);
        let blend=format!("{:?}",layer.blend);
        json!({"id":layer.id.0, "fillKind":match &layer.content{photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Pattern{..})=>Some("pattern"),photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Gradient{..})=>Some("gradient"),photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Solid(_))=>Some("solid"),_=>None}, "smartContentsId":match &layer.content{photocraft_doc::LayerContent::Smart(sm)=>Some(sm.contents_id.0.to_string()),_=>None}, "blend":format!("{}{}",&blend[..1].to_ascii_lowercase(),&blend[1..]), "bounds":[bounds.x0,bounds.y0,bounds.x1,bounds.y1], "locked":layer.locks.all, "positionLocked":effective.all || effective.position, "pixelsLocked":effective.all || effective.pixels, "mask":layer.mask.as_ref().map(|mask| json!({"enabled":mask.enabled,"linked":mask.linked}))})
    }).collect::<Vec<_>>()))
}

pub fn pattern_fill_info(engine: &Headless, params: &Value) -> Result<Value, String> {
    if !params.is_object() || params.as_object().unwrap().keys().any(|k| k != "layer") { return Err("Read one retained Pattern Fill layer.".into()); }
    let id = params["layer"].as_u64().map(photocraft_doc::LayerId).ok_or("Choose an exact Pattern Fill layer identity.")?;
    let doc = &engine.session.active().ok_or("Open the source before reading pattern placement.")?.doc;
    let layer = doc.layer(id).ok_or("Restore the retained Pattern Fill layer.")?;
    let photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Pattern { name, id, scale, angle, link, phase }) = &layer.content else { return Err("Choose a retained Pattern Fill source.".into()); };
    if name.len() > 1024 || id.len() > 1024 { return Err("Preserve the source: this pattern metadata exceeds the editing limits.".into()); }
    Ok(json!({"name":layer.name,"patternFill":true,"fill":{"pattern":name,"id":id,"scale":scale*100.0,"angle":angle,"link":link,"phase":[phase.0,phase.1]},"stroke":null}))
}

#[cfg(test)]
mod profile_tests {
 use super::*;
 use photocraft_doc::{Document,Layer,LayerContent,PixelFormat,Size};
 use photocraft_raster::Surface;
 use photocraft_geom::Rect;
 #[test]
 fn float_rgb_profile_conversion_matches_linear_primaries(){
  let mut engine=Headless::new();
  let mut doc=Document::new("Linear color reference",Size::new(2,2),ColorMode::Rgb,SampleType::F32);
  doc.icc_profile=Some(Builtin::Srgb.profile().to_bytes());
  let mut pixels=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));
  pixels.fill_rect(Rect::new(0,0,2,2),&[0.25,0.5,0.75,0.5]);
  let layer=Layer::new("Reference patch",LayerContent::Raster(pixels));let id=layer.id;doc.layers.push(layer);
  engine.session.add_document(doc,None);engine.session.set_active_layer(Some(id));
  crate::color_profiles::convert(&mut engine,&json!({"profile":"display-p3","intent":"relative","bpc":false})).unwrap();
  let surface=engine.session.active().unwrap().doc.layer(id).unwrap().surface().unwrap();
  // D65 sRGB/Display-P3 primary matrices, multiplied independently in linear light.
  // Numeric reference: https://www.w3.org/TR/css-color-4/#color-conversion-code
  let expected=[0.2943845,0.4917015,0.7233593,0.5];
  for (channel,reference) in expected.into_iter().enumerate(){
   let actual=surface.sample_channel(0,0,channel);
   assert!((actual-reference).abs()<0.002,"channel {channel}: expected linear {reference}, got {actual}");
  }
 }
 #[test]
 fn rgb_profile_depths_preserve_linear_reference_alpha_and_saved_channels(){
  for source_depth in [SampleType::U8,SampleType::U16,SampleType::F32]{for output_depth in [8,16,32]{
   let mut engine=Headless::new();let mut doc=Document::new("Depth reference",Size::new(2,2),ColorMode::Rgb,source_depth);
   doc.icc_profile=Some(Builtin::Srgb.profile().to_bytes());
   let input=[0.25f32,0.5,0.75].map(|v|if source_depth==SampleType::F32{v}else{photocraft_color::convert::linear_to_srgb(v)});
   let mut pixels=Surface::new(PixelFormat::new(ColorMode::Rgb,source_depth,true));pixels.fill_rect(Rect::new(0,0,2,2),&[input[0],input[1],input[2],0.5]);
   let actual_input=[0,1,2].map(|c|{let v=pixels.sample_channel(0,0,c);if source_depth==SampleType::F32{v}else{photocraft_color::convert::srgb_to_linear(v)}});
   let expected=[0.822462*actual_input[0]+0.177538*actual_input[1],0.0331942*actual_input[0]+0.9668058*actual_input[1],0.0170826*actual_input[0]+0.0723974*actual_input[1]+0.91052*actual_input[2]];
   let layer=Layer::new("Patch",LayerContent::Raster(pixels));let id=layer.id;doc.layers.push(layer);
   let mut fill=Layer::new("Editable fill",LayerContent::Fill(photocraft_doc::Fill::Solid(photocraft_color::Color::rgb(input[0],input[1],input[2]))));fill.visible=false;let fill_id=fill.id;doc.layers.push(fill);

   let mut alpha=Surface::new(PixelFormat::new(ColorMode::Grayscale,source_depth,false));alpha.fill_rect(Rect::new(0,0,2,2),&[0.25]);doc.channels.push(photocraft_doc::AlphaChannel::new("Saved coverage",alpha));
   doc.quick_mask=Some(photocraft_doc::AlphaChannel::new("Quick Mask",doc.channels[0].surface.clone()));
   engine.session.add_document(doc,None);engine.session.set_active_layer(Some(id));
   crate::color_profiles::convert(&mut engine,&json!({"profile":"display-p3","depth":output_depth,"bpc":false})).unwrap();
   let doc=&engine.session.active().unwrap().doc;let surface=doc.layer(id).unwrap().surface().unwrap();
   for (channel,reference) in expected.into_iter().enumerate(){let v=surface.sample_channel(0,0,channel);let actual=if output_depth==32{v}else{photocraft_color::convert::srgb_to_linear(v)};assert!((actual-reference).abs()<0.005,"{source_depth:?} to {output_depth}, channel {channel}: {actual} vs {reference}");}
   if let LayerContent::Fill(photocraft_doc::Fill::Solid(color))=&doc.layer(fill_id).unwrap().content{for (channel,reference) in expected.into_iter().enumerate(){let v=color.c[channel];let actual=if output_depth==32{v}else{photocraft_color::convert::srgb_to_linear(v)};assert!((actual-reference).abs()<0.005,"Editable fill color must follow its raster peer.");}}else{panic!("Keep the fill editable.");}
   assert!((doc.quick_mask.as_ref().unwrap().surface.sample_channel(0,0,0)-0.25).abs()<0.005);
   assert!((surface.sample_channel(0,0,3)-0.5).abs()<0.005);assert!((doc.channels[0].surface.sample_channel(0,0,0)-0.25).abs()<0.005);
   let mut renderer=crate::gpu::Renderer::default();let rendered=render(&engine,&json!({"maxSide":2}),&mut renderer).unwrap();assert_eq!(rendered["profile"],"sRGB");
   let bytes=base64::engine::general_purpose::STANDARD.decode(rendered["base64"].as_str().unwrap()).unwrap();let displayed=photocraft_codecs::decode(&bytes).unwrap().to_rgba8();
   for (channel,value) in actual_input.into_iter().enumerate(){let expected=(photocraft_color::convert::linear_to_srgb(value)*255.0).round() as i16;assert!((i16::from(displayed[channel])-expected).abs()<=2,"Convert profile samples to sRGB before quantizing the preview.");}

  }}
 }

 #[test]
 fn invalid_rgb_profile_requests_and_tags_leave_the_document_unchanged(){
  let mut engine=Headless::new();let doc=Document::new("Retained source",Size::new(2,2),ColorMode::Rgb,SampleType::F32);engine.session.add_document(doc,None);
  for params in [json!({"profile":"../private.icc"}),json!({"profile":"srgb","depth":12}),json!({"profile":"srgb","intent":"unknown"}),json!({"profile":"srgb","bpc":"true"}),json!({"profile":"srgb","path":"ignored"})]{
   let before=engine.session.active().unwrap().doc.clone();assert!(crate::color_profiles::convert(&mut engine,&params).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  }
  engine.session.edit("Malformed embedded profile",|doc,_|{doc.icc_profile=Some(std::sync::Arc::new(vec![0,1,2,3]));Ok(())}).unwrap();let before=engine.session.active().unwrap().doc.clone();
  assert!(crate::color_profiles::convert(&mut engine,&json!({"profile":"srgb"})).is_err());assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
  assert!(render(&engine,&json!({}),&mut crate::gpu::Renderer::default()).is_err());
 }

 #[test]
 fn layer_states_preserve_exact_shared_contents_ids_without_editing(){
  let mut engine=Headless::new();let mut doc=Document::new("Shared identity",Size::new(2,2),ColorMode::Rgb,SampleType::F32);
  let mut pixels=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));pixels.fill_rect(Rect::new(0,0,2,2),&[0.25,0.5,0.75,1.]);let layer=Layer::new("Contents",LayerContent::Raster(pixels));let id=layer.id;doc.layers.push(layer);engine.session.add_document(doc,None);
  let created=engine.session.execute("layer.smartObjects.convertToSmartObject",json!({"layer":id.0})).unwrap();let id=photocraft_doc::LayerId(created["layer"].as_u64().unwrap());
  engine.session.edit("Exact shared identity",|doc,_|{let LayerContent::Smart(sm)=&mut doc.layer_mut(id).unwrap().content else{panic!("Restore the synthetic smart object.");};sm.contents_id=photocraft_doc::SmartContentsId(u64::MAX);Ok(())}).unwrap();
  let before=engine.session.active().unwrap().doc.clone();let states=layer_states(&engine).unwrap();let item=states.as_array().unwrap().iter().find(|item|item["id"].as_u64()==Some(id.0)).unwrap();
  assert_eq!(item["smartContentsId"].as_str(),Some("18446744073709551615"));assert!(std::sync::Arc::ptr_eq(&before,&engine.session.active().unwrap().doc),"Shared identity inspection must not edit the original document.");
 }

}


pub fn solid_fill_info(engine: &Headless, params: &Value) -> Result<Value, String> {
    if !params.is_object() || params.as_object().unwrap().keys().any(|k| k != "layer") { return Err("Read one retained Solid Color Fill layer.".into()); }
    let id=params["layer"].as_u64().map(photocraft_doc::LayerId).ok_or("Choose an exact Solid Color Fill identity.")?;
    let doc=&engine.session.active().ok_or("Open the Fill source.")?.doc;
    let layer=doc.layer(id).ok_or("Restore the retained Fill source.")?;
    let photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Solid(color))=&layer.content else { return Err("Choose a Solid Color Fill source.".into()); };
    let rgb=color.to_rgb();let channel=|v:f32| (v.clamp(0.0,1.0)*255.0).round() as u8;
    Ok(json!({"color":color,"hex":format!("#{:02x}{:02x}{:02x}{:02x}",channel(rgb[0]),channel(rgb[1]),channel(rgb[2]),channel(color.alpha))}))
}


/// Bake only the owned Design job's Photo source before changing its worker's text gamma.
pub fn freeze_photo_source(engine: &mut Headless, params: &Value) -> Result<Value,String> {
    if !params.is_null() && !params.as_object().is_some_and(|p| p.is_empty()) { return Err("Prepare the owned Photo export source without options or paths.".into()); }
    let doc=&engine.session.active().ok_or("Open the temporary Photo source before preparing it.")?.doc;
    if doc.mode!=ColorMode::Rgb { return Err("Prepare the temporary Photo source as RGB first.".into()); }
    if photocraft_raster::spill::owned_configured(){
        photocraft_raster::spill::owned_health()?;
        crate::import_admission::owned_geometry(doc.bounds().width(),doc.bounds().height())?;
    }else if doc.bounds().width()>4096 || doc.bounds().height()>4096 { return Err("Prepare Photo export sources up to 4096 pixels per side; larger sources require tiled processing.".into()); }
    let profile=crate::color_profiles::source_profile(doc)?;
    let srgb=Builtin::Srgb.profile();let is_srgb=profile.to_bytes()==srgb.to_bytes();
    let input=if doc.depth==SampleType::F32 { crate::color_profiles::linear(&profile) } else { (*profile).clone() };
    let target=crate::color_profiles::linear(&srgb);
    let transform=if is_srgb { None } else { Some(Transform::new(&input,&target,Intent::RelativeColorimetric,true).map_err(|e|e.to_string())?) };
    let encoded=doc.depth!=SampleType::F32;
    let mut surface=photocraft_doc::Surface::new(photocraft_color::PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));
    photocraft_compose::render_bands(doc,doc.bounds(),0,|mut band|{
        for pixel in &mut band.px {
            let rgb=[pixel[0],pixel[1],pixel[2]];
            if let Some(transform)=&transform { transform.eval(&rgb,&mut pixel[..3]); }
            else if encoded { for c in &mut pixel[..3] { *c=photocraft_color::convert::srgb_to_linear(*c); } }
            if pixel.iter().any(|v| !v.is_finite()) { return Err("Keep the source: Photo export compositing returned nonfinite samples.".to_string()); }
        }
        let data=band.px.iter().flat_map(|p|p.iter().copied()).collect::<Vec<_>>();surface.write_region(band.rect,&data);Ok(())
    })?;
    surface.prune();
    let icc=srgb.to_bytes();
    engine.session.edit("Prepare Photo export source",move |doc,active|{
        let layer=photocraft_doc::Layer::new("Photo render source",photocraft_doc::LayerContent::Raster(surface));
        let id=layer.id;doc.layers=vec![layer];doc.depth=SampleType::F32;doc.icc_profile=Some(icc);*active=Some(id);Ok(json!({"layer":id.0}))
    }).map_err(|e|e.to_string())
}
