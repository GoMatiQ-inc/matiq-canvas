use photocraft_automation::{AutomationError,Headless};
use std::io::{Read,Seek};
use serde_json::{Value,json};
use std::path::Path;

fn pdf_options(params:&Value)->Result<(f32,(u32,u32)),String>{
    let Some(value)=params.get("pdf") else {return Ok((300.,(1,1)))};
    let object=value.as_object().ok_or("Choose PDF resolution and page range.")?;
    if object.keys().any(|k|!["dpi","pages"].contains(&k.as_str())) {return Err("Choose only PDF resolution and page range.".into());}
    let dpi=value["dpi"].as_f64().filter(|n|n.is_finite()&&(12.0..=600.0).contains(n)).ok_or("Set PDF resolution between 12 and 600 DPI.")? as f32;
    let pages=value["pages"].as_array().filter(|a|a.len()==2).ok_or("Choose an inclusive PDF page range.")?;
    let first=pages[0].as_u64().filter(|n|(1..=100000).contains(n)).ok_or("Choose a first PDF page from 1 to 100000.")?;
    let last=pages[1].as_u64().filter(|n|*n>=first&&*n<=100000&&*n-first<16).ok_or("Choose one to sixteen PDF pages in order.")?;
    Ok((dpi,(first as u32,last as u32)))
}

pub fn open(engine:&mut Headless,_root:&Path,params:&Value)->Result<Value,String> {open_policy(engine,params,false)}
pub fn open_owned(engine:&mut Headless,_root:&Path,params:&Value)->Result<Value,String> {
    if !photocraft_raster::spill::owned_configured(){return Err("Configure the fresh isolated worker's owned scratch before opening a large original.".into())}
    photocraft_raster::spill::owned_health()?;
    if params.as_object().is_none_or(|p|p.keys().any(|k|!["path","identity","demosaic","pdf"].contains(&k.as_str())))||params["identity"].as_object().is_none_or(|p|p.len()!=6)||params["identity"]["version"]!=1||["dev","ino","size","mtimeNs","ctimeNs"].iter().any(|k|params["identity"][k].as_str().is_none()){
        return Err("Supply the owned original path, complete versioned file identity and existing import options.".into())
    }
    open_policy(engine,params,true)
}
fn open_policy(engine:&mut Headless,params:&Value,owned:bool)->Result<Value,String> {
    let name=params["path"].as_str().ok_or("Choose a retained local image before decoding.")?;
    let method=params.get("demosaic").map_or(Some("ahd"),Value::as_str).ok_or("Choose an explicit RAW demosaic method.")?;
    let demosaic=photocraft_io::raw::Demosaic::from_id(method).ok_or("Choose AHD, MHC or bilinear RAW decoding.")?;
    let (dpi,pages)=pdf_options(params)?;
    let native=Path::new(name).extension().and_then(|s|s.to_str()).is_some_and(|s|s.eq_ignore_ascii_case(photocraft_format::EXTENSION));
    let (mut raw,mut pdf)=(false,false);
    let options=photocraft_io::ImportOptions{demosaic,pdf_dpi:dpi,flat_max_pixel_bytes:crate::import_admission::FLAT_PIXEL_BYTES,..Default::default()};
    let mut opened=engine.open_with_options_checked(Path::new(name),&options,|file,options|{
        let length=file.metadata().map_err(|error|AutomationError::Io(error.to_string()))?.len();
        const SOURCE_BYTES:u64=128<<20;
        if !owned&&length>SOURCE_BYTES{return Err(AutomationError::BadRequest("Choose a regular native image/project at or below 128 MiB for this workflow.".into()));}
        if owned&&crate::retained_source::identity(file)?!=params["identity"]{return Err(AutomationError::BadRequest("The owned original identity changed after hashing; verify its retained snapshot again before decoding.".into()))}
        let mut prefix=vec![0u8;length.min(26) as usize];
        file.read_exact(&mut prefix).map_err(|error|AutomationError::Io(error.to_string()))?;
        if owned{
            crate::import_admission::owned_header(&prefix,length).map_err(AutomationError::BadRequest)?;
            if params.get("pdf").is_some(){return Err(AutomationError::BadRequest("Use PDF options only with the existing PDF import route.".into()))}
            options.psd_max_pixel_bytes=2<<30;
        }else if native{
            // The checked native ZIP loader reads only metadata and referenced blobs from this same file.
        }else if prefix.starts_with(b"8BPS"){
            crate::import_admission::check_psd(&prefix).map_err(AutomationError::BadRequest)?;
        }else{
            file.rewind().map_err(|error|AutomationError::Io(error.to_string()))?;
            let mut bytes=Vec::new();
            file.take(SOURCE_BYTES+1).read_to_end(&mut bytes).map_err(|error|AutomationError::Io(error.to_string()))?;
            if bytes.len() as u64>SOURCE_BYTES{return Err(AutomationError::BadRequest("Keep this local source at or below 128 MiB.".into()));}
            raw=photocraft_io::raw::is_raw(&bytes);
            if !raw{crate::import_admission::check(&bytes).map_err(AutomationError::BadRequest)?;}
            pdf=bytes.starts_with(b"%PDF-")||(Path::new(name).extension().and_then(|s|s.to_str()).is_some_and(|s|s.eq_ignore_ascii_case("pdf"))&&photocraft_codecs::detect(&bytes).is_none());
        }
        if params.get("pdf").is_some()&&!pdf{return Err(AutomationError::BadRequest("Choose a PDF source before setting PDF page options.".into()));}
        options.pdf_pages=pdf.then_some(pages);
        options.flat_max_pixel_bytes=if pdf{256<<20}else{crate::import_admission::FLAT_PIXEL_BYTES};
        Ok(())
    }).map_err(|error|error.to_string())?;
    if pdf {
        let doc=&engine.session.active().ok_or("Restore the imported PDF document.")?.doc;
        let actual=doc.resolution_dpi;let last=pages.0+doc.artboards().len() as u32-1;
        if last!=pages.1 {
            let warning=json!(format!("PDF pages {}–{} were requested; the source ends at page {last}. Review the actual imported pages before opening.",pages.0,pages.1));
            if let Some(warnings)=opened["warnings"].as_array_mut(){warnings.push(warning);}else{opened["warnings"]=json!([warning]);}
        }
        let warning=json!("PDF pages were rendered as 8-bit RGB raster layers. Editable text, vector objects and print separations are not retained; the original PDF bytes remain saved.");
        if let Some(warnings)=opened["warnings"].as_array_mut(){warnings.push(warning);}else{opened["warnings"]=json!([warning]);}
        opened["pdfImport"]=json!({"dpi":dpi,"pages":[pages.0,last],"actualDpi":actual});
    }
    if raw {
        let warnings=opened["warnings"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect::<Vec<_>>();
        let actual=photocraft_io::raw::developed_demosaic(&warnings);opened["rawDecode"]=json!({"demosaic":actual.unwrap_or(demosaic).id(),"stage":if actual.is_some() {"sensor"} else {"preview"}});
    }
    Ok(opened)
}


#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn capability_streamed_psd_preflight_preserves_identity_scope_and_open_semantics(){
        use std::{fs,io::{Seek,SeekFrom,Write},panic::{catch_unwind,AssertUnwindSafe}};
        use photocraft_automation::AuthorizedWorkspace;
        let root=std::env::temp_dir().join(format!("canvas-capability-import-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let inside=root.join("inside");fs::create_dir_all(&inside).unwrap();
        let mut bytes=Vec::new();bytes.extend_from_slice(b"8BPS");bytes.extend_from_slice(&1u16.to_be_bytes());bytes.extend_from_slice(&[0;6]);bytes.extend_from_slice(&3u16.to_be_bytes());bytes.extend_from_slice(&1u32.to_be_bytes());bytes.extend_from_slice(&2u32.to_be_bytes());bytes.extend_from_slice(&8u16.to_be_bytes());bytes.extend_from_slice(&3u16.to_be_bytes());bytes.extend_from_slice(&[0;12]);bytes.extend_from_slice(&[0,0]);bytes.extend_from_slice(&[255,0,0,255,0,0]);
        let source=inside.join("source.psd");fs::write(&source,&bytes).unwrap();let outside=root.join("outside.psd");fs::write(&outside,&bytes).unwrap();
        let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&inside),Some(&inside)).unwrap());
        let result=catch_unwind(AssertUnwindSafe(||{
            // Leave the borrowed cursor at EOF: the checked opener must restore it.
            let opened=engine.open_with_options_checked(&source,&Default::default(),|file,_|{file.seek(SeekFrom::End(0)).map_err(|e|AutomationError::Io(e.to_string()))?;Ok(())}).unwrap();
            assert_eq!(opened["width"],2);assert_eq!(opened["height"],1);assert_eq!(engine.session.documents().len(),1);
            let mut called=false;
            assert!(engine.open_with_options_checked(&outside,&Default::default(),|_,_|{called=true;Ok(())}).is_err());assert!(!called);
            assert!(engine.open_with_options_checked(&inside.join("../outside.psd"),&Default::default(),|_,_|Ok(())).is_err());
            #[cfg(unix)]{
                let link=inside.join("escape.psd");std::os::unix::fs::symlink(&outside,&link).unwrap();assert!(engine.open_with_options_checked(&link,&Default::default(),|_,_|Ok(())).is_err());
            }
            let before=engine.session.documents().len();
            let changed=engine.open_with_options_checked(&source,&Default::default(),|_,_|{
                let mut writer=fs::OpenOptions::new().write(true).open(&source).map_err(|e|AutomationError::Io(e.to_string()))?;
                writer.seek(SeekFrom::End(-1)).map_err(|e|AutomationError::Io(e.to_string()))?;writer.write_all(&[7]).map_err(|e|AutomationError::Io(e.to_string()))?;writer.sync_all().map_err(|e|AutomationError::Io(e.to_string()))?;Ok(())
            }).err().expect("Refuse an identity-changing preflight");
            assert!(changed.to_string().contains("changed"));assert_eq!(engine.session.documents().len(),before);
            let mut oversized=bytes.clone();oversized[18..22].copy_from_slice(&8192u32.to_be_bytes());let large=inside.join("oversized.psd");fs::write(&large,oversized).unwrap();
            let error=open(&mut engine,&inside,&json!({"path":large})).unwrap_err();assert!(error.contains("4096"));assert_eq!(engine.session.documents().len(),before);
            #[cfg(target_os="linux")]
            for entry in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(target)=fs::read_link(entry.unwrap().path()){assert!(target!=source&&target!=outside&&target!=large,"Close every owned source file descriptor after success or failure");}}
        }));
        drop(engine);fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
    }
    #[test]
    fn capability_directory_checkpoint_opens_through_bounded_pinned_source_without_implicit_save(){
        use std::{fs,panic::{catch_unwind,AssertUnwindSafe}};
        use photocraft_automation::AuthorizedWorkspace;
        use photocraft_doc::{Document,Layer,LayerContent,Size,ColorMode,SampleType};
        let root=std::env::temp_dir().join(format!("canvas-directory-checkpoint-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let inside=root.join("inside");let outside=root.join("outside");fs::create_dir_all(&inside).unwrap();fs::create_dir_all(&outside).unwrap();
        let bundle=inside.join("retained.pcraft");
        let mut original=Document::new("Retained tiled checkpoint",Size::new(32,24),ColorMode::Rgb,SampleType::U8);
        let mut layer=Layer::raster("Exact retained pixels",original.pixel_format());
        if let LayerContent::Raster(surface)=&mut layer.content{surface.fill_rect(photocraft_geom::Rect::new(3,2,17,13),&[0.25,0.5,0.75,1.0]);}
        original.layers.push(layer);
        photocraft_format::PcraftWriter::new().save_dir(&original,&bundle,&Default::default()).unwrap();
        let manifest=fs::read(bundle.join("manifest.json")).unwrap();
        photocraft_format::PcraftWriter::new().save_dir(&original,&outside.join("external.pcraft"),&Default::default()).unwrap();
        let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&inside),Some(&inside)).unwrap());
        let main=Document::new("Preserve current user document",Size::new(7,5),ColorMode::Rgb,SampleType::F32);engine.session.add_document(main.clone(),None);
        let result=catch_unwind(AssertUnwindSafe(||{
            let opened=engine.open(&bundle).expect("Connect the pinned capability directory ByteSource to ordinary Headless open");
            assert_eq!(opened["index"],1);assert_eq!(opened["width"],32);assert_eq!(opened["height"],24);
            let loaded=&engine.session.documents()[1];assert!(loaded.path.is_none(),"A directory must require explicit Save As instead of replacing the source");
            assert_eq!(loaded.doc.id,original.id);assert_eq!(loaded.doc.layers[0].id,original.layers[0].id);
            assert!(loaded.doc.as_ref()==&original,"Keep native ids, pixels, frame and metadata through the pinned loader");
            assert!(engine.save(Some(1),None,None,&Default::default()).is_err());assert_eq!(fs::read(bundle.join("manifest.json")).unwrap(),manifest);
            engine.close(Some(1)).unwrap();assert!(engine.session.documents()[0].doc.as_ref()==&main);
            let count=engine.session.documents().len();
            assert!(engine.open(&outside.join("external.pcraft")).is_err());assert!(engine.open(&inside.join("../outside/external.pcraft")).is_err());
            let mut callback=false;assert!(engine.open_with_options_checked(&bundle,&Default::default(),|_,_|{callback=true;Ok(())}).is_err());assert!(!callback,"Borrowed regular-file preflight must not be bypassed by directory support");
            #[cfg(unix)]{
                std::os::unix::fs::symlink(outside.join("external.pcraft"),inside.join("escape.pcraft")).unwrap();assert!(engine.open(&inside.join("escape.pcraft")).is_err());
                let malformed=inside.join("malformed.pcraft");fs::create_dir(&malformed).unwrap();std::os::unix::fs::symlink(outside.join("external.pcraft/manifest.json"),malformed.join("manifest.json")).unwrap();assert!(engine.open(&malformed).is_err());
            }
            assert_eq!(engine.session.documents().len(),count);assert!(engine.session.documents()[0].doc.as_ref()==&main);
            #[cfg(target_os="linux")]
            for entry in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(target)=fs::read_link(entry.unwrap().path()){assert!(!target.starts_with(&bundle),"Close every temporary directory/blob handle after loading");}}
        }));
        drop(engine);fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
    }

    struct ChunkedArchive {
        bytes: Vec<u8>,
        max_read: std::cell::Cell<usize>,
        total: std::cell::Cell<usize>,
        visible: std::cell::Cell<usize>,
        interrupt: std::cell::Cell<bool>,
    }
    impl ChunkedArchive {
        fn new(bytes: Vec<u8>) -> Self {
            let visible=bytes.len();
            Self{bytes,max_read:std::cell::Cell::new(0),total:std::cell::Cell::new(0),visible:std::cell::Cell::new(visible),interrupt:std::cell::Cell::new(true)}
        }
    }
    impl photocraft_format::zip::ReadAt for ChunkedArchive {
        fn len(&self)->usize{self.bytes.len()}
        fn read_at(&self,offset:usize,out:&mut[u8])->std::io::Result<usize>{
            if self.interrupt.replace(false){return Err(std::io::ErrorKind::Interrupted.into());}
            self.max_read.set(self.max_read.get().max(out.len()));
            let n=out.len().min(97).min(self.visible.get().saturating_sub(offset));
            if n>0 {out[..n].copy_from_slice(&self.bytes[offset..offset+n]);}
            self.total.set(self.total.get()+n);Ok(n)
        }
    }
    fn archive_bytes()->Vec<u8>{
        let mut writer=photocraft_format::zip::ZipWriter::new();
        writer.add("manifest.json",b"first exact manifest").unwrap();
        writer.add("manifest.json",b"second duplicate is not selected").unwrap();
        writer.add("unused", &vec![7;2<<20]).unwrap();
        writer.finish().unwrap()
    }
    #[test]
    fn positional_zip_reads_only_requested_entries_and_matches_borrowed_bytes(){
        use photocraft_format::zip::ZipReader;
        let source=ChunkedArchive::new(archive_bytes());
        let borrowed=ZipReader::new(&source.bytes).unwrap();
        let positional=ZipReader::from_read_at(&source).unwrap();
        assert_eq!(positional.entries.iter().map(|e|&e.name).collect::<Vec<_>>(),borrowed.entries.iter().map(|e|&e.name).collect::<Vec<_>>());
        assert_eq!(positional.read_by_name("manifest.json",100).unwrap(),borrowed.read_by_name("manifest.json",100).unwrap());
        assert_eq!(positional.read_by_name("manifest.json",100).unwrap(),b"first exact manifest");
        assert!(positional.read_by_name("MANIFEST.JSON",100).is_err());
        let before=source.total.get();assert!(positional.read_by_name("unused",16).is_err());
        assert_eq!(source.total.get(),before,"Reject oversized entry before reading its body");
        assert!(source.total.get()<70000,"Do not materialize an unreferenced two-MiB ZIP entry");
        assert!(source.max_read.get()<=65557,"Use bounded tail, metadata and entry reads");
    }
    #[test]
    fn positional_zip_preserves_crc_truncation_and_header_rejections(){
        use photocraft_format::zip::ZipReader;
        let good=archive_bytes();
        let central=u32::from_le_bytes(good[good.len()-6..good.len()-2].try_into().unwrap()) as usize;
        for (offset,mask) in [(0,1),(central,1),(central+8,1),(central+16,1),(central+42,128)]{
            let mut bytes=good.clone();bytes[offset]^=mask;
            let source=ChunkedArchive::new(bytes.clone());
            let bytes_result=ZipReader::new(&bytes).and_then(|z|z.read_by_name("manifest.json",100));
            let file_result=ZipReader::from_read_at(&source).and_then(|z|z.read_by_name("manifest.json",100));
            assert!(bytes_result.is_err()&&file_result.is_err(),"Reject corrupted field at {offset} on both source kinds");
        }
        for cut in [0,1,21,good.len()-1]{
            let source=ChunkedArchive::new(good[..cut].to_vec());
            assert!(ZipReader::from_read_at(&source).is_err());
        }
        let source=ChunkedArchive::new(good);
        let reader=ZipReader::from_read_at(&source).unwrap();
        source.visible.set(32);
        assert!(reader.read_by_name("manifest.json",100).is_err(),"Refuse a source truncated after its index was read");
    }

    #[test]
    fn positional_zip_deflate_crc_surplus_and_truncated_stream_match_byte_oracles(){
        use photocraft_format::zip::{ZipReader,ZipWriter,crc32};
        // Raw DEFLATE: one final uncompressed block containing "hello".
        let raw=[1,5,0,250,255,b'h',b'e',b'l',b'l',b'o'];
        let mut writer=ZipWriter::new();writer.add("manifest.json",&raw).unwrap();
        let mut bytes=writer.finish().unwrap();
        let central=u32::from_le_bytes(bytes[bytes.len()-6..bytes.len()-2].try_into().unwrap()) as usize;
        for offset in [8,central+10]{bytes[offset..offset+2].copy_from_slice(&8u16.to_le_bytes());}
        for offset in [14,central+16]{bytes[offset..offset+4].copy_from_slice(&crc32(b"hello").to_le_bytes());}
        for offset in [22,central+24]{bytes[offset..offset+4].copy_from_slice(&5u32.to_le_bytes());}
        for candidate in [bytes.clone()]{
            let source=ChunkedArchive::new(candidate.clone());
            assert_eq!(ZipReader::new(&candidate).unwrap().read_by_name("manifest.json",5).unwrap(),b"hello");
            assert_eq!(ZipReader::from_read_at(&source).unwrap().read_by_name("manifest.json",5).unwrap(),b"hello");
        }
        for declared in [0,1,4,6,u32::MAX]{
            let mut forged=bytes.clone();
            for offset in [22,central+24]{forged[offset..offset+4].copy_from_slice(&declared.to_le_bytes());}
            let source=ChunkedArchive::new(forged.clone());
            assert!(ZipReader::new(&forged).unwrap().read_by_name("manifest.json",16).is_err());
            assert!(ZipReader::from_read_at(&source).unwrap().read_by_name("manifest.json",16).is_err());
        }
        for cut in 0..raw.len(){
            let mut truncated=bytes.clone();
            for offset in [18,central+20]{truncated[offset..offset+4].copy_from_slice(&(cut as u32).to_le_bytes());}
            let source=ChunkedArchive::new(truncated.clone());
            assert!(ZipReader::new(&truncated).unwrap().read_by_name("manifest.json",5).is_err(),"Reject incomplete byte DEFLATE at {cut}");
            assert!(ZipReader::from_read_at(&source).unwrap().read_by_name("manifest.json",5).is_err(),"Reject incomplete positional DEFLATE at {cut}");
        }
        let mut corrupt=bytes;corrupt[central+16]^=1;
        let source=ChunkedArchive::new(corrupt.clone());
        assert!(ZipReader::new(&corrupt).unwrap().read_by_name("manifest.json",5).unwrap_err().to_string().contains("CRC"));
        assert!(ZipReader::from_read_at(&source).unwrap().read_by_name("manifest.json",5).unwrap_err().to_string().contains("CRC"));
    }
    #[test]
    fn positional_native_checkpoint_preserves_document_cursor_capability_and_fd_cleanup(){
        use std::{fs,io::{Seek,SeekFrom},panic::{catch_unwind,AssertUnwindSafe}};
        use photocraft_automation::AuthorizedWorkspace;
        use photocraft_doc::{Document,Layer,LayerContent,Size,ColorMode,SampleType};
        let root=std::env::temp_dir().join(format!("canvas-positional-pcraft-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let inside=root.join("inside");fs::create_dir_all(&inside).unwrap();
        let mut original=Document::new("Read exact checkpoint",Size::new(32,24),ColorMode::Rgb,SampleType::F32);
        let mut layer=Layer::raster("Exact HDR and fractional alpha",original.pixel_format());
        if let LayerContent::Raster(surface)=&mut layer.content{surface.fill_rect(photocraft_geom::Rect::new(3,2,17,13),&[1.25,0.5,0.75,0.375]);}
        original.layers.push(layer);
        let mut zip=photocraft_format::PcraftWriter::new();
        let bytes=zip.save_zip(&original,&Default::default()).unwrap().0;
        let source=inside.join("source.PCRAFT");fs::write(&source,&bytes).unwrap();let outside=root.join("outside.pcraft");fs::write(&outside,&bytes).unwrap();
        let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&inside),Some(&inside)).unwrap());
        let main=Document::new("Keep current main",Size::new(7,5),ColorMode::Rgb,SampleType::U8);engine.session.add_document(main.clone(),None);
        let result=catch_unwind(AssertUnwindSafe(||{
            let mut file=fs::File::open(&source).unwrap();file.seek(SeekFrom::Start(7)).unwrap();
            let loaded=photocraft_format::load_from_file(&file,&Default::default()).unwrap();
            assert!(loaded==original);assert_eq!(file.stream_position().unwrap(),7,"Do not change the caller-owned file cursor");drop(file);
            let opened=open(&mut engine,&inside,&json!({"path":source})).unwrap();assert_eq!(opened["index"],1);
            assert!(engine.session.documents()[1].doc.as_ref()==&original);engine.close(Some(1)).unwrap();
            assert!(open(&mut engine,&inside,&json!({"path":outside})).is_err());
            assert!(open(&mut engine,&inside,&json!({"path":inside.join("../outside.pcraft")})).is_err());
            let count=engine.session.documents().len();
            let changed=engine.open_with_options_checked(&source,&Default::default(),|_,_|{let mut changed=bytes.clone();changed[0]^=1;fs::write(&source,changed).map_err(|e|AutomationError::Io(e.to_string()))?;Ok(())});
            assert!(changed.is_err());assert_eq!(engine.session.documents().len(),count);
            assert!(engine.session.documents()[0].doc.as_ref()==&main);
            #[cfg(target_os="linux")]
            for entry in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(target)=fs::read_link(entry.unwrap().path()){assert!(target!=source&&target!=outside,"Close source descriptors on success, refusal and mutation");}}
        }));
        drop(engine);fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
    }

    #[test]
    fn streamed_checkpoint_atomic_failures_hold_owned_temp_and_preserve_publication_outcomes(){
        use std::{fs,io::{self,Write,Seek},cell::RefCell,panic::{catch_unwind,AssertUnwindSafe}};
        use photocraft_format::{PcraftWriter,atomic::{self,AtomicFs,RealFs,RenameRetry,StreamWriter}};
        struct Partial<'a>{file:&'a mut fs::File,left:usize}
        impl Write for Partial<'_>{
            fn write(&mut self,bytes:&[u8])->io::Result<usize>{if self.left==0{return Err(io::Error::new(io::ErrorKind::StorageFull,"owned partial native stream"));}let n=bytes.len().min(self.left);let n=self.file.write(&bytes[..n])?;self.left-=n;Ok(n)}
            fn flush(&mut self)->io::Result<()>{self.file.flush()}
        }
        impl Seek for Partial<'_>{fn seek(&mut self,at:io::SeekFrom)->io::Result<u64>{self.file.seek(at)}}
        struct Fault{phase:&'static str,held:RefCell<Option<fs::File>>,temps:RefCell<Vec<std::path::PathBuf>>}
        impl AtomicFs for Fault{
            fn write_new(&self,path:&Path,bytes:&[u8])->io::Result<()>{RealFs.write_new(path,bytes)}
            fn write_new_stream(&self,path:&Path,write:&mut StreamWriter<'_>)->io::Result<()>{
                self.temps.borrow_mut().push(path.to_owned());
                let mut file=fs::OpenOptions::new().write(true).create_new(true).open(path)?;
                if self.phase=="write"{return write(&mut Partial{file:&mut file,left:128});}
                write(&mut file)?;file.sync_all()?;
                if self.phase=="close"{*self.held.borrow_mut()=Some(file);return Err(io::Error::other("Keep owned native temporary until close confirmation"));}
                drop(file);Ok(())
            }
            fn rename(&self,from:&Path,to:&Path)->io::Result<()>{if self.phase=="rename"{Err(io::Error::other("owned rename refused"))}else{RealFs.rename(from,to)}}
            fn remove(&self,path:&Path)->io::Result<()>{if self.held.borrow().is_some(){Err(io::Error::other("Keep the file while its owned descriptor is unconfirmed"))}else{RealFs.remove(path)}}
            fn sync_dir(&self,path:&Path)->io::Result<()>{if self.phase=="sync"{Err(io::Error::other("owned publication sync unconfirmed"))}else{RealFs.sync_dir(path)}}
            fn copy_metadata(&self,from:&Path,to:&Path)->io::Result<()>{RealFs.copy_metadata(from,to)}
        }
        let root=std::env::temp_dir().join(format!("canvas-stream-atomic-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();
        let doc=photocraft_doc::Document::new("Preserve source",photocraft_geom::Size::new(2,1),photocraft_color::ColorMode::Rgb,photocraft_color::SampleType::F32);
        let original=doc.clone();let expected=PcraftWriter::new().save_zip(&doc,&Default::default()).unwrap().0;
        let result=catch_unwind(AssertUnwindSafe(||{
            for phase in ["write","close","rename","sync"]{
                let target=root.join(format!("{phase}.pcraft"));fs::write(&target,b"previous durable source").unwrap();
                let fault=Fault{phase,held:RefCell::new(None),temps:RefCell::new(Vec::new())};
                let error=atomic::atomic_write_stream_with(&fault,RenameRetry::platform(),&target,&mut|out|{PcraftWriter::new().save_zip_stream(&doc,&Default::default(),out).map(|_|()).map_err(io::Error::other)}).unwrap_err();
                assert!(doc==original);
                if phase=="sync"{assert_eq!(fs::read(&target).unwrap(),expected);assert!(error.to_string().contains("written"),"Do not claim the previous file is unchanged after publication");}
                else{assert_eq!(fs::read(&target).unwrap(),b"previous durable source");}
                if phase=="close"{
                    let temp=fault.temps.borrow()[0].clone();assert!(temp.exists());assert!(fault.held.borrow().is_some());
                    #[cfg(target_os="linux")]
                    assert!(fs::read_dir("/proc/self/fd").unwrap().any(|e|fs::read_link(e.unwrap().path()).is_ok_and(|p|p==temp)),"Retain the exact owned descriptor during the cleanup hold");
                    drop(fault.held.borrow_mut().take());fault.remove(&temp).unwrap();
                }
                for temp in fault.temps.borrow().iter(){assert!(!temp.exists(),"Remove only confirmed closed owned temporaries");}
                PcraftWriter::new().save_path(&doc,&target,&Default::default()).unwrap();assert_eq!(fs::read(&target).unwrap(),expected);
            }
            #[cfg(target_os="linux")]
            for entry in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(path)=fs::read_link(entry.unwrap().path()){assert!(!path.starts_with(&root));}}
        }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
    }

    #[test]
    fn capability_stream_output_recovers_exact_descriptors_temporaries_and_publication_without_replay(){
        use std::{fs,io,cell::Cell,panic::{catch_unwind,AssertUnwindSafe}};
        use photocraft_automation::{AuthorizedWorkspace,OutputHooks,OutputStage};
        use photocraft_format::PcraftWriter;
        struct Fault{stage:Option<OutputStage>,close:bool,unsupported:bool,calls:Cell<usize>}
        impl OutputHooks for Fault{
            fn stage(&self,stage:OutputStage)->io::Result<()>{
                if self.stage==Some(stage){self.calls.set(self.calls.get()+1);return Err(io::Error::new(if self.unsupported{io::ErrorKind::Unsupported}else{io::ErrorKind::Other},format!("owned phase {stage:?} needs recovery")));}
                Ok(())
            }
            fn close(&self,file:&mut Option<fs::File>)->io::Result<()>{if self.close{return Err(io::Error::other("Keep the exact owned descriptor until close is confirmed"));}drop(file.take());Ok(())}
        }
        let root=std::env::temp_dir().join(format!("canvas-cap-stream-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();
        let doc=photocraft_doc::Document::new("Exact output",photocraft_geom::Size::new(2,1),photocraft_color::ColorMode::Rgb,photocraft_color::SampleType::F32);
        let expected=PcraftWriter::new().save_zip(&doc,&Default::default()).unwrap().0;
        let result=catch_unwind(AssertUnwindSafe(||{
            for (number,(stage,close)) in [(None,true),(Some(OutputStage::OpenDirectory),false),(Some(OutputStage::SyncDirectory),false),(Some(OutputStage::AfterRename),false)].into_iter().enumerate(){
                let folder=root.join(number.to_string());fs::create_dir(&folder).unwrap();let target=folder.join("output.pcraft");fs::write(&target,b"previous durable bytes").unwrap();
                let workspace=AuthorizedWorkspace::new(Some(&folder),Some(&folder)).unwrap();let mut headless=Headless::with_workspace(workspace.clone());
                let main=photocraft_doc::Document::new("Keep main document",photocraft_geom::Size::new(7,5),photocraft_color::ColorMode::Rgb,photocraft_color::SampleType::U8);headless.session.add_document(main.clone(),None);let session=headless.session_list();
                let fault=Fault{stage,close,unsupported:false,calls:Cell::new(0)};
                assert!(workspace.write_stream_with("output.pcraft",&mut|out|PcraftWriter::new().save_zip_stream(&doc,&Default::default(),out).map(|_|()).map_err(io::Error::other),&fault).is_err());
                assert!(workspace.cleanup_pending());assert!(headless.workspace_cleanup_pending());
                let files=fs::read_dir(&folder).unwrap().map(|f|f.unwrap().path()).collect::<Vec<_>>();
                if close{
                    assert_eq!(fs::read(&target).unwrap(),b"previous durable bytes");assert_eq!(files.len(),2);
                    #[cfg(target_os="linux")]
                    assert!(fs::read_dir("/proc/self/fd").unwrap().any(|e|fs::read_link(e.unwrap().path()).is_ok_and(|p|p.starts_with(&folder)&&p!=target)),"Do not unlink the retained live native descriptor");
                }else{assert_eq!(fs::read(&target).unwrap(),expected);assert_eq!(files.len(),1);}
                let mut reply=json!({"id":1,"ok":false,"error":"owned write failed"});crate::attach_cleanup_pending(&headless,&mut reply);assert_eq!(reply["error"]["code"],"CANVAS_NATIVE_CLEANUP_PENDING");
                let mut batch=json!({"ok":true,"result":{"failed":1,"results":[{"ok":false,"error":"write failed"}]}});crate::attach_cleanup_pending(&headless,&mut batch);assert_eq!(batch["ok"],false);assert_eq!(batch["error"]["code"],"CANVAS_NATIVE_CLEANUP_PENDING");

                headless.retry_workspace_cleanup().unwrap();assert!(!workspace.cleanup_pending());assert_eq!(headless.session_list(),session);assert!(headless.session.documents()[0].doc.as_ref()==&main);
                assert_eq!(fs::read_dir(&folder).unwrap().count(),1);
                headless.retry_workspace_cleanup().unwrap();assert_eq!(fs::read_dir(&folder).unwrap().count(),1,"Recovery must not replay a write or rename");
                let mut ordinary=json!({"ok":false,"error":"CANVAS_NATIVE_CLEANUP_PENDING user text"});crate::attach_cleanup_pending(&headless,&mut ordinary);assert!(ordinary["error"].is_string(),"Only actual ownership state can emit the structured code");
                #[cfg(target_os="linux")]
                for entry in fs::read_dir("/proc/self/fd").unwrap(){if let Ok(path)=fs::read_link(entry.unwrap().path()){assert!(!path.starts_with(&folder)||path==folder,"Close every owned output handle before clearing recovery");}}
            }
            let folder=root.join("panic");fs::create_dir(&folder).unwrap();let workspace=AuthorizedWorkspace::new(Some(&folder),Some(&folder)).unwrap();fs::write(folder.join("output.pcraft"),b"keep previous native output").unwrap();
            let fault=Fault{stage:None,close:true,unsupported:false,calls:Cell::new(0)};
            let error=workspace.write_stream_with("output.pcraft",&mut|_|panic!("isolated owned native encoder failure"),&fault).unwrap_err();
            assert!(error.to_string().contains("panicked"));assert!(workspace.cleanup_pending());assert_eq!(fs::read(folder.join("output.pcraft")).unwrap(),b"keep previous native output");
            workspace.retry_owned_cleanup().unwrap();assert!(!workspace.cleanup_pending());assert_eq!(fs::read_dir(&folder).unwrap().count(),1);
            let folder=root.join("unlink");fs::create_dir(&folder).unwrap();let workspace=AuthorizedWorkspace::new(Some(&folder),Some(&folder)).unwrap();let target=folder.join("output.pcraft");fs::write(&target,b"old").unwrap();
            let fault=Fault{stage:Some(OutputStage::Remove),close:false,unsupported:false,calls:Cell::new(0)};
            assert!(workspace.write_stream_with("output.pcraft",&mut|_|Err(io::Error::other("owned encode failure")),&fault).is_err());assert!(workspace.cleanup_pending());assert_eq!(fs::read(&target).unwrap(),b"old");
            let temp=fs::read_dir(&folder).unwrap().map(|f|f.unwrap().path()).find(|p|p!=&target).unwrap();let moved=folder.join("retained-owned-copy");fs::rename(&temp,&moved).unwrap();fs::write(&temp,b"foreign synthetic data").unwrap();
            assert!(workspace.retry_owned_cleanup().is_err());assert!(workspace.cleanup_pending());assert_eq!(fs::read(&temp).unwrap(),b"foreign synthetic data");assert!(moved.exists());
            fs::remove_file(&temp).unwrap();workspace.retry_owned_cleanup().unwrap();assert!(!workspace.cleanup_pending());assert!(moved.exists(),"Never search for and delete an owned file moved to another name");
            struct MoveParent{at:OutputStage,parent:std::path::PathBuf,moved:std::path::PathBuf,done:Cell<bool>}
            impl OutputHooks for MoveParent{
                fn stage(&self,stage:OutputStage)->io::Result<()>{
                    if stage==self.at&&!self.done.replace(true){
                        fs::rename(&self.parent,&self.moved)?;fs::create_dir(&self.parent)?;fs::write(self.parent.join("foreign.txt"),b"keep replacement namespace")?;
                        if self.at==OutputStage::AfterRename{return Err(io::Error::other("publication reply unconfirmed after parent moved"));}
                    }
                    Ok(())
                }
            }
            for (name,at) in [("before-publication",OutputStage::Rename),("after-publication",OutputStage::AfterRename)]{
                let parent=root.join(name);let moved=root.join(format!("{name}-held"));fs::create_dir(&parent).unwrap();fs::write(parent.join("output.pcraft"),b"old durable bytes").unwrap();
                let workspace=AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();let hook=MoveParent{at,parent:parent.clone(),moved:moved.clone(),done:Cell::new(false)};
                assert!(workspace.write_stream_with(&format!("{name}/output.pcraft"),&mut|out|PcraftWriter::new().save_zip_stream(&doc,&Default::default(),out).map(|_|()).map_err(io::Error::other),&hook).is_err());
                workspace.retry_owned_cleanup().unwrap();assert!(!workspace.cleanup_pending());
                assert_eq!(fs::read(parent.join("foreign.txt")).unwrap(),b"keep replacement namespace");assert_eq!(fs::read_dir(&parent).unwrap().count(),1,"Do not create or unlink payloads in the replacement namespace");
                assert_eq!(fs::read_dir(&moved).unwrap().count(),1,"Recover only the original held directory, not its former pathname");
                assert_eq!(fs::read(moved.join("output.pcraft")).unwrap(),if at==OutputStage::Rename{b"old durable bytes".to_vec()}else{expected.clone()});
            }
            struct DeniedDirectory;
            impl OutputHooks for DeniedDirectory{fn stage(&self,stage:OutputStage)->io::Result<()>{if stage==OutputStage::OpenDirectory{Err(io::ErrorKind::PermissionDenied.into())}else{Ok(())}}}
            let folder=root.join("denied-directory");fs::create_dir(&folder).unwrap();let workspace=AuthorizedWorkspace::new(Some(&folder),Some(&folder)).unwrap();
            assert!(workspace.write_stream_with("output.pcraft",&mut|out|PcraftWriter::new().save_zip_stream(&doc,&Default::default(),out).map(|_|()).map_err(io::Error::other),&DeniedDirectory).is_err());assert!(workspace.cleanup_pending());assert_eq!(fs::read(folder.join("output.pcraft")).unwrap(),expected);
            workspace.retry_owned_cleanup().unwrap();assert!(!workspace.cleanup_pending());
            let folder=root.join("unsupported");fs::create_dir(&folder).unwrap();let workspace=AuthorizedWorkspace::new(Some(&folder),Some(&folder)).unwrap();
            let fault=Fault{stage:Some(OutputStage::SyncDirectory),close:false,unsupported:true,calls:Cell::new(0)};
            workspace.write_stream_with("output.pcraft",&mut|out|PcraftWriter::new().save_zip_stream(&doc,&Default::default(),out).map(|_|()).map_err(io::Error::other),&fault).unwrap();assert!(!workspace.cleanup_pending());assert_eq!(fs::read(folder.join("output.pcraft")).unwrap(),expected);
        }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
    }

    #[test]
    fn same_path_atomic_save_keeps_old_readat_entries_valid_without_weakening_mutation_checks(){
        use std::{fs,io::{Seek,SeekFrom,Write},panic::{catch_unwind,AssertUnwindSafe}};
        use photocraft_automation::AuthorizedWorkspace;
        use photocraft_format::{PcraftWriter,zip::{ZipReader,ZipWriter,FileReadAt}};
        use photocraft_doc::{Document,Layer,LayerContent,Size,ColorMode,SampleType};
        let root=std::env::temp_dir().join(format!("canvas-same-source-save-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();let path=root.join("source.pcraft");
        let mut original=Document::new("source.pcraft",Size::new(32,24),ColorMode::Rgb,SampleType::F32);let mut layer=Layer::raster("Retained HDR pixels",original.pixel_format());if let LayerContent::Raster(surface)=&mut layer.content{surface.fill_rect(photocraft_geom::Rect::new(3,2,17,13),&[1.25,0.5,0.75,0.375]);}original.layers.push(layer);
        let native=PcraftWriter::new().save_zip(&original,&Default::default()).unwrap().0;let initial=ZipReader::new(&native).unwrap();let mut rebuilt=ZipWriter::new();
        for entry in &initial.entries{rebuilt.add(&entry.name,&initial.read(entry,128<<20).unwrap()).unwrap();}
        let proof_name="proof/uncached.bin";let proof=vec![42;2<<20];rebuilt.add(proof_name,&proof).unwrap();let bytes=rebuilt.finish().unwrap();fs::write(&path,&bytes).unwrap();
        let result=catch_unwind(AssertUnwindSafe(||{
            let held=fs::File::open(&path).unwrap();let mut mutator=fs::OpenOptions::new().read(true).write(true).open(&path).unwrap();
            let positional=FileReadAt::new(&held).unwrap();let reader=ZipReader::from_read_at(&positional).unwrap();
            let tile=reader.entries.iter().find(|entry|entry.name.starts_with("tiles/")).unwrap().name.clone();
            let expected_tile=ZipReader::new(&bytes).unwrap().read_by_name(&tile,2<<20).unwrap();
            let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());let main=Document::new("Keep main",Size::new(7,5),ColorMode::Rgb,SampleType::U8);engine.session.add_document(main.clone(),None);let session=engine.session_list();
            let opened=engine.open(&path).unwrap();let index=opened["index"].as_u64().unwrap() as usize;
            let expected_pixels=photocraft_automation::files::render_png(&original,0).unwrap();
            engine.save(Some(index),Some(&path),Some("pcraft"),&Default::default()).unwrap();
            #[cfg(unix)]{use std::os::unix::fs::MetadataExt;assert_eq!(held.metadata().unwrap().nlink(),0,"The first save unlinks the old pathname while the RO source fd stays valid");}
            assert_eq!(reader.read_by_name(proof_name,proof.len()).unwrap(),proof,"Fetch an uncached old payload through its held fd after replacement");
            assert_eq!(reader.read_by_name(&tile,2<<20).unwrap(),expected_tile);
            assert_eq!(photocraft_automation::files::render_png(engine.session.documents()[index].doc.as_ref(),0).unwrap(),expected_pixels);
            assert!(photocraft_format::load_from_file(&held,&Default::default()).unwrap()==original);
            engine.save(Some(index),None,None,&Default::default()).unwrap();
            assert!(photocraft_format::load_path(&path).unwrap()==original);assert_eq!(reader.read_by_name(&tile,2<<20).unwrap(),expected_tile);
            let offset=bytes.windows(proof_name.len()).position(|slice|slice==proof_name.as_bytes()).unwrap()+proof_name.len();mutator.seek(SeekFrom::Start(offset as u64)).unwrap();mutator.write_all(&[43]).unwrap();mutator.sync_all().unwrap();
            assert!(reader.read_by_name(proof_name,proof.len()).unwrap_err().to_string().contains("CRC"),"Still refuse actual in-place mutation of the held source inode");
            engine.close(Some(index)).unwrap();assert_eq!(engine.session_list(),session);assert!(engine.session.documents()[0].doc.as_ref()==&main);
            drop(reader);drop(positional);drop(mutator);drop(held);drop(engine);
        }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
    }
    #[test]
    fn pdf_choices_are_explicit_and_bounded() {
        assert_eq!(pdf_options(&json!({})).unwrap(),(300.,(1,1)));
        assert_eq!(pdf_options(&json!({"pdf":{"dpi":72.5,"pages":[2,4]}})).unwrap(),(72.5,(2,4)));
        for value in [json!(null),json!({"dpi":0,"pages":[1,1]}),json!({"dpi":601,"pages":[1,1]}),json!({"dpi":72,"pages":[0,1]}),json!({"dpi":72,"pages":[3,2]}),json!({"dpi":72,"pages":[1,17]}),json!({"dpi":72,"pages":[1.5,2]}),json!({"dpi":72,"pages":[1,1],"editable":true})] {
            assert!(pdf_options(&json!({"pdf":value})).is_err());
        }
    }
}
