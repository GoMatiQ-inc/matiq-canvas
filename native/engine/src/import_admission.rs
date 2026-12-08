//! Header-only geometry admission before the pinned decoder can allocate image pixels.
use photocraft_codecs::{Format, Limits};
pub const FLAT_PIXEL_BYTES: u64 = 3 << 30;
pub(crate) fn owned_geometry(width:u32,height:u32)->Result<(),String>{
 if width==0||height==0||width>12000||height>12000||u64::from(width)*u64::from(height)>24_000_000{return Err("Keep the owned original source within 24 million pixels and 12000 pixels per side.".into());}Ok(())
}
pub(crate) fn owned_header(bytes:&[u8],length:u64)->Result<(),String>{
 if bytes.starts_with(b"8BPS"){
  if length>1<<30{return Err("Keep the owned PSD original at or below one GiB.".into())}
  if bytes.len()<26{return Err("Restore the complete PSD header before decoding.".into())}
  owned_geometry(u32::from_be_bytes(bytes[18..22].try_into().unwrap()),u32::from_be_bytes(bytes[14..18].try_into().unwrap()))
 }else if bytes.starts_with(b"\x89PNG\r\n\x1a\n"){
  if length>128<<20{return Err("Keep the owned PNG original at or below 128 MiB.".into())}
  if bytes.len()<24||&bytes[12..16]!=b"IHDR"{return Err("Restore the complete PNG header before decoding.".into())}
  owned_geometry(u32::from_be_bytes(bytes[16..20].try_into().unwrap()),u32::from_be_bytes(bytes[20..24].try_into().unwrap()))
 }else{Err("Use the existing import route for formats other than owned PSD and PNG originals.".into())}
}
fn geometry(width:u32,height:u32)->Result<(),String>{
 if width==0||height==0||width>4096||height>4096{return Err("This linked native workflow supports originals up to 4096 pixels per side. The original remains retained; larger-image tiling requires qualification.".into());}Ok(())
}
fn jpeg(bytes:&[u8])->Result<(u32,u32),String>{
 let mut at=2;
 while at<bytes.len(){
  if bytes[at]!=0xff{return Err("Restore complete JPEG marker metadata before native import.".into());}
  while at<bytes.len()&&bytes[at]==0xff{at+=1;}let marker=*bytes.get(at).ok_or("Restore complete JPEG marker metadata.")?;at+=1;
  if marker==0xd9||marker==0xda{break;}
  if marker==0x01||(0xd0..=0xd8).contains(&marker){continue;}
  let length=bytes.get(at..at+2).map(|v|u16::from_be_bytes([v[0],v[1]]) as usize).filter(|n|*n>=2).ok_or("Restore bounded JPEG segment metadata.")?;
  let segment=bytes.get(at..at+length).ok_or("Restore complete JPEG segment bytes.")?;
  if (0xc0..=0xcf).contains(&marker)&&![0xc4,0xc8,0xcc].contains(&marker){
   if segment.len()<8{return Err("Restore complete JPEG frame dimensions.".into());}
   return Ok((u16::from_be_bytes([segment[5],segment[6]]) as u32,u16::from_be_bytes([segment[3],segment[4]]) as u32));
  }
  at+=length;
 }
 Err("Restore JPEG frame dimensions before decoding pixels.".into())
}
/// PSD/PSB dimensions are available before layer records or encoded channels are read.
pub fn check_psd(bytes:&[u8])->Result<(),String>{
 if bytes.len()<26||!bytes.starts_with(b"8BPS"){return Err("Restore a complete PSD/PSB header before native import.".into());}
 geometry(u32::from_be_bytes(bytes[18..22].try_into().map_err(|_|"Restore PSD width.")?),u32::from_be_bytes(bytes[14..18].try_into().map_err(|_|"Restore PSD height.")?))
}
pub fn check(bytes:&[u8])->Result<(),String>{
 let Some(format)=photocraft_codecs::detect(bytes) else{return Ok(())};
 match format{
  Format::Png=>{
   if bytes.len()<24||&bytes[12..16]!=b"IHDR"{return Err("Restore the PNG image header before native import.".into());}
   geometry(u32::from_be_bytes(bytes[16..20].try_into().map_err(|_|"Restore PNG width.")?),u32::from_be_bytes(bytes[20..24].try_into().map_err(|_|"Restore PNG height.")?))
  },
  Format::Jpeg=>{let(w,h)=jpeg(bytes)?;geometry(w,h)},
  Format::Tiff=>{let info=photocraft_codecs::tiff_info(bytes).map_err(|e|e.to_string())?;let page=info.default_page().and_then(|i|info.pages.get(i)).ok_or("Restore a complete TIFF page header.")?;geometry(page.width,page.height)},
  Format::OpenExr=>{
   let parts=photocraft_codecs::exr_info(bytes,&Limits{max_alloc:FLAT_PIXEL_BYTES,..Limits::default()}).map_err(|e|e.to_string())?;
   // Deep EXR follows the pinned deep compositor's own canvas/admission policy.
   if parts.iter().any(|p|p.deep){return Ok(());}
   let part=parts.iter().enumerate().max_by_key(|(i,p)|(p.color_rank(),std::cmp::Reverse(*i))).map(|(_,p)|p).ok_or("Restore an OpenEXR part header.")?;
   geometry(part.width,part.height)
  },
  Format::WebP|Format::Gif|Format::Bmp|Format::Tga|Format::Ico|Format::Qoi|Format::Hdr=>{
   let(w,h)=photocraft_codecs::probe_size(bytes).map_err(|e|e.to_string())?;geometry(w,h)
  },
  _=>Ok(())
 }
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn owned_original_headers_keep_separate_exact_byte_geometry_and_format_bounds(){
  let mut png=vec![0u8;26];png[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");png[12..16].copy_from_slice(b"IHDR");png[16..20].copy_from_slice(&6000u32.to_be_bytes());png[20..24].copy_from_slice(&4000u32.to_be_bytes());
  assert!(owned_header(&png,128<<20).is_ok());assert!(check(&png).unwrap_err().contains("4096"));assert!(owned_header(&png,(128<<20)+1).is_err());
  png[20..24].copy_from_slice(&4001u32.to_be_bytes());assert!(owned_header(&png,26).is_err());assert!(owned_geometry(12000,2000).is_ok());assert!(owned_geometry(12001,1).is_err());assert!(owned_geometry(0,1).is_err());
  let mut psd=vec![0u8;26];psd[..4].copy_from_slice(b"8BPS");psd[18..22].copy_from_slice(&6000u32.to_be_bytes());psd[14..18].copy_from_slice(&4000u32.to_be_bytes());assert!(owned_header(&psd,1<<30).is_ok());assert!(owned_header(&psd,(1<<30)+1).is_err());assert!(owned_header(&psd[..25],25).is_err());assert!(owned_header(b"%PDF-1.7",8).is_err());
 }
 #[test]fn compatibility_budget_covers_float_cmyka_extra_samples_and_decode_scratch(){
  let channels=5+photocraft_codecs::MAX_EXTRA_SAMPLES as u64;
  let plane=4096u64*4096*channels*4;
  assert!(FLAT_PIXEL_BYTES>=plane*2+(256<<20));
  assert!(FLAT_PIXEL_BYTES<Limits::default().max_alloc);
 }
 #[test]fn oversized_png_and_jpeg_headers_refuse_without_decoding_pixel_payload(){
  let mut png=vec![0u8;24];png[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");png[12..16].copy_from_slice(b"IHDR");png[16..20].copy_from_slice(&8192u32.to_be_bytes());png[20..24].copy_from_slice(&1u32.to_be_bytes());assert!(check(&png).unwrap_err().contains("4096"));
  let jpeg=[0xff,0xd8,0xff,0xc0,0,8,8,0,1,0x20,0,1];assert!(check(&jpeg).unwrap_err().contains("4096"));
 }
 #[test]fn geometry_boundaries_and_truncated_jpeg_fail_visibly(){
  assert!(geometry(4096,4096).is_ok());assert!(geometry(4097,1).is_err());assert!(geometry(0,1).is_err());
  for bytes in [&[0xff,0xd8,0xff][..],&[0xff,0xd8,0xff,0xe1,0,1][..]]{assert!(jpeg(bytes).is_err());}
 }
}
