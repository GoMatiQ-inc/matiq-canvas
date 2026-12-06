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

 #[test]fn nonfinite_background_refuses_preview(){assert!(preview(&engine(f32::NAN),&json!({"channel":0})).unwrap_err().contains("finite alpha coverage"));}
}
