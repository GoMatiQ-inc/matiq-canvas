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
 #[test]fn nonfinite_background_refuses_preview(){assert!(preview(&engine(f32::NAN),&json!({"channel":0})).unwrap_err().contains("finite alpha coverage"));}
}
