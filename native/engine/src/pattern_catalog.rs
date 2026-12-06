use base64::Engine as _;
use photocraft_codecs::{ChannelLayout,Format,Image};
use photocraft_color::{ColorMode,SampleType};
use photocraft_geom::Rect;
use photocraft_psd::patterns::{PatternBudget,parse_pattern_block_with,pattern_block_memory};
use serde_json::{Value,json};
use std::{fs,path::Path};

fn take<'a>(data:&'a[u8],at:&mut usize,n:usize)->Result<&'a[u8],String>{
 let end=at.checked_add(n).ok_or("Restore a bounded PAT record.")?;let out=data.get(*at..end).ok_or("Choose a complete PAT pattern library.")?;*at=end;Ok(out)
}
fn u32be(data:&[u8],at:&mut usize)->Result<usize,String>{Ok(u32::from_be_bytes(take(data,at,4)?.try_into().unwrap())as usize)}

/// Frame PAT records for the pinned block decoder, retaining its shared allocation budget.
fn block(data:&[u8])->Result<(Vec<u8>,usize),String>{
 let mut at=0;if take(data,&mut at,4)?!=b"8BPT"||take(data,&mut at,2)?!=[0,1]{return Err("Choose a version-one Photoshop PAT library.".into());}
 let count=u32be(data,&mut at)?;if count==0||count>16{return Err("Choose a PAT library containing one to sixteen tiles.".into());}
 let mut out=Vec::new();
 for _ in 0..count{
  let start=at;if u32be(data,&mut at)?!=1{return Err("Choose supported version-one PAT pattern records.".into());}
  let mode=u32be(data,&mut at)?;take(data,&mut at,4)?;let units=u32be(data,&mut at)?;if units>65536{return Err("Choose bounded PAT pattern names.".into());}take(data,&mut at,units*2)?;
  let n=take(data,&mut at,1)?[0]as usize;take(data,&mut at,n)?;
  if mode==2{take(data,&mut at,768)?;if data.get(at..at+4)!=Some(&[0,0,0,3][..]){take(data,&mut at,4)?;}}
  if u32be(data,&mut at)?!=3{return Err("Choose a PAT library with supported virtual-memory records.".into());}
  let n=u32be(data,&mut at)?;take(data,&mut at,n)?;let record=&data[start..at];out.extend_from_slice(&(record.len()as u32).to_be_bytes());out.extend_from_slice(record);out.resize(out.len()+(4-record.len()%4)%4,0);
 }
 if at!=data.len(){return Err("Choose a PAT library without undeclared trailing records.".into());}
 Ok((out,count))
}

pub fn read(root:&Path,p:&Value)->Result<Value,String>{
 if !p.is_object()||p.as_object().unwrap().keys().any(|k|k!="path"){return Err("Read one explicitly chosen, owned PAT file.".into());}
 let path=Path::new(p["path"].as_str().ok_or("Choose a retained PAT file.")?).canonicalize().map_err(|e|e.to_string())?;
 if !path.starts_with(root.canonicalize().map_err(|e|e.to_string())?){return Err("Keep PAT decoding inside the owned inspection directory.".into());}
 let meta=fs::metadata(&path).map_err(|e|e.to_string())?;if !meta.is_file()||meta.len()>8*1024*1024{return Err("Choose a regular PAT file below eight MiB.".into());}
 let bytes=fs::read(path).map_err(|e|e.to_string())?;let (block,count)=block(&bytes)?;
 let memory=pattern_block_memory(&block,&mut PatternBudget::with_decoded_limit(64*1024*1024));if memory.len()!=count{return Err("Choose complete PAT tile records within the 64 MiB decode budget.".into());}
 let mut pixels=0u64;for tile in &memory{pixels+=u64::from(tile.width)*u64::from(tile.height);if tile.width>4096||tile.height>4096||u64::from(tile.width)*u64::from(tile.height)>1_048_576||pixels>4_194_304{return Err("Keep PAT tiles within one megapixel each, 4096 pixels per side and four megapixels per library.".into());}if ![1,2,3].contains(&tile.mode)||![1,8,16].contains(&tile.depth){return Err("Choose RGB, grayscale or indexed PAT tiles at 1, 8 or 16 bits. Preserve CMYK, Lab and float originals for native interoperability work.".into());}}
 let patterns=parse_pattern_block_with(&block,&mut PatternBudget::with_decoded_limit(64*1024*1024)).map_err(|e|format!("Choose readable PAT tiles: {e}"))?;
 if patterns.len()!=count{return Err("Restore every declared PAT tile before choosing one.".into());}
 let mut tiles=Vec::new();let mut encoded_bytes=0usize;
 for (index,source)in patterns.iter().enumerate(){
  let tile=photocraft_io::pattern_map::try_from_psd(source)?.ok_or("Choose a decodable PAT tile without missing channels.")?;
  let format=tile.surface.format();if ![ColorMode::Rgb,ColorMode::Grayscale].contains(&format.mode)||![SampleType::U8,SampleType::U16].contains(&format.sample){return Err("Keep the chosen PAT tile in supported RGB or grayscale precision.".into());}
  let samples=tile.surface.read_region(Rect::new(0,0,tile.width as i32,tile.height as i32));let gray=format.mode==ColorMode::Grayscale;let mut rgba=Vec::with_capacity(tile.width as usize*tile.height as usize*4);
  for pixel in samples.chunks_exact(format.channels()){for i in 0..3{let v=pixel[if gray{0}else{i}];if !v.is_finite()||!(0.0..=1.0).contains(&v){return Err("Keep PAT sample values finite and inside their declared integer range.".into());}rgba.push(v);}rgba.push(if format.alpha{pixel[format.channels()-1]}else{1.});}
  let image=if format.sample==SampleType::U16{let data:Vec<_>=rgba.iter().map(|v|(v*65535.).round()as u16).collect();Image::from_u16(tile.width,tile.height,ChannelLayout::Rgba,&data)}else{Image::from_u8(tile.width,tile.height,ChannelLayout::Rgba,rgba.iter().map(|v|(v*255.).round()as u8).collect())}.map_err(|e|e.to_string())?.with_icc(Some(photocraft_cms::Builtin::Srgb.profile().to_bytes().to_vec()));
  let png=photocraft_codecs::encode(&image,Format::Png,&Default::default()).map_err(|e|e.to_string())?;encoded_bytes+=png.len();if png.len()>8*1024*1024||encoded_bytes>24*1024*1024{return Err("Keep decoded PAT previews within eight MiB per tile and twenty-four MiB per library.".into());}
  let name=source.name.chars().filter(|c|!c.is_control()).take(120).collect::<String>();let name=if name.trim().is_empty(){format!("Pattern {}",index+1)}else{name};
  tiles.push(json!({"name":name,"source":format!("data:image/png;base64,{}",base64::engine::general_purpose::STANDARD.encode(png)),"width":tile.width,"height":tile.height,"depth":if format.sample==SampleType::U16{16}else{8}}));
 }
 Ok(json!({"patterns":tiles,"profile":"sRGB","profileAssumption":"PAT carries no ICC profile; integer samples are interpreted as encoded sRGB."}))
}
