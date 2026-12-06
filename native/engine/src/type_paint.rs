//! Canvas PSD extension for editable run gradients; native projects serialize CharStyle directly.
use std::sync::Arc;
use photocraft_doc::{Document, Fill, LayerContent};
use photocraft_engine::EngineError;
use serde::{Deserialize, Serialize};
use serde_json::json;

const KEY: [u8;4] = *b"MqTP";
const LIMIT: usize = 1024*1024;
const MAGIC: &[u8] = b"Canvas type paint v1\0";
#[derive(Serialize,Deserialize)]
struct PaintRun { len: usize, gradient: Option<Fill> }
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Metadata { version: u8, text: String, runs: Vec<PaintRun> }
fn bad(message: impl Into<String>) -> EngineError { EngineError::Other(message.into()) }

pub fn prepare(doc: &mut Document) -> Result<usize,EngineError> {
    let ids: Vec<_> = doc.walk().into_iter().filter_map(|(_,_,l)| matches!(l.content,LayerContent::Text(_)).then_some(l.id)).collect();
    let mut count=0;
    for id in ids {
        let layer=doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?;
        let LayerContent::Text(text)=&layer.content else { continue };
        let runs=text.char_runs();
        let bytes=if runs.iter().any(|r|r.style.gradient.is_some()) {
            let metadata=Metadata { version:1, text:text.text.clone(), runs:runs.into_iter().map(|r|PaintRun {len:r.len,gradient:r.style.gradient}).collect() };
            let payload=serde_json::to_vec(&metadata).map_err(|e|bad(e.to_string()))?;
            let mut bytes=MAGIC.to_vec();bytes.extend_from_slice(&(payload.len() as u32).to_be_bytes());bytes.extend_from_slice(&payload);
            if bytes.len()>LIMIT {return Err(bad("Keep editable text gradient PSD metadata within 1 MiB per layer; save the native project instead."));}
            count+=1;Some(bytes)
        } else {None};
        layer.psd_blocks.retain(|(key,_)|key!=&KEY);
        if let Some(bytes)=bytes {layer.psd_blocks.push((KEY,Arc::new(bytes)));}
    }
    Ok(count)
}

pub fn restore(doc: &mut Document) -> Result<usize,EngineError> {
    let mut updates=Vec::new();
    for (_,_,layer) in doc.walk() {
        let blocks:Vec<_>=layer.psd_blocks.iter().filter(|(key,_)|key==&KEY).collect();
        if blocks.is_empty(){continue;}
        if blocks.len()!=1 || blocks[0].1.len()>LIMIT {return Err(bad("Restore one bounded Canvas text paint record per PSD layer."));}
        let bytes=&blocks[0].1;
        let start=MAGIC.len()+4;
        if !bytes.starts_with(MAGIC) || bytes.len()<start {return Err(bad("Restore a supported Canvas text gradient PSD record."));}
        let length=u32::from_be_bytes(bytes[MAGIC.len()..start].try_into().map_err(|_|bad("Restore a complete text paint payload length."))?) as usize;
        let end=start.checked_add(length).filter(|end|*end<=bytes.len()).ok_or_else(||bad("Restore a complete text paint payload."))?;
        // PSD additional-info blocks may include up to three alignment bytes in their length.
        if bytes.len()-end>3 || bytes[end..].iter().any(|b|*b!=0) {return Err(bad("Restore valid text paint PSD alignment bytes."));}
        let metadata:Metadata=serde_json::from_slice(&bytes[start..end]).map_err(|_|bad("Restore valid Canvas text gradient PSD metadata."))?;
        if metadata.version!=1 {return Err(bad("Update Canvas before opening this text gradient PSD version."));}
        let LayerContent::Text(text)=&layer.content else {return Err(bad("Restore editable Type before applying retained gradient paint."));};
        if metadata.text!=text.text {return Err(bad("The PSD text changed outside Canvas. Restore its matching source or explicitly remove the stale Canvas paint metadata before importing."));}
        let mut at=0usize;
        for run in &metadata.runs {
            let end=at.checked_add(run.len).ok_or_else(||bad("Restore valid text paint run lengths."))?;
            if end>text.text.len() || !text.text.is_char_boundary(at) || !text.text.is_char_boundary(end) {return Err(bad("Restore complete Unicode text paint runs."));}
            photocraft_engine::type_cmds::check_size_tracking(&json!({"gradient":run.gradient})).map_err(bad)?;
            at=end;
        }
        if at!=text.text.len() {return Err(bad("Restore text paint runs covering the retained source."));}
        updates.push((layer.id,metadata));
    }
    let (dpi,format)=(doc.resolution_dpi,doc.pixel_format());
    let count=updates.len();
    for (id,metadata) in updates {
        let LayerContent::Text(text)=&mut doc.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore editable Type."));};
        let mut at=0;
        for run in metadata.runs {let end=at+run.len;photocraft_engine::type_cmds::style_range(text,at,end,&|style|style.gradient=run.gradient.clone());at=end;}
        photocraft_engine::type_cmds::refresh_at(dpi,format,text);
    }
    Ok(count)
}


#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{Color, GradientStyle, Size, ColorMode, SampleType};
    fn fixture() -> (photocraft_automation::Headless,u64) {
        let mut engine=photocraft_automation::Headless::new();
        engine.session.add_document(Document::new("Run paint",Size::new(240,80),ColorMode::Rgb,SampleType::F32),None);
        let result=engine.command_run("type.create",json!({"text":"Paint مرحبا","font":"Inter","size":24,"box":[0,0,240,80],"color":"#286ac2"})).unwrap();
        (engine,result["layer"].as_u64().unwrap())
    }
    fn gradient() -> Fill { Fill::Gradient {stops:vec![(0.,Color::rgb(1.4,0.1,-0.2)),(1.,Color::rgb(0.1,0.2,1.2))],angle:0.,scale:1.,style:GradientStyle::Linear,reverse:false,opacity_stops:vec![(0.,0.2),(1.,0.8)],midpoints:vec![0.3],offset:(0.,0.),dither:false,align:true} }
    #[test]
    fn run_paint_is_validated_before_mutation_and_kept_through_content_edits() {
        let (mut engine,id)=fixture();
        let original=engine.session.active().unwrap().doc.clone();
        for value in [json!({"Solid":{"mode":"Rgb","c":[1,0,0,0],"alpha":1}}),json!({"Gradient":{}})] {
            assert!(engine.command_run("type.setStyle",json!({"layer":id,"gradient":value})).is_err());
            assert!(Arc::ptr_eq(&original,&engine.session.active().unwrap().doc));
            assert!(engine.command_run("type.characterStyle.new",json!({"name":"Invalid paint","fromSelection":false,"attrs":{"gradient":value}})).is_err());
            assert!(Arc::ptr_eq(&original,&engine.session.active().unwrap().doc));
        }
        engine.command_run("type.setStyle",json!({"layer":id,"range":[0,5],"gradient":gradient(),"underline":true})).unwrap();
        let painted=engine.command_run("type.info",json!({"layer":id})).unwrap();
        assert_eq!(painted["runs"][0]["style"]["gradient"],serde_json::to_value(gradient()).unwrap());
        assert!(painted["runs"][1]["style"]["gradient"].is_null());
        engine.command_run("type.edit",json!({"layer":id,"text":"Paint more مرحبا"})).unwrap();
        let edited=engine.command_run("type.info",json!({"layer":id})).unwrap();
        assert_eq!(edited["runs"][0]["style"]["gradient"],painted["runs"][0]["style"]["gradient"]);
        engine.command_run("type.setStyle",json!({"layer":id,"range":[0,2],"color":"#ffffff"})).unwrap();
        let solid=engine.command_run("type.info",json!({"layer":id})).unwrap();
        assert!(solid["runs"][0]["style"]["gradient"].is_null());
        assert_eq!(solid["runs"][1]["style"]["gradient"],painted["runs"][0]["style"]["gradient"]);
    }
    #[test]
    fn gradient_paint_keeps_glyph_coverage_and_native_float_range() {
        let (mut engine,id)=fixture();
        engine.command_run("type.setStyle",json!({"layer":id,"color":[1.4,0.2,-0.1,0.35],"underline":true,"fauxBold":true})).unwrap();
        let pixels=|engine:&photocraft_automation::Headless|photocraft_compose::render(&engine.session.active().unwrap().doc,photocraft_geom::Rect::new(0,0,240,80)).px.clone();
        let solid=pixels(&engine);
        let mut constant=gradient();
        let Fill::Gradient {stops,opacity_stops,..}=&mut constant else {panic!()};
        *stops=vec![(0.,Color::rgb(1.4,0.2,-0.1)),(1.,Color::rgb(1.4,0.2,-0.1))];opacity_stops.clear();
        engine.command_run("type.setStyle",json!({"layer":id,"gradient":constant})).unwrap();
        let painted=pixels(&engine);
        assert_eq!(solid.len(),painted.len());
        for (a,b) in solid.iter().zip(&painted) {for channel in 0..4 {assert!((a[channel]-b[channel]).abs()<1e-6);}}
        assert!(painted.iter().any(|c|c[3]>0.1 && c[0]>1.0));
        // Compare the composed view with its solid baseline above. Signed values are checked
        // in the text surface: the existing shared composition path clamps negatives for both.
        let LayerContent::Text(text)=&engine.session.active().unwrap().doc.layer(photocraft_doc::LayerId(id)).unwrap().content else {panic!()};
        let cached=text.cache.as_ref().unwrap().read_region(photocraft_geom::Rect::new(0,0,240,80));
        assert!(cached.chunks_exact(4).any(|c|c[3]>0.1 && c[0]>1. && c[2]<0.));
        engine.command_run("type.setStyle",json!({"layer":id,"gradient":gradient()})).unwrap();
        let varying=pixels(&engine);
        assert_ne!(varying,painted);
        let colors:Vec<_>=varying.iter().filter(|c|c[3]>0.02).collect();
        assert!(colors.iter().any(|c|c[0]>1.));
        assert!(colors.iter().any(|c|c[2]>0.8));
    }
    #[test]
    fn psd_payload_length_accepts_only_bounded_zero_alignment() {
        let (mut engine,id)=fixture();
        engine.command_run("type.setStyle",json!({"layer":id,"gradient":gradient()})).unwrap();
        let mut original=(*engine.session.active().unwrap().doc).clone();prepare(&mut original).unwrap();
        let id=photocraft_doc::LayerId(id);
        for padding in 0..=3 {
            let mut doc=original.clone();let layer=doc.layer_mut(id).unwrap();
            let bytes=&mut layer.psd_blocks.iter_mut().find(|(key,_)|key==&KEY).unwrap().1;
            Arc::make_mut(bytes).extend(vec![0;padding]);
            assert_eq!(restore(&mut doc).unwrap(),1);
        }
        for suffix in [vec![1],vec![0;4]] {
            let mut doc=original.clone();let layer=doc.layer_mut(id).unwrap();
            let bytes=&mut layer.psd_blocks.iter_mut().find(|(key,_)|key==&KEY).unwrap().1;
            Arc::make_mut(bytes).extend(suffix);
            assert!(restore(&mut doc).is_err());
        }
        let value=json!({"gradient":{"Solid":{"mode":"Rgb","c":[1,0,0,0],"alpha":1}}});
        assert!(serde_json::from_value::<photocraft_doc::text::CharStyle>(value).is_err());
    }
    #[test]
    fn psd_metadata_restores_only_paint_and_refuses_stale_source() {
        let (mut engine,id)=fixture();
        engine.command_run("type.setStyle",json!({"layer":id,"range":[0,5],"gradient":gradient()})).unwrap();
        let mut doc=(*engine.session.active().unwrap().doc).clone();
        assert_eq!(prepare(&mut doc).unwrap(),1);
        let id=photocraft_doc::LayerId(id);
        let LayerContent::Text(text)=&mut doc.layer_mut(id).unwrap().content else {panic!()};
        for run in &mut text.runs {run.style.gradient=None;run.style.tracking=30.;}
        assert_eq!(restore(&mut doc).unwrap(),1);
        let LayerContent::Text(text)=&doc.layer(id).unwrap().content else {panic!()};
        assert_eq!(text.runs[0].style.gradient,Some(gradient()));
        assert_eq!(text.runs[0].style.tracking,30.);
        assert_eq!(text.runs[1].style.gradient,None);
        let LayerContent::Text(text)=&mut doc.layer_mut(id).unwrap().content else {panic!()};
        text.text.push('!');
        assert!(restore(&mut doc).unwrap_err().to_string().contains("changed outside Canvas"));
    }
}
