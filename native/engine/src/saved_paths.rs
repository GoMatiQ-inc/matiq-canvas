use photocraft_automation::{Headless, budgets};
use photocraft_doc::{ColorMode, Document, FillRule, NamedPath, Path, PathOp, SampleType, Size};
use serde_json::{Value, json};
use std::{collections::HashSet,sync::Arc};

pub(crate) fn encoded(path: &Path) -> Value {
    json!({"subpaths":path.subpaths.iter().map(|sub| json!({
        "closed":sub.closed,"op":match sub.op {PathOp::Combine=>"combine",PathOp::Subtract=>"subtract",PathOp::Intersect=>"intersect",PathOp::Exclude=>"exclude",PathOp::Join=>"join"},
        "knots":sub.knots.iter().map(|k| json!({"anchor":[k.anchor.x,k.anchor.y],"in":[k.in_ctrl.x,k.in_ctrl.y],"out":[k.out_ctrl.x,k.out_ctrl.y],"smooth":k.smooth})).collect::<Vec<_>>()
    })).collect::<Vec<_>>(),"fillRule":match path.fill_rule {FillRule::NonZero=>"nonzero",FillRule::EvenOdd=>"evenodd"},"inverted":path.inverted})
}

pub fn snapshot(engine: &Headless, params: &Value) -> Result<Value, String> {
    let doc = &engine.session.active().ok_or("Open the native document before reading saved paths.")?.doc;
    let geometry = match params.get("includeGeometry") {None=>true,Some(Value::Bool(value))=>*value,_=>return Err("Choose an explicit saved-path geometry state.".into())};
    if geometry && doc.paths.len() > 128 { return Err("This editing workflow supports at most 128 saved paths. The original remains retained.".into()); }
    let paths = doc.paths.iter().enumerate().map(|(index,path)| {
        let mut value=json!({"index":index,"name":path.name});
        if geometry { value["path"]=encoded(&path.path); } value
    }).collect::<Vec<_>>();
    let result=json!({"paths":paths,"clippingPath":doc.clipping_path});
    budgets::json_bytes(&result).map_err(|error| format!("Saved paths exceed the native reply budget. Preserve the original: {error}"))?;
    Ok(result)
}

fn clipping_resource(doc: &Document,clip: Option<&photocraft_doc::ClippingPath>) -> Result<Option<(u16,String,Arc<Vec<u8>>)>,String> {
    let original=doc.metadata.psd_resources.iter().rev().find(|(id,_,_)| *id==2999);
    let Some(clip)=clip else {return Ok(None)};
    if !clip.flatness.is_finite() || !(0.0..=100.0).contains(&clip.flatness) {return Err("Retain clipping flatness between 0 and 100.".into());}
    if !clip.name.is_ascii() || clip.name.len()>255 {return Ok(original.cloned());}
    let mut tail=match original {
        Some((_,_,data))=>{let length=usize::from(*data.first().ok_or("Restore the clipping resource name.")?);data.get(1+length..).ok_or("Restore the complete clipping resource name.")?.to_vec()},
        None=>Vec::new()
    };
    if tail.len()<6 {tail.resize(6,0);}
    tail[..4].copy_from_slice(&((clip.flatness*65536.0).round() as u32).to_be_bytes());
    let mut data=vec![clip.name.len() as u8];data.extend_from_slice(clip.name.as_bytes());data.extend_from_slice(&tail);
    Ok(Some((2999,original.map(|(_,name,_)| name.clone()).unwrap_or_default(),Arc::new(data))))
}

pub fn clipping_metadata(engine: &mut Headless,params:&Value)->Result<Value,String> {
    let doc=&engine.session.active().ok_or("Open the native document before handling clipping metadata.")?.doc;
    match params["action"].as_str() {
        Some("restore-psd")=>{
            let Some(clip)=&doc.clipping_path else {return Ok(json!({"restored":false}))};
            let Some((_,_,data))=doc.metadata.psd_resources.iter().rev().find(|(id,_,_)| *id==2999) else {return Ok(json!({"restored":false}))};
            let length=usize::from(*data.first().ok_or("Restore the clipping resource name.")?);
            let name=data.get(1..1+length).ok_or("Restore the complete clipping resource name.")?;
            if String::from_utf8_lossy(name)!=clip.name {return Err("The PSD clipping resource does not match its path reference.".into());}
            let Some(bytes)=data.get(1+length..1+length+4) else {return Ok(json!({"restored":false}))};
            let flatness=u32::from_be_bytes(bytes.try_into().map_err(|_| "Restore the clipping flatness bytes.")?) as f64/65536.0;
            if !(0.0..=100.0).contains(&flatness) {return Err("The PSD clipping flatness is outside the supported 0–100 range. Preserve the original.".into());}
            if clip.flatness==flatness as f32 {return Ok(json!({"restored":false}))}
            engine.session.edit("Restore PSD clipping flatness",|doc,_| {if let Some(clip)=&mut doc.clipping_path {clip.flatness=flatness as f32;}Ok(())}).map_err(|error| error.to_string())?;
            Ok(json!({"restored":true}))
        },
        Some("prepare-psd")=>{
            let resource=clipping_resource(doc,doc.clipping_path.as_ref())?;
            engine.session.edit("Prepare clipping resource",move |doc,_| {doc.metadata.psd_resources.retain(|(id,_,_)| *id!=2999);if let Some(resource)=resource {doc.metadata.psd_resources.push(resource);}Ok(())}).map_err(|error| error.to_string())?;
            Ok(json!({"prepared":true}))
        },
        _=>Err("Choose restore-psd or prepare-psd for clipping metadata.".into())
    }
}

pub fn synchronize(engine: &mut Headless, params: &Value) -> Result<Value, String> {
    let active=engine.session.active().ok_or("Open the retained native document before updating saved paths.")?;
    let expected=params["expectedNames"].as_array().ok_or("Retain the source saved-path inventory.")?;
    if expected.len()!=active.doc.paths.len() || expected.iter().zip(&active.doc.paths).any(|(name,path)| name.as_str()!=Some(path.name.as_str())) {
        return Err("The native saved-path inventory changed. Reopen the retained source before saving.".into());
    }
    let entries=params["paths"].as_array().filter(|paths| paths.len()<=128).ok_or("Keep at most 128 saved paths.")?;
    let original=active.doc.paths.clone();
    let clipping=active.doc.clipping_path.clone();
    let clipping_index=clipping.as_ref().and_then(|clip| original.iter().position(|path| path.name==clip.name));
    let mut used=HashSet::new(); let mut updated=Vec::with_capacity(entries.len()); let mut indices=Vec::with_capacity(entries.len());
    for entry in entries {
        let name=entry["name"].as_str().filter(|name| !name.is_empty() && name.chars().count()<=10000).ok_or("Retain a nonempty saved-path name within the native metadata budget.")?;
        let index=match entry.get("originalIndex") {
            None|Some(Value::Null)=>None,
            Some(value)=>{let index=value.as_u64().and_then(|i| usize::try_from(i).ok()).filter(|i| *i<original.len()).ok_or("Choose an original saved-path index.")?;
                if !used.insert(index) { return Err("Reference each original saved path once.".into()); } Some(index)}
        };
        let path=entry.get("path").ok_or("Retain the editable native path geometry.")?;
        let mut parser=Headless::new();
        parser.session.add_document(Document::new("Validate saved path",Size::new(1,1),ColorMode::Rgb,SampleType::F32),None);
        parser.session.execute("path.set",json!({"name":"canvas-path-input","path":path})).map_err(|error| format!("Correct the saved path before saving: {error}"))?;
        let parsed=parser.session.active().and_then(|state| state.doc.paths.first()).ok_or("The native parser did not retain the saved path.")?.path.clone();
        let mut saved=index.map(|i| original[i].clone()).unwrap_or_else(|| NamedPath{name:String::new(),path:Path::default(),psd_raw:None});
        saved.name=name.to_owned();saved.path=parsed;updated.push(saved);indices.push(index);
    }
    let new_clipping=match clipping_index {
        Some(index)=>match indices.iter().position(|entry| *entry==Some(index)) {
            Some(position)=>{let mut clip=clipping.ok_or("Restore the original clipping reference.")?;clip.name=updated[position].name.clone();
                if updated.iter().position(|path| path.name==clip.name)!=Some(position) { return Err("Give the clipping path a distinct name before saving.".into()); } Some(clip)},
            None=>None
        },
        None=>clipping
    };
    let count=updated.len();
    let resource=clipping_resource(&engine.session.active().ok_or("Keep the source document open.")?.doc,new_clipping.as_ref())?;
    engine.session.edit("Update saved paths",move |doc,_| {doc.paths=updated;doc.clipping_path=new_clipping;doc.metadata.psd_resources.retain(|(id,_,_)| *id!=2999);if let Some(resource)=resource {doc.metadata.psd_resources.push(resource);}Ok(())}).map_err(|error| error.to_string())?;
    Ok(json!({"updated":true,"count":count}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{ClippingPath,Subpath};
    use std::sync::Arc;
    fn fixture()->Headless {
        let mut engine=Headless::new();let mut doc=Document::new("Reserved path names",Size::new(16,16),ColorMode::Rgb,SampleType::F32);
        for name in ["work","layer","work"] {doc.paths.push(NamedPath{name:name.into(),path:Path::new(vec![Subpath::polygon(&[(1.,1.),(8.,1.),(8.,8.)])]),psd_raw:None});}
        doc.clipping_path=Some(ClippingPath{name:"work".into(),flatness:2.5});engine.session.add_document(doc,None);engine
    }
    #[test]
    fn indexed_updates_preserve_reserved_names_duplicates_and_clipping_identity() {
        let mut engine=fixture();let before=snapshot(&engine,&json!({})).unwrap();assert_eq!(before["paths"][0]["name"],"work");assert_eq!(before["paths"][1]["name"],"layer");
        let path=before["paths"][0]["path"].clone();
        synchronize(&mut engine,&json!({"expectedNames":["work","layer","work"],"paths":[{"originalIndex":2,"name":"Other","path":path},{"originalIndex":0,"name":"Clipping main","path":path}]})).unwrap();
        let after=snapshot(&engine,&json!({})).unwrap();assert_eq!(after["paths"].as_array().unwrap().len(),2);assert_eq!(after["clippingPath"]["name"],"Clipping main");assert_eq!(after["clippingPath"]["flatness"],2.5);
        assert_eq!(after["paths"][1]["path"],path);
    }
    #[test]
    fn invalid_updates_are_atomic_and_deleted_clipping_paths_are_cleared() {
        let mut engine=fixture();let before=engine.session.active().unwrap().doc.clone();let path=snapshot(&engine,&json!({})).unwrap()["paths"][0]["path"].clone();
        for params in [
            json!({"expectedNames":["wrong"],"paths":[]}),
            json!({"expectedNames":["work","layer","work"],"paths":[{"originalIndex":0,"name":"A","path":path},{"originalIndex":0,"name":"B","path":path}]}),
            json!({"expectedNames":["work","layer","work"],"paths":[{"originalIndex":0,"name":"A","path":path},{"originalIndex":1,"name":"B","path":{"subpaths":[{"knots":[[1e100,0]]}]}}]}),
            json!({"expectedNames":["work","layer","work"],"paths":[{"originalIndex":1,"name":"Same","path":path},{"originalIndex":0,"name":"Same","path":path}]})
        ] {assert!(synchronize(&mut engine,&params).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));}
        synchronize(&mut engine,&json!({"expectedNames":["work","layer","work"],"paths":[{"originalIndex":1,"name":"layer","path":path}]})).unwrap();
        assert!(engine.session.active().unwrap().doc.clipping_path.is_none());
    }
    #[test]
    fn metadata_only_reads_preserve_legacy_large_path_collections() {
        let mut engine=fixture();engine.session.edit("Large source",|doc,_| {let path=doc.paths[0].clone();doc.paths.extend((3..129).map(|index| NamedPath{name:format!("Path {index}"),..path.clone()}));Ok(())}).unwrap();
        let before=engine.session.active().unwrap().doc.clone();assert!(snapshot(&engine,&json!({})).is_err());
        let names=snapshot(&engine,&json!({"includeGeometry":false})).unwrap();assert_eq!(names["paths"].as_array().unwrap().len(),129);assert!(names["paths"][0].get("path").is_none());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
    }

    #[test]
    fn psd_flatness_and_remaining_resource_bytes_survive_rename() {
        let mut engine=fixture();let tail=vec![0,2,128,0,0,1,99,100];let mut raw=vec![4];raw.extend_from_slice(b"work");raw.extend_from_slice(&tail);
        engine.session.edit("Imported clipping resource",|doc,_| {doc.clipping_path.as_mut().unwrap().flatness=0.;doc.metadata.psd_resources.push((2999,"Resource header".into(),Arc::new(raw)));Ok(())}).unwrap();
        clipping_metadata(&mut engine,&json!({"action":"restore-psd"})).unwrap();assert_eq!(engine.session.active().unwrap().doc.clipping_path.as_ref().unwrap().flatness,2.5);
        let paths=snapshot(&engine,&json!({})).unwrap()["paths"].as_array().unwrap().iter().enumerate().map(|(i,path)| json!({"originalIndex":i,"name":if i==0 {"Renamed"} else {path["name"].as_str().unwrap()},"path":path["path"]})).collect::<Vec<_>>();
        synchronize(&mut engine,&json!({"expectedNames":["work","layer","work"],"paths":paths})).unwrap();
        let doc=&engine.session.active().unwrap().doc;let resource=doc.metadata.psd_resources.iter().find(|(id,_,_)| *id==2999).unwrap();assert_eq!(resource.1,"Resource header");assert_eq!(&resource.2[1..8],b"Renamed");assert_eq!(&resource.2[8..],&tail);
        engine.session.edit("Malformed clipping resource",|doc,_| {doc.metadata.psd_resources[0].2=Arc::new(vec![250]);Ok(())}).unwrap();
        let before=engine.session.active().unwrap().doc.clone();assert!(clipping_metadata(&mut engine,&json!({"action":"prepare-psd"})).is_err());assert!(Arc::ptr_eq(&before,&engine.session.active().unwrap().doc));
    }

}
