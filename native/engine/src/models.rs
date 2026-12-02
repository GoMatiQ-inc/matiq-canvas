use photocraft_automation::{AuthorizedWorkspace,Headless};
use photocraft_color::{ColorMode,SampleType};
use photocraft_doc::{Layer,LayerContent,PixelFormat,SmartObject,SmartSource};
use photocraft_geom::Affine;
use photocraft_raster::Surface;
use serde_json::{Value,json};
use std::{path::Path,sync::Arc};

fn image(engine:&Headless)->Result<&photocraft_doc::Document,String>{
    let doc=&engine.session.active().ok_or("Open a local image before model processing.")?.doc;
    if doc.mode!=ColorMode::Rgb||doc.icc_profile.as_ref().is_some_and(|p|p.as_slice()!=photocraft_cms::Builtin::Srgb.profile().to_bytes().as_slice()){return Err("Convert the image to sRGB before running this model.".into());}
    if doc.size.width>1024||doc.size.height>1024||u64::from(doc.size.width)*u64::from(doc.size.height)>1_000_000{return Err("Use Real-ESRGAN inputs up to one megapixel and 1024 pixels per side; keep the larger original.".into());}
    Ok(doc)
}
fn sample(value:f32,channel:usize,linear:bool)->Result<f32,String>{
    let epsilon=4.0*f32::EPSILON;
    if !value.is_finite()||value < -epsilon||value > 1.0+epsilon{return Err(format!("Real-ESRGAN expects finite SDR samples in [0,1] (channel {channel}: {value}). Keep the HDR original and choose ordinary resampling."));}
    let value=value.clamp(0.0,1.0);
    Ok(if channel<3&&linear {photocraft_color::convert::linear_to_srgb(value)} else {value})
}
pub fn input(engine:&Headless,root:&Path,p:&Value)->Result<Value,String>{
    let doc=image(engine)?;let path=p["path"].as_str().ok_or("Choose an owned model-input file.")?;
    let composite=photocraft_compose::render(doc,doc.bounds());let mut bytes=Vec::with_capacity(composite.px.len()*16);
    for pixel in &composite.px {for (channel,value) in pixel.iter().enumerate(){
        let v=sample(*value,channel,doc.depth==SampleType::F32)?;bytes.extend_from_slice(&v.to_le_bytes());
    }}
    AuthorizedWorkspace::new(Some(root),Some(root)).map_err(|e|e.to_string())?.write(path,&bytes).map_err(|e|e.to_string())?;
    Ok(json!({"width":doc.size.width,"height":doc.size.height,"bytes":bytes.len(),"encoding":"srgb-rgba-f32le"}))
}
pub fn output(engine:&mut Headless,root:&Path,p:&Value)->Result<Value,String>{
    let original=image(engine)?.clone();let width=original.size.width*4;let height=original.size.height*4;
    if p["width"].as_u64()!=Some(u64::from(width))||p["height"].as_u64()!=Some(u64::from(height)){return Err("Restore the model output at exactly four times its captured source dimensions.".into());}
    let path=p["path"].as_str().ok_or("Choose an owned model-output file.")?;let bytes=AuthorizedWorkspace::new(Some(root),None).map_err(|e|e.to_string())?.read(path).map_err(|e|e.to_string())?;
    if bytes.len()!=width as usize*height as usize*16{return Err("Restore a complete float RGBA model output before applying.".into());}
    let mut data=Vec::with_capacity(bytes.len()/4);
    for (i,b) in bytes.chunks_exact(4).enumerate(){let mut v=f32::from_le_bytes(b.try_into().unwrap());if !v.is_finite()||!(0.0..=1.0).contains(&v){return Err("The model output contains invalid samples. Keep the original and retry.".into());}if i%4<3&&original.depth==SampleType::F32{v=photocraft_color::convert::srgb_to_linear(v);}data.push(v);}
    let source=photocraft_format::save_to_bytes(&original,&Default::default()).map_err(|e|e.to_string())?;if source.len()>128*1024*1024{return Err("The retained model source exceeds the current 128 MiB embedding budget. Preserve the original and reduce image/layer data before retrying.".into());}
    let mut retained=Layer::new("Original before Real-ESRGAN",LayerContent::Smart(SmartObject::new(SmartSource::Embedded{file_name:"original.pcraft".into(),bytes:Arc::new(source)},Affine::scale(4.),None)));retained.visible=false;
    let mut temporary=Headless::new();temporary.session.add_document(original,None);temporary.session.execute("image.imageSize",json!({"width":width,"height":height,"resample":"nearest"})).map_err(|e|e.to_string())?;
    let mut prepared=(*temporary.session.active().unwrap().doc).clone();
    let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,prepared.depth,true));surface.write_region(prepared.bounds(),&data);surface.prune();
    let result=Layer::new("Real-ESRGAN General x4",LayerContent::Raster(surface));let id=result.id;prepared.layers=vec![retained,result];
    engine.session.edit("Apply local Real-ESRGAN result",move|doc,active|{*doc=prepared;*active=Some(id);Ok(())}).map_err(|e|e.to_string())?;
    Ok(json!({"width":width,"height":height,"layer":id.0}))
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn sdr_conversion_accepts_only_float_roundoff_at_the_boundary(){
        assert_eq!(sample(-9.2241714e-18,0,true).unwrap(),0.0);
        assert!(sample(1.0+f32::EPSILON,1,true).unwrap()<=1.0);
        for value in [-0.00001,1.00001,2.0,f32::NAN,f32::INFINITY]{assert!(sample(value,0,true).is_err());}
        assert_eq!(sample(0.5,3,true).unwrap(),0.5);
    }
}
