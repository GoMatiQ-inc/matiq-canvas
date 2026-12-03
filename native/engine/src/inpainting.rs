use photocraft_automation::{AuthorizedWorkspace,Headless};
use photocraft_color::{ColorMode,SampleType};
use photocraft_doc::{Layer,LayerContent,PixelFormat,SmartObject,SmartSource};
use photocraft_geom::Affine;
use photocraft_raster::Surface;
use serde_json::{Value,json};
use std::{path::Path,sync::Arc};

fn image(engine:&Headless)->Result<&photocraft_doc::Document,String>{
    let doc=&engine.session.active().ok_or("Open an image before local removal.")?.doc;
    if doc.mode!=ColorMode::Rgb||doc.icc_profile.as_ref().is_some_and(|p|p.as_slice()!=photocraft_cms::Builtin::Srgb.profile().to_bytes().as_slice()){return Err("Use an sRGB image before local removal.".into());}
    if doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_000_000{return Err("Keep this removal inside the current 4096-side/16-megapixel canvas budget.".into());}
    Ok(doc)
}
pub fn input(engine:&Headless,root:&Path,p:&Value)->Result<Value,String>{
    let doc=image(engine)?;let path=p["path"].as_str().ok_or("Choose an owned removal-input file.")?;
    let composite=photocraft_compose::render(doc,doc.bounds());let mut bytes=Vec::with_capacity(composite.px.len()*16);
    for pixel in &composite.px {for (channel,value) in pixel.iter().enumerate(){
        if !value.is_finite(){return Err("Keep finite native samples before removal.".into());}
        let v=if channel<3&&doc.depth==SampleType::F32 {photocraft_color::convert::linear_to_srgb(*value)} else {*value};bytes.extend_from_slice(&v.to_le_bytes());
    }}
    AuthorizedWorkspace::new(Some(root),Some(root)).map_err(|e|e.to_string())?.write(path,&bytes).map_err(|e|e.to_string())?;
    Ok(json!({"width":doc.size.width,"height":doc.size.height,"document":doc.id.0,"encoding":"srgb-rgba-f32le"}))
}
fn interpolate(data:&[f32],channel:usize,x:f32,y:f32)->f32{
    let x0=x.floor() as i32;let y0=y.floor() as i32;let fx=x-x.floor();let fy=y-y.floor();
    let at=|x:i32,y:i32|data[channel*512*512+y.clamp(0,511) as usize*512+x.clamp(0,511) as usize];
    (at(x0,y0)*(1.-fx)+at(x0+1,y0)*fx)*(1.-fy)+(at(x0,y0+1)*(1.-fx)+at(x0+1,y0+1)*fx)*fy
}
pub fn output(engine:&mut Headless,root:&Path,p:&Value)->Result<Value,String>{
    let original=image(engine)?.clone();
    if p["document"].as_u64()!=Some(original.id.0){return Err("Restore the captured removal document before applying its pixels.".into());}
    let workspace=AuthorizedWorkspace::new(Some(root),None).map_err(|e|e.to_string())?;
    let read=|key:&str|workspace.read(p[key].as_str().ok_or("Choose owned removal-result files.")?).map_err(|e|e.to_string());
    let bytes=read("path")?;let mask=read("mask")?;
    if bytes.len()!=3*512*512*4||mask.len()!=original.size.width as usize*original.size.height as usize||!mask.iter().any(|v|*v>0){return Err("Restore complete model pixels and nonempty original selection coverage.".into());}
    let mut pixels=Vec::with_capacity(bytes.len()/4);for b in bytes.chunks_exact(4){let v=f32::from_le_bytes(b.try_into().unwrap());if !v.is_finite()||!(0.0..=1.0).contains(&v){return Err("Keep finite SDR removal-result pixels in [0,1].".into());}pixels.push(v);}
    let coordinate=|key:&str,max:u64|p["roi"][key].as_u64().filter(|v|*v<=max).map(|v|v as usize).ok_or("Restore the bounded model-context coordinates.");
    let x=coordinate("x",4095)?;let y=coordinate("y",4095)?;let side=coordinate("side",4224)?;if side<512{return Err("Restore a model context of at least 512 pixels.".into());}
    let composite=photocraft_compose::render(&original,original.bounds());let mut data=Vec::with_capacity(composite.px.len()*4);
    for (i,pixel) in composite.px.iter().enumerate(){
        if pixel.iter().any(|v|!v.is_finite())||!(0.0..=1.0).contains(&pixel[3]){return Err("Keep finite original pixels and valid alpha before removal.".into());}
        let mut result=*pixel;let amount=f32::from(mask[i])/255.;
        if amount>0.{
            let px=i%original.size.width as usize;let py=i/original.size.width as usize;
            if px<x||py<y||px>=x+side||py>=y+side{return Err("Keep the complete selected area inside the captured model context.".into());}
            let u=(px as f32+0.5-x as f32)*512./side as f32-0.5;let v=(py as f32+0.5-y as f32)*512./side as f32-0.5;
            for c in 0..3{let value=interpolate(&pixels,c,u,v);let value=if original.depth==SampleType::F32{photocraft_color::convert::srgb_to_linear(value)}else{value};result[c]=pixel[c]+(value-pixel[c])*amount;}
        }
        data.extend_from_slice(&result);
    }
    let source=photocraft_format::save_to_bytes(&original,&Default::default()).map_err(|e|e.to_string())?;
    if source.len()>128*1024*1024{return Err("The retained pre-removal composition exceeds the current 128 MiB embedding budget. Keep the original and reduce its layer data before retrying.".into());}
    let mut retained=Layer::new("Original before LaMa",LayerContent::Smart(SmartObject::new(SmartSource::Embedded{file_name:"original.pcraft".into(),bytes:Arc::new(source)},Affine::IDENTITY,None)));retained.visible=false;
    let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,original.depth,true));surface.write_region(original.bounds(),&data);surface.prune();
    let result=Layer::new("LaMa removal",LayerContent::Raster(surface));let id=result.id;let mut prepared=original.clone();prepared.layers=vec![retained,result];prepared.selection=None;
    engine.session.edit("Apply local LaMa removal",move|doc,active|{*doc=prepared;*active=Some(id);Ok(())}).map_err(|e|e.to_string())?;
    Ok(json!({"width":original.size.width,"height":original.size.height,"layer":id.0}))
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn model_mapping_preserves_channel_and_edge_coordinates(){
        let mut data=vec![0.;3*512*512];for c in 0..3{for y in 0..512{for x in 0..512{data[c*512*512+y*512+x]=c as f32+x as f32/512.;}}}
        assert_eq!(interpolate(&data,1,0.,0.),1.);assert_eq!(interpolate(&data,2,-0.5,511.5),2.);
        assert_eq!(interpolate(&data,0,10.5,4.5),10.5/512.);
    }
}
