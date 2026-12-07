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

pub fn open(engine:&mut Headless,_root:&Path,params:&Value)->Result<Value,String> {
    let name=params["path"].as_str().ok_or("Choose a retained local image before decoding.")?;
    let method=params.get("demosaic").map_or(Some("ahd"),Value::as_str).ok_or("Choose an explicit RAW demosaic method.")?;
    let demosaic=photocraft_io::raw::Demosaic::from_id(method).ok_or("Choose AHD, MHC or bilinear RAW decoding.")?;
    let (dpi,pages)=pdf_options(params)?;
    let (mut raw,mut pdf)=(false,false);
    let options=photocraft_io::ImportOptions{demosaic,pdf_dpi:dpi,flat_max_pixel_bytes:crate::import_admission::FLAT_PIXEL_BYTES,..Default::default()};
    let mut opened=engine.open_with_options_checked(Path::new(name),&options,|file,options|{
        let length=file.metadata().map_err(|error|AutomationError::Io(error.to_string()))?.len();
        const SOURCE_BYTES:u64=128<<20;
        if length>SOURCE_BYTES{return Err(AutomationError::BadRequest("Choose a regular native image/project at or below 128 MiB for this workflow.".into()));}
        let mut prefix=vec![0u8;length.min(26) as usize];
        file.read_exact(&mut prefix).map_err(|error|AutomationError::Io(error.to_string()))?;
        if prefix.starts_with(b"8BPS"){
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
    #[test]
    fn pdf_choices_are_explicit_and_bounded() {
        assert_eq!(pdf_options(&json!({})).unwrap(),(300.,(1,1)));
        assert_eq!(pdf_options(&json!({"pdf":{"dpi":72.5,"pages":[2,4]}})).unwrap(),(72.5,(2,4)));
        for value in [json!(null),json!({"dpi":0,"pages":[1,1]}),json!({"dpi":601,"pages":[1,1]}),json!({"dpi":72,"pages":[0,1]}),json!({"dpi":72,"pages":[3,2]}),json!({"dpi":72,"pages":[1,17]}),json!({"dpi":72,"pages":[1.5,2]}),json!({"dpi":72,"pages":[1,1],"editable":true})] {
            assert!(pdf_options(&json!({"pdf":value})).is_err());
        }
    }
}
