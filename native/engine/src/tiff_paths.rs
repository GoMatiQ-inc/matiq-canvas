//! Preserve path resources when the pinned TIFF writer skips a single Background.
//! Reuses PhotoCraft's public PSD model, TIFF block and codec APIs at the pinned revision.
use photocraft_automation::{AuthorizedWorkspace,Headless};
use photocraft_codecs::{DecodeOptions,EncodeOptions,Format,Limits};
use photocraft_io::{PsdExportOptions,tiff_layers};
use photocraft_psd::{Compression,layer::LayerFlags,resources::ids,tiff::{ByteOrder,ImageSourceData,resources_to_bytes}};
use serde_json::{Value,json};
use std::path::Path;

pub fn preserve(engine:&Headless,root:&Path,params:&Value)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the export document before preserving TIFF paths.")?.doc;
 if tiff_layers::would_write_layers(doc)||doc.paths.is_empty(){return Ok(json!({"changed":false}));}
 if doc.pixel_format().mode!=photocraft_color::ColorMode::Rgb{return Err("Use a native project or PSD to preserve paths with this TIFF color/channel configuration.".into());}
 if doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_777_216{return Err("Keep this TIFF path export within 4096 pixels per side and sixteen megapixels.".into());}
 if doc.paths.len()>998||doc.paths.iter().any(|p|!p.name.is_ascii()||p.name.len()>255){return Err("Use up to 998 ASCII saved-path names of at most 255 bytes for TIFF.".into());}
 let extra_planes=doc.channels.len()+usize::from(doc.quick_mask.is_some());
 let file=params["path"].as_str().ok_or("Choose the owned TIFF export file.")?;
 let workspace=AuthorizedWorkspace::new(Some(root),Some(root)).map_err(|e|e.to_string())?;
 let bytes=workspace.read(file).map_err(|e|e.to_string())?;
 if bytes.len()>384*1024*1024||photocraft_codecs::detect(&bytes)!=Some(Format::Tiff){return Err("Preserve paths only in an owned TIFF export below 384 MiB.".into());}
 let limits=Limits{max_width:4096,max_height:4096,max_pixels:16_777_216,max_alloc:768*1024*1024};
 let mut image=photocraft_codecs::decode_with(&bytes,&DecodeOptions{limits,..Default::default()}).map_err(|e|e.to_string())?;
 if image.width()!= doc.size.width||image.height()!= doc.size.height||image.sample_type().bytes()*8!=doc.depth.bits() as usize||!image.layout().is_rgb()||image.meta.extra_samples.len()!=extra_planes||image.meta.photoshop_layers.is_some(){return Err("Keep the TIFF composite dimensions, depth, channel count and flat export consistent with the open document.".into());}
 if !image.warnings.is_empty(){return Err(format!("Review TIFF decoding before preserving paths: {:?}",image.warnings));}
 let ifd_alpha=image.layout().has_alpha();
 let options=PsdExportOptions{merged_matte:!ifd_alpha,merged_compression:Compression::Raw,size_limit_psb:false,read_linked_files:false,..Default::default()};
 let (mut model,warnings)=photocraft_io::document_to_psd_with(doc,&options);
 if !warnings.is_empty(){return Err(format!("Review TIFF layer metadata before export: {}",warnings.join("; ")));}
 let resources=model.resources.iter().filter(|r|!matches!(r.id,ids::ICC_PROFILE|ids::XMP)).cloned().collect::<Vec<_>>();
 let mut layers=ImageSourceData::take_from_psd(&mut model);
 if let Some(info)=&mut layers.layer_info{for layer in &mut info.layers{layer.flags.0|=LayerFlags::BIT4_USEFUL;}}
 // TIFF marks IFD transparency separately when saved alpha/spot samples follow it.
 if (!ifd_alpha||extra_planes>0)&&let Some(info)=&mut layers.layer_info{info.merged_alpha=false;}
 if !ifd_alpha{layers.global_blocks.retain(|block|!block.is_merged_transparency_marker());}
 else if extra_planes>0&&!layers.global_blocks.iter().any(|block|block.is_merged_transparency_marker()){layers.global_blocks.insert(0,photocraft_psd::TaggedBlock::new(*b"MTrn",Vec::new()));}
 let order=if photocraft_codecs::tiff_writes_little_endian(){ByteOrder::Little}else{ByteOrder::Big};
 let (layer_bytes,warnings)=layers.into_bytes(order).map_err(|e|e.to_string())?;
 if !warnings.is_empty(){return Err(format!("Review TIFF layer metadata before export: {}",warnings.join("; ")));}
 image.meta.photoshop_layers=Some(layer_bytes);
 image.meta.photoshop_resources=Some(resources_to_bytes(&resources).map_err(|e|e.to_string())?);
 let encoded=photocraft_codecs::encode(&image,Format::Tiff,&EncodeOptions::default()).map_err(|e|e.to_string())?;
 if encoded.len()>512*1024*1024{return Err("Keep the TIFF with preserved paths below 512 MiB.".into());}
 workspace.write(file,&encoded).map_err(|e|e.to_string())?;
 Ok(json!({"changed":true,"paths":doc.paths.len()}))
}
