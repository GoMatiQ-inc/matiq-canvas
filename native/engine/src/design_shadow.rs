use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout,Format,Image};
use photocraft_color::{BlendMode,ColorMode,SampleType};
use photocraft_doc::{Effect,Layer,LayerId};
use serde_json::{Value,json};

fn shadow_layer<'a>(layer:&'a Layer,depth:usize,budget:&mut usize,found:&mut Vec<&'a Layer>)->Result<(),String>{
 if depth>64||*budget==0{return Err("Keep shadow source trees within sixty-four levels and ten thousand layers.".into());}*budget-=1;
 if layer.effects.enabled&&layer.effects.items.iter().any(|e|e.enabled()){
  if layer.effects.items.iter().filter(|e|e.enabled()).any(|e|!matches!(e,Effect::DropShadow(_))){return Err("Use a separately connected shadow effect before vector export.".into());}
  found.push(layer);
 }
 if let Some(children)=layer.children(){for child in children{shadow_layer(child,depth+1,budget,found)?;}}
 Ok(())
}

/// Sample only the native exterior shadow; editable layers and their history stay untouched.
pub fn sample(engine:&Headless,p:&Value)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the native design before sampling its shadow.")?.doc;
 if doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32{return Err("Keep shadow sampling in the native float RGB design document.".into());}
 let srgb=photocraft_cms::Builtin::Srgb.profile().to_bytes();
 if crate::color_profiles::source_profile(doc)?.to_bytes().as_slice()!=srgb.as_slice(){return Err("Use the design sRGB working profile before sampling vector shadow colors.".into());}
 let frame=&p["bounds"];
 let coord=|key:&str|frame[key].as_i64().filter(|v|(-1_000_000..=1_000_000).contains(v)).ok_or("Keep shadow frame origins integral and within one million pixels.");
 let extent=|key:&str|frame[key].as_u64().filter(|v|*v>0&&*v<=4096).ok_or("Keep shadow frame sides between one and 4096 pixels.");
 let(x,y,w,h)=(coord("x")?,coord("y")?,extent("width")?,extent("height")?);
 if w*h>16_000_000||(x+w as i64).abs()>1_000_000||(y+h as i64).abs()>1_000_000{return Err("Reduce the shadow frame or bleed to fit sixteen megapixels.".into());}
 let id=LayerId(p["layer"].as_u64().ok_or("Choose the owned shadow source layer.")?);
 let root=doc.layer(id).ok_or("Restore the owned shadow source before vector export.")?;
 let mut found=Vec::new();shadow_layer(root,0,&mut 10000,&mut found)?;
 if found.len()!=1||found[0].effects.items.iter().filter(|e|e.enabled()).count()!=1{return Err("Sample one owned drop shadow per vector text object.".into());}
 let mut layer=found[0].clone();layer.visible=true;layer.opacity=1.;layer.blend=BlendMode::Normal;layer.fill_opacity=0.;
 // At normal, full source fill the compositor does not attenuate shadow edges by source alpha.
 // Hiding that fill must not introduce a second knockout before the vector source is drawn.
 for effect in &mut layer.effects.items{if let Effect::DropShadow(s)=effect{s.knocks_out=false;}}
 let mut isolated=(**doc).clone();isolated.layers=vec![layer];
 let rect=photocraft_geom::Rect::from_xywh(x as i32,y as i32,w as u32,h as u32);
 let mut buffer=photocraft_compose::render(&isolated,rect);
 for pixel in &mut buffer.px{for value in &mut pixel[..3]{*value=photocraft_color::convert::linear_to_srgb(value.max(0.));}}
 let rgba=buffer.to_rgba8();let(mut x0,mut y0,mut x1,mut y1)=(w as usize,h as usize,0usize,0usize);
 for(row,pixel)in rgba.pixels.chunks_exact(4).enumerate(){if pixel[3]>0{let(px,py)=(row%w as usize,row/w as usize);x0=x0.min(px);y0=y0.min(py);x1=x1.max(px+1);y1=y1.max(py+1);}}
 let empty=x1==0;if empty{x0=0;y0=0;x1=1;y1=1;}
 let(mut pixels,cw,ch)=(Vec::new(),x1-x0,y1-y0);
 for row in y0..y1{pixels.extend_from_slice(&rgba.pixels[(row*w as usize+x0)*4..(row*w as usize+x1)*4]);}
 let image=Image::from_u8(cw as u32,ch as u32,ChannelLayout::Rgba,pixels).map_err(|e|e.to_string())?.with_icc(Some(srgb.as_slice().to_vec()));
 let bytes=photocraft_codecs::encode(&image,Format::Png,&Default::default()).map_err(|e|e.to_string())?;
 Ok(json!({"mime":"image/png","x":x+x0 as i64,"y":y+y0 as i64,"width":cw,"height":ch,"empty":empty,"base64":base64::engine::general_purpose::STANDARD.encode(bytes)}))
}
