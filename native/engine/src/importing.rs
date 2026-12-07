use photocraft_automation::{AuthorizedWorkspace,Headless};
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

pub fn open(engine:&mut Headless,root:&Path,params:&Value)->Result<Value,String> {
    let name=params["path"].as_str().ok_or("Choose a retained local image before decoding.")?;
    let method=params.get("demosaic").map_or(Some("ahd"),Value::as_str).ok_or("Choose an explicit RAW demosaic method.")?;
    let demosaic=photocraft_io::raw::Demosaic::from_id(method).ok_or("Choose AHD, MHC or bilinear RAW decoding.")?;
    let (dpi,pages)=pdf_options(params)?;
    let (raw,pdf)={
        let workspace=AuthorizedWorkspace::new(Some(root),None).map_err(|error| error.to_string())?;
        let (bytes,_)=workspace.read_with_save_path(name).map_err(|error| error.to_string())?;
        let is_raw=photocraft_io::raw::is_raw(&bytes);if !is_raw{crate::import_admission::check(&bytes)?;}
        (is_raw,bytes.starts_with(b"%PDF-")||(Path::new(name).extension().and_then(|s|s.to_str()).is_some_and(|s|s.eq_ignore_ascii_case("pdf"))&&photocraft_codecs::detect(&bytes).is_none()))
    };
    if params.get("pdf").is_some()&&!pdf {return Err("Choose a PDF source before setting PDF page options.".into());}
    let options=photocraft_io::ImportOptions{demosaic,pdf_dpi:dpi,pdf_pages:pdf.then_some(pages),flat_max_pixel_bytes:if pdf {256<<20}else{crate::import_admission::FLAT_PIXEL_BYTES},..Default::default()};
    let mut opened=engine.open_with_options(Path::new(name),&options).map_err(|error| error.to_string())?;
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
    fn pdf_choices_are_explicit_and_bounded() {
        assert_eq!(pdf_options(&json!({})).unwrap(),(300.,(1,1)));
        assert_eq!(pdf_options(&json!({"pdf":{"dpi":72.5,"pages":[2,4]}})).unwrap(),(72.5,(2,4)));
        for value in [json!(null),json!({"dpi":0,"pages":[1,1]}),json!({"dpi":601,"pages":[1,1]}),json!({"dpi":72,"pages":[0,1]}),json!({"dpi":72,"pages":[3,2]}),json!({"dpi":72,"pages":[1,17]}),json!({"dpi":72,"pages":[1.5,2]}),json!({"dpi":72,"pages":[1,1],"editable":true})] {
            assert!(pdf_options(&json!({"pdf":value})).is_err());
        }
    }
}
