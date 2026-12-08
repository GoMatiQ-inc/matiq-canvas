use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, Format, Image};
use serde_json::{Value, json};

/// Alpha coverage is a scalar, so preview it without image-profile or gamma conversion.
pub fn preview(engine: &Headless, params: &Value) -> Result<Value, String> {
    let index = params.get("channel").and_then(Value::as_u64).and_then(|i| usize::try_from(i).ok())
        .ok_or("Choose a retained alpha channel index.")?;
    let active = engine.session.active().ok_or("Open a photo before viewing its alpha channels.")?;
    let doc = &active.doc;
    let channel = doc.channels.get(index).ok_or("Choose an existing alpha channel.")?;
    let background=channel.surface.default_pixel().first().copied().unwrap_or(0.0);
    if !background.is_finite(){return Err("Restore finite alpha coverage before previewing this channel.".into());}
    let bounds = doc.bounds();
    let width = bounds.width();
    let height = bounds.height();
    if width == 0 || height == 0 || width > 4096 || height > 4096 || u64::from(width) * u64::from(height) > 16_000_000 {
        return Err("Use alpha previews up to 4096 pixels per side and 16 megapixels.".into());
    }
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let mut coverage = pixels.clone();
    for y in 0..height { for x in 0..width {
        let value = channel.surface.sample_channel(bounds.x0 + x as i32, bounds.y0 + y as i32, 0);
        if !value.is_finite() { return Err("Restore finite alpha coverage before previewing this channel.".into()); }
        let byte = (value.clamp(0.0, 1.0) * 255.0).round() as u8;
        let i = ((y * width + x) * 4) as usize;
        pixels[i..i + 4].copy_from_slice(&[byte, byte, byte, 255]);
        coverage[i..i + 4].copy_from_slice(&[255, 255, 255, byte]);
    }}
    let encode = |data| -> Result<String, String> {
        let image = Image::from_u8(width, height, ChannelLayout::Rgba, data).map_err(|e| e.to_string())?;
        let bytes = photocraft_codecs::encode(&image, Format::Png, &Default::default()).map_err(|e| e.to_string())?;
        Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
    };
    Ok(json!({"background":(background.clamp(0.0,1.0)*255.0).round() as u8,"width":width,"height":height,"mime":"image/png","base64":encode(pixels)?,
        "coverage":format!("data:image/png;base64,{}", encode(coverage)?)}))
}


/// Warp only one retained scalar plane; never route through a selected RGB layer.
pub fn warp(engine: &mut Headless, params: &Value) -> Result<Value, String> {
    use photocraft_algo::{transform::Interp, warp::{Fold, warp_mesh_gray_with}};
    let keys=["channel","rect","style","mesh","bend","hDistort","vDistort","vertical","values","interpolation"];
    if !params.as_object().is_some_and(|p|p.keys().all(|key|keys.contains(&key.as_str()))){return Err("Use only saved-channel warp parameters.".into());}
    let index=params["channel"].as_u64().and_then(|n|usize::try_from(n).ok()).ok_or("Choose a retained alpha channel index.")?;
    let active=engine.session.active().ok_or("Open a photo before warping a channel.")?;
    let doc=&active.doc;
    if doc.selection.is_some(){return Err("Deselect the image selection before warping the whole saved channel.".into());}
    let channel=doc.channels.get(index).ok_or("Choose an existing saved channel.")?;
    let bounds=doc.bounds();
    let rect=[f64::from(bounds.x0),f64::from(bounds.y0),f64::from(bounds.x1),f64::from(bounds.y1)];
    if !params["rect"].as_array().is_some_and(|values|values.len()==4&&values.iter().zip(rect).all(|(value,expected)|value.as_f64()==Some(expected))){return Err("Use the full original channel canvas as the warp rectangle.".into());}
    for key in ["bend","hDistort","vDistort"]{if let Some(v)=params.get(key){if !v.as_f64().is_some_and(|v|v.is_finite()&&(-100.0..=100.0).contains(&v)){return Err(format!("Set channel warp {key} between -100 and 100."));}}}
    if params.get("vertical").is_some_and(|v|!v.is_boolean()){return Err("Choose an explicit channel warp orientation.".into());}
    if let Some(mesh)=params.get("mesh"){
        let knots=|key:&str|mesh[key].as_array().is_some_and(|v|v.len()==2&&v[0].as_f64()==Some(0.0)&&v[1].as_f64()==Some(1.0));
        if !knots("us")||!knots("vs")||mesh["points"].as_array().is_none_or(|p|p.len()!=16){return Err("Keep sixteen saved-channel mesh points in one patch.".into());}
    }else if params["style"]=="custom"{return Err("Retain the sixteen custom channel warp points.".into());}
    let interpolation=match params["interpolation"].as_str().unwrap_or("nearest"){"nearest"=>Interp::Nearest,"bilinear"=>Interp::Bilinear,"bicubic"=>Interp::Bicubic,_=>return Err("Choose nearest, bilinear or bicubic channel interpolation.".into())};
    let warp=photocraft_engine::warp_cmds::warp_from_params("canvas.alphaWarp",params,rect).map_err(|e|e.to_string())?;
    let mesh=warp.to_mesh(1,1);
    let mut out=[f64::INFINITY,f64::INFINITY,f64::NEG_INFINITY,f64::NEG_INFINITY];
    for point in &mesh.points{
        if point.iter().any(|v|!v.is_finite()||v.abs()>100000.0){return Err("Keep channel warp points finite and within 100000 pixels.".into());}
        out=[out[0].min(point[0]),out[1].min(point[1]),out[2].max(point[0]),out[3].max(point[1])];
    }
    let surface=&channel.surface;if surface.channels()!=1{return Err("Restore a single scalar saved-channel plane before warping.".into());}let source=surface.content_bounds();
    if !source.is_empty()&&!bounds.contains_rect(&source){return Err("Restore channel coverage inside the original canvas before mesh warping; off-canvas coverage remains retained.".into());}
    let size=|w:f64,h:f64|->Result<u64,String>{
        if w<0.0||h<0.0||w>4096.0||h>4096.0||w*h>4_194_304.0{return Err("Use channel warp source and output regions up to four megapixels and 4096 pixels per side.".into());}
        Ok((w*h) as u64)
    };
    let source_pixels=size(f64::from(source.width()),f64::from(source.height()))?;
    let output_pixels=size((out[2].ceil()-out[0].floor()+4.0).max(0.0),(out[3].ceil()-out[1].floor()+4.0).max(0.0))?;
    let bytes=(source_pixels+output_pixels).saturating_mul(64);
    if bytes>256*1024*1024{return Err("Reduce channel warp dimensions to fit its 256 MiB working budget.".into());}
    let _memory=photocraft_raster::memory::try_reserve_operation(bytes).map_err(|e|e.to_string())?;
    if surface.default_pixel().iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return Err("Use saved-channel coverage from zero to one before mesh warping; signed or extended values remain retained.".into());}
    for y in source.y0..source.y1{for x in source.x0..source.x1{if {let v=surface.sample_channel(x,y,0);!v.is_finite()||!(0.0..=1.0).contains(&v)}{return Err("Use saved-channel coverage from zero to one before mesh warping; signed or extended values remain retained.".into());}}}
    if warp.is_identity()||source.is_empty(){return Ok(json!({"channel":index,"changed":false}));}
    let moved=warp_mesh_gray_with(surface,&|x,y|warp.map(x,y),Fold::IN_PLACE,interpolation);
    engine.session.edit("Warp saved channel",move |doc,_|{
        doc.channels.get_mut(index).ok_or_else(||photocraft_engine::EngineError::Other("Restore the saved-channel target.".into()))?.surface=moved;
        Ok(())
    }).map_err(|e|e.to_string())?;
    Ok(json!({"channel":index,"changed":true}))
}


/// Deform one saved scalar channel with the existing Puppet solver and mask sampler.
pub fn puppet(engine:&mut Headless,params:&Value)->Result<Value,String>{
    use photocraft_algo::{puppet::{deform,render_mask,ITERATIONS},transform::Interp};
    let keys=["channel","rect","pins","mode","density","expansion","interpolation"];
    if !params.as_object().is_some_and(|p|p.keys().all(|key|keys.contains(&key.as_str()))){return Err("Use only saved-channel Puppet Warp parameters.".into());}
    let index=params["channel"].as_u64().and_then(|v|usize::try_from(v).ok()).ok_or("Choose a saved alpha channel index.")?;
    let doc=&engine.session.active().ok_or("Open a photo before warping a channel.")?.doc;
    if doc.selection.is_some(){return Err("Deselect the image selection before warping the whole saved channel.".into());}
    let channel=doc.channels.get(index).ok_or("Choose an existing saved channel.")?;
    let bounds=doc.bounds();let rect=[f64::from(bounds.x0),f64::from(bounds.y0),f64::from(bounds.x1),f64::from(bounds.y1)];
    if !params["rect"].as_array().is_some_and(|v|v.len()==4&&v.iter().zip(rect).all(|(v,n)|v.as_f64()==Some(n))){return Err("Use the full original channel canvas for Puppet Warp pins.".into());}
    for key in ["mode","density","interpolation"]{if params.get(key).is_some_and(|v|!v.is_string()){return Err(format!("Choose a listed channel Puppet {key}."));}}
    if params.get("expansion").is_some_and(|v|!v.as_f64().is_some_and(|v|v.is_finite()&&(-200.0..=200.0).contains(&v))){return Err("Set channel mesh expansion between -200 and 200 pixels.".into());}
    let warp=photocraft_engine::distort_cmds::puppet_params("canvas.alphaPuppet",params).map_err(|e|e.to_string())?;
    if warp.pins.is_empty()||warp.pins.len()>64||warp.pins.iter().any(|p|p.src.iter().chain(&p.dst).any(|v|v.abs()>100000.0)||p.rotate.is_some_and(|v|v.abs()>180.0)||!(-1000..=1000).contains(&p.depth)){return Err("Keep 1–64 channel pins within 100000 pixels, rotation within 180 degrees and depth within 1000.".into());}
    let interpolation=match params["interpolation"].as_str().unwrap_or("nearest"){"nearest"=>Interp::Nearest,"bilinear"=>Interp::Bilinear,"bicubic"=>Interp::Bicubic,_=>return Err("Choose nearest, bilinear or bicubic channel interpolation.".into())};
    let size=|w:f64,h:f64|->Result<u64,String>{if w<=0.0||h<=0.0||w>4096.0||h>4096.0||w*h>4_194_304.0{return Err("Keep channel Puppet Warp regions within four megapixels and 4096 pixels per side.".into());}Ok((w*h) as u64)};
    let source_pixels=size(f64::from(bounds.width()),f64::from(bounds.height()))?;
    let surface=&channel.surface;let source=surface.content_bounds();
    if surface.channels()!=1{return Err("Restore a single scalar saved-channel plane.".into());}
    if !source.is_empty()&&!bounds.contains_rect(&source){return Err("Restore channel coverage inside the original canvas before Puppet Warp; off-canvas coverage remains retained.".into());}
    let valid=|v:f32|v.is_finite()&&(0.0..=1.0).contains(&v);
    if surface.default_pixel().iter().any(|v|!valid(*v)){return Err("Use channel coverage from zero to one before Puppet Warp; signed or extended values remain retained.".into());}
    for y in source.y0..source.y1{for x in source.x0..source.x1{if !valid(surface.sample_channel(x,y,0)){return Err("Use channel coverage from zero to one before Puppet Warp; signed or extended values remain retained.".into());}}}
    if warp.is_identity()||source.is_empty(){return Ok(json!({"channel":index,"changed":false}));}
    let source_bytes=source_pixels.saturating_mul(64)+32*1024*1024;
    if source_bytes>256*1024*1024{return Err("Reduce channel Puppet Warp dimensions to fit its 256 MiB working budget.".into());}
    let _source_memory=photocraft_raster::memory::try_reserve_operation(source_bytes).map_err(|e|e.to_string())?;
    let (solver,vertices,order)=deform(surface,bounds,&warp,ITERATIONS);
    if solver.mesh.tris.is_empty(){return Err("Reduce negative expansion to retain a nonempty channel Puppet mesh.".into());}
    let mut out=[f64::INFINITY,f64::INFINITY,f64::NEG_INFINITY,f64::NEG_INFINITY];
    for point in solver.mesh.verts.iter().chain(&vertices){if point.iter().any(|v|!v.is_finite()||v.abs()>100000.0){return Err("Reduce the Puppet pin offsets to retain finite bounded output.".into());}out=[out[0].min(point[0]),out[1].min(point[1]),out[2].max(point[0]),out[3].max(point[1])];}
    let output_pixels=size(out[2].ceil()-out[0].floor()+4.0,out[3].ceil()-out[1].floor()+4.0)?;
    let output_bytes=output_pixels.saturating_mul(64);if source_bytes+output_bytes>256*1024*1024{return Err("Reduce channel Puppet Warp dimensions to fit its 256 MiB working budget.".into());}
    let _output_memory=photocraft_raster::memory::try_reserve_operation(output_bytes).map_err(|e|e.to_string())?;
    let moved=render_mask(surface,&solver.mesh,&vertices,&order,interpolation);
    engine.session.edit("Puppet Warp saved channel",move |doc,_|{doc.channels.get_mut(index).ok_or_else(||photocraft_engine::EngineError::Other("Restore the saved-channel target.".into()))?.surface=moved;Ok(())}).map_err(|e|e.to_string())?;
    Ok(json!({"channel":index,"changed":true}))
}

/// Shift one stored RGB component within the original canvas, leaving alpha and masks intact.
pub fn move_component(engine:&mut Headless,params:&Value)->Result<Value,String>{
    use photocraft_doc::{ColorMode,LayerContent,LayerId};
    if !params.as_object().is_some_and(|p|p.keys().all(|k|["layer","component","dx","dy"].contains(&k.as_str()))){return Err("Use only a raster target, RGB component and whole-pixel offsets.".into());}
    let id=LayerId(params["layer"].as_u64().ok_or("Choose the original raster target.")?);
    let component=params["component"].as_u64().filter(|n|*n<3).ok_or("Choose Red, Green or Blue.")? as usize;
    let offset=|key:&str|params[key].as_i64().filter(|n|(-100000..=100000).contains(n)).map(|n|n as i32).ok_or("Use whole-pixel component movement within 100000 pixels.");
    let (dx,dy)=(offset("dx")?,offset("dy")?);
    let doc=&engine.session.active().ok_or("Open a photo before moving a component.")?.doc;
    if doc.selection.is_some(){return Err("Deselect the image selection before moving the whole component.".into());}
    let locks=doc.effective_locks(id);if locks.all||locks.pixels||locks.position{return Err("Unlock the raster target before moving its component.".into());}
    let layer=doc.layer(id).ok_or("Restore the original raster target.")?;
    let LayerContent::Raster(source)=&layer.content else{return Err("Component nudges currently require the original raster; keep smart, text and shape layers retained.".into());};
    if source.format().mode!=ColorMode::Rgb{return Err("Choose RGB color before moving Red, Green or Blue.".into());}
    let bounds=doc.bounds();let pixels=u64::from(bounds.width())*u64::from(bounds.height());
    if bounds.width()>4096||bounds.height()>4096||pixels>4_194_304{return Err("Use component nudges within four megapixels and 4096 pixels per side.".into());}
    if dx==0&&dy==0{return Ok(json!({"layer":id.0,"changed":false}));}
    let channels=source.channels();let _working=photocraft_raster::memory::try_reserve_operation(pixels*channels as u64*4*3).map_err(|e|e.to_string())?;
    let mut data=source.read_region(bounds);
    for y in bounds.y0..bounds.y1{for x in bounds.x0..bounds.x1{
        let (sx,sy)=(x-dx,y-dy);
        let value=if sx>=bounds.x0&&sx<bounds.x1&&sy>=bounds.y0&&sy<bounds.y1{source.sample_channel(sx,sy,component)}else{0.0};
        if !value.is_finite(){return Err("Restore finite component samples before moving; the source remains retained.".into());}
        let i=((y-bounds.y0) as usize*bounds.width() as usize+(x-bounds.x0) as usize)*channels+component;if !data[i].is_finite(){return Err("Restore finite component samples before moving; the source remains retained.".into());}data[i]=value;
    }}
    let mut moved=source.clone();moved.try_write_region(bounds,&data).map_err(|e|e.to_string())?;moved.prune();
    engine.session.edit("Move RGB component",move |doc,_|{
        doc.layer_mut(id).ok_or(photocraft_engine::EngineError::NoLayer(id))?.content=LayerContent::Raster(moved);Ok(())
    }).map_err(|e|e.to_string())?;
    Ok(json!({"layer":id.0,"changed":true}))
}


#[cfg(test)]
mod tests{
 use super::*;
 use photocraft_doc::{Document,Size,ColorMode,SampleType,PixelFormat};
 use photocraft_raster::Surface;
 fn engine(value:f32)->Headless{
  let mut engine=Headless::new();engine.session.add_document(Document::new("Channel default",Size::new(2,2),ColorMode::Rgb,SampleType::F32),None);
  engine.command_run("channel.new",json!({"name":"Coverage","fill":"black"})).unwrap();
  engine.session.edit("Owned scalar default",|doc,_|{doc.channels[0].surface=Surface::with_default(PixelFormat::new(ColorMode::Grayscale,SampleType::F32,false),&[value]);Ok(())}).unwrap();engine
 }
 fn puppet_engine(default:f32)->Headless{
  let mut e=Headless::new();e.session.add_document(Document::new("Puppet coverage",Size::new(64,48),ColorMode::Rgb,SampleType::F32),None);
  e.command_run("channel.new",json!({"name":"Coverage","fill":"black"})).unwrap();
  e.session.edit("Synthetic scalar coverage",|doc,_|{doc.channels[0].surface=Surface::with_default(PixelFormat::new(ColorMode::Grayscale,SampleType::F32,false),&[default]);doc.channels[0].surface.fill_rect(photocraft_doc::Rect::new(8,8,16,16),&[0.75]);doc.channels.push(doc.channels[0].clone());Ok(())}).unwrap();e
 }
 fn puppet_move(dx:f64)->Value{json!({"channel":0,"rect":[0,0,64,48],"pins":[{"src":[12,12],"dst":[12.0+dx,12.0],"rotate":null,"depth":0}],"mode":"rigid","density":"fewer","expansion":0,"interpolation":"nearest"})}
 #[test]fn channel_puppet_preserves_scalar_background_neighbors_and_undo(){
  for default in [0.0,0.5,1.0]{let mut e=puppet_engine(default);let before=preview(&e,&json!({"channel":0})).unwrap();
   assert_eq!(puppet(&mut e,&puppet_move(10.0)).unwrap()["changed"],true);let doc=&e.session.active().unwrap().doc;
   assert_eq!(doc.channels[0].surface.default_pixel()[0],default);assert_eq!(doc.channels[0].surface.sample_channel(20,12,0),0.75);assert_eq!(doc.channels[0].surface.sample_channel(10,10,0),default);assert_eq!(preview(&e,&json!({"channel":1})).unwrap(),before);
   e.command_run("edit.undo",json!({})).unwrap();assert_eq!(preview(&e,&json!({"channel":0})).unwrap(),before);
  }
 }
 #[test]fn invalid_channel_puppet_refuses_before_mutation(){
  let mut e=puppet_engine(0.5);let before=preview(&e,&json!({"channel":0})).unwrap();
  let mut unknown=puppet_move(10.0);unknown["layer"]=json!(1);let mut rect=puppet_move(10.0);rect["rect"]=json!([0,0,32,24]);let mut empty=puppet_move(10.0);empty["pins"]=json!([]);
  let mut depth=puppet_move(10.0);depth["pins"][0]["depth"]=json!(i32::MIN);
  let mut wrong_type=puppet_move(10.0);wrong_type["density"]=json!(3);let mut expansion=puppet_move(10.0);expansion["expansion"]=json!("3");
  for params in [unknown,rect,empty,depth,wrong_type,expansion,puppet_move(99980.0)]{assert!(puppet(&mut e,&params).is_err());assert_eq!(preview(&e,&json!({"channel":0})).unwrap(),before);}
  for value in [-0.5,1.5]{let mut e=puppet_engine(value);assert!(puppet(&mut e,&puppet_move(10.0)).unwrap_err().contains("zero to one"));assert_eq!(e.session.active().unwrap().doc.channels[0].surface.default_pixel()[0],value);}
 }
 #[test]fn preview_reports_the_native_scalar_background_without_changing_it(){
  for(value,byte)in [(0.0,0),(0.5,128),(1.0,255),(-0.5,0),(2.0,255)]{
   let engine=engine(value);let result=preview(&engine,&json!({"channel":0})).unwrap();assert_eq!(result["background"],byte);assert_eq!(engine.session.active().unwrap().doc.channels[0].surface.default_pixel()[0],value);
  }
 }

 fn mesh(dx:f64)->Value{json!({"channel":0,"rect":[0,0,2,2],"mesh":{"us":[0,1],"vs":[0,1],"points":(0..16).map(|i|[f64::from(i%4)*2.0/3.0+dx,f64::from(i/4)*2.0/3.0]).collect::<Vec<_>>()},"interpolation":"nearest"})}
 #[test]fn channel_mesh_preserves_scalar_defaults_fractional_coverage_neighbors_and_undo(){
  use photocraft_doc::Rect;
  for default in [0.0,0.5,1.0]{
   let mut e=engine(default);e.session.edit("Test coverage",|doc,_|{
    doc.channels[0].surface.fill_rect(Rect::new(0,0,1,1),&[0.75]);let copy=doc.channels[0].clone();doc.channels.push(copy);Ok(())
   }).unwrap();
   let before=preview(&e,&json!({"channel":0})).unwrap();let result=warp(&mut e,&mesh(1.0)).unwrap();assert_eq!(result["changed"],true);
   let doc=&e.session.active().unwrap().doc;assert_eq!(doc.channels[0].surface.default_pixel()[0],default);assert_eq!(doc.channels[0].surface.sample_channel(1,0,0),0.75);assert_eq!(doc.channels[0].surface.sample_channel(0,0,0),default);assert_eq!(preview(&e,&json!({"channel":1})).unwrap(),before);
   e.command_run("edit.undo",json!({})).unwrap();assert_eq!(preview(&e,&json!({"channel":0})).unwrap(),before);
  }
 }
 #[test]fn invalid_channel_mesh_refuses_before_any_edit(){
  let mut e=engine(0.5);let before=preview(&e,&json!({"channel":0})).unwrap();
  let mut wrong_rect=mesh(0.0);wrong_rect["rect"]=json!([0,0,3,2]);
  let mut excessive=mesh(0.0);excessive["mesh"]["points"][15]=json!([5000,2]);
  let mut layer=mesh(0.0);layer["layer"]=json!(1);
  let mut bad_grid=mesh(0.0);bad_grid["mesh"]["us"]=json!([0,0.5,1]);
  for params in [wrong_rect,excessive,layer,bad_grid,json!({"channel":99,"rect":[0,0,2,2],"style":"arc","bend":25}),json!({"channel":0,"rect":[0,0,2,2],"style":"arc","bend":"25"})]{
   assert!(warp(&mut e,&params).is_err());assert_eq!(preview(&e,&json!({"channel":0})).unwrap(),before);
  }
 }


 #[test]fn channel_mesh_preserves_signed_and_extended_sources_by_refusing_before_mutation(){
  use photocraft_doc::Rect;
  for value in [-0.25,1.4]{
   let mut e=engine(value);assert!(warp(&mut e,&mesh(1.0)).unwrap_err().contains("zero to one"));assert_eq!(e.session.active().unwrap().doc.channels[0].surface.default_pixel()[0],value);
   let mut e=engine(0.5);e.session.edit("Extended sample",|doc,_|{doc.channels[0].surface.fill_rect(Rect::new(0,0,1,1),&[value]);Ok(())}).unwrap();
   assert!(warp(&mut e,&mesh(1.0)).unwrap_err().contains("zero to one"));assert_eq!(e.session.active().unwrap().doc.channels[0].surface.sample_channel(0,0,0),value);
  }
 }


 fn rgb_engine()->(Headless,u64){
  use photocraft_doc::{Layer,LayerContent,LayerMask,Rect};
  let mut e=Headless::new();let mut doc=Document::new("Component",Size::new(3,1),ColorMode::Rgb,SampleType::F32);
  let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(Rect::new(0,0,3,1),&[1.4,0.3,0.4,0.5,0.2,0.6,0.8,1.0,-0.2,0.7,0.9,0.25]);
  let mut layer=Layer::new("Raster",LayerContent::Raster(surface));let mut mask=LayerMask::reveal_all();mask.surface.fill_rect(Rect::new(0,0,1,1),&[0.25]);layer.mask=Some(mask);let id=layer.id;doc.layers.push(layer);e.session.add_document(doc,None);e.session.set_active_layer(Some(id));(e,id.0)
 }
 #[test]fn component_nudge_preserves_hdr_other_components_alpha_mask_and_undo(){
  use photocraft_doc::{LayerId,Rect};
  for component in 0..3{
   let(mut e,id)=rgb_engine();let before=e.session.active().unwrap().doc.layer(LayerId(id)).unwrap().surface().unwrap().read_region(Rect::new(0,0,3,1));let mask_before=e.session.active().unwrap().doc.layer(LayerId(id)).unwrap().mask.as_ref().unwrap().surface.sample_channel(0,0,0);
   move_component(&mut e,&json!({"layer":id,"component":component,"dx":1,"dy":0})).unwrap();
   let doc=&e.session.active().unwrap().doc;let layer=doc.layer(LayerId(id)).unwrap();let after=layer.surface().unwrap().read_region(Rect::new(0,0,3,1));
   for x in 0..3{for k in 0..4{assert_eq!(after[x*4+k],if k==component{if x==0{0.0}else{before[(x-1)*4+k]}}else{before[x*4+k]});}}
   assert_eq!(layer.mask.as_ref().unwrap().surface.sample_channel(0,0,0),mask_before);e.command_run("edit.undo",json!({})).unwrap();assert_eq!(e.session.active().unwrap().doc.layer(LayerId(id)).unwrap().surface().unwrap().read_region(Rect::new(0,0,3,1)),before);
  }
 }
 #[test]fn invalid_component_nudges_refuse_without_changing_samples(){
  use photocraft_doc::{LayerId,Rect};
  let(mut e,id)=rgb_engine();let before=e.session.active().unwrap().doc.layer(LayerId(id)).unwrap().surface().unwrap().read_region(Rect::new(0,0,3,1));
  for params in [json!({"layer":id,"component":3,"dx":1,"dy":0}),json!({"layer":id,"component":0,"dx":0.5,"dy":0}),json!({"layer":id,"component":0,"dx":100001,"dy":0}),json!({"layer":id,"component":0,"dx":1,"dy":0,"path":"ignored"})]{assert!(move_component(&mut e,&params).is_err());assert_eq!(e.session.active().unwrap().doc.layer(LayerId(id)).unwrap().surface().unwrap().read_region(Rect::new(0,0,3,1)),before);}
 }

 #[test]fn nonfinite_background_refuses_preview(){assert!(preview(&engine(f32::NAN),&json!({"channel":0})).unwrap_err().contains("finite alpha coverage"));}
}
