//! Canvas PSD extension for editable run gradients and patterns; native projects serialize CharStyle directly.
use std::sync::Arc;
use photocraft_doc::{Document, Fill, LayerContent};
use photocraft_engine::EngineError;
use serde::{Deserialize, Serialize};
use serde_json::json;

const KEY: [u8;4] = *b"MqTP";
const LIMIT: usize = 1024*1024;
const MAGIC: &[u8] = b"Canvas type paint v1\0";
#[derive(Serialize,Deserialize)]
struct PaintRun { len: usize, gradient: Option<Fill>, #[serde(default)] pattern: Option<Fill> }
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
        let bytes=if runs.iter().any(|r|r.style.gradient.is_some() || r.style.pattern.is_some()) {
            let metadata=Metadata { version:2, text:text.text.clone(), runs:runs.into_iter().map(|r|PaintRun {len:r.len,gradient:r.style.gradient,pattern:r.style.pattern}).collect() };
            let payload=serde_json::to_vec(&metadata).map_err(|e|bad(e.to_string()))?;
            let mut bytes=MAGIC.to_vec();bytes.extend_from_slice(&(payload.len() as u32).to_be_bytes());bytes.extend_from_slice(&payload);
            if bytes.len()>LIMIT {return Err(bad("Keep editable text paint PSD metadata within 1 MiB per layer; save the native project instead."));}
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
        if !bytes.starts_with(MAGIC) || bytes.len()<start {return Err(bad("Restore a supported Canvas text paint PSD record."));}
        let length=u32::from_be_bytes(bytes[MAGIC.len()..start].try_into().map_err(|_|bad("Restore a complete text paint payload length."))?) as usize;
        let end=start.checked_add(length).filter(|end|*end<=bytes.len()).ok_or_else(||bad("Restore a complete text paint payload."))?;
        // PSD additional-info blocks may include up to three alignment bytes in their length.
        if bytes.len()-end>3 || bytes[end..].iter().any(|b|*b!=0) {return Err(bad("Restore valid text paint PSD alignment bytes."));}
        let metadata:Metadata=serde_json::from_slice(&bytes[start..end]).map_err(|_|bad("Restore valid Canvas text paint PSD metadata."))?;
        if !matches!(metadata.version,1|2) || metadata.version==1&&metadata.runs.iter().any(|r|r.pattern.is_some()) {return Err(bad("Update Canvas before opening this text paint PSD version."));}
        let LayerContent::Text(text)=&layer.content else {return Err(bad("Restore editable Type before applying retained run paint."));};
        if metadata.text!=text.text {return Err(bad("The PSD text changed outside Canvas. Restore its matching source or explicitly remove the stale Canvas paint metadata before importing."));}
        let mut at=0usize;
        for run in &metadata.runs {
            let end=at.checked_add(run.len).ok_or_else(||bad("Restore valid text paint run lengths."))?;
            if end>text.text.len() || !text.text.is_char_boundary(at) || !text.text.is_char_boundary(end) {return Err(bad("Restore complete Unicode text paint runs."));}
            photocraft_engine::type_cmds::check_size_tracking(&json!({"gradient":run.gradient,"pattern":run.pattern})).map_err(bad)?;
            at=end;
        }
        if at!=text.text.len() {return Err(bad("Restore text paint runs covering the retained source."));}
        updates.push((layer.id,metadata));
    }
    let (dpi,format,patterns)=(doc.resolution_dpi,doc.pixel_format(),doc.patterns.clone());
    let count=updates.len();
    let mut staged=doc.clone();
    for (id,metadata) in updates {
        let LayerContent::Text(text)=&mut staged.layer_mut(id).ok_or(EngineError::NoLayer(id))?.content else {return Err(bad("Restore editable Type."));};
        let mut at=0;
        for run in metadata.runs {let end=at+run.len;photocraft_engine::type_cmds::style_range(text,at,end,&|style|{style.gradient=run.gradient.clone();style.pattern=run.pattern.clone();});at=end;}
        photocraft_engine::type_cmds::refresh_at(dpi,format,text,&patterns)?;
    }
    if count>0 {*doc=staged;}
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
        assert!(painted.iter().any(|c|c[3]>0.1 && c[0]>1.0 && c[2]<0.));
        // Both the native text surface and float composed view retain signed/HDR channels.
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
    fn pattern_fixture(depth: SampleType, rgba: [f32;4]) -> (photocraft_automation::Headless,u64,Fill) {
        let (mut engine,id)=fixture();
        let mut surface=photocraft_raster::Surface::new(photocraft_color::PixelFormat::new(ColorMode::Rgb,depth,true));
        surface.fill_rect(photocraft_geom::Rect::new(0,0,1,1),&rgba);
        let pattern=photocraft_doc::Pattern::new("Retained tile",surface,1,1);
        let fill=Fill::Pattern{name:pattern.name.clone(),id:pattern.id.clone(),scale:1.,angle:0.,link:true,phase:(0.,0.)};
        engine.session.edit("Retain pattern",|doc,_|{doc.depth=depth;doc.patterns.push(pattern);Ok(())}).unwrap();
        (engine,id,fill)
    }
    #[test]
    fn pattern_paint_matches_solid_coverage_and_survives_edit_and_psd_metadata() {
        for depth in [SampleType::U8,SampleType::U16,SampleType::F32] {
            let rgba=if depth==SampleType::F32 {[1.4,0.2,-0.1,0.4]}else{[0.4,0.2,0.6,0.4]};
            let (mut engine,id,fill)=pattern_fixture(depth,rgba);
            // Read the quantized retained tile as the solid reference at this depth.
            let color=engine.session.active().unwrap().doc.patterns[0].surface.read_region(photocraft_geom::Rect::new(0,0,1,1));
            engine.command_run("type.setStyle",json!({"layer":id,"color":color,"underline":true,"fauxBold":true})).unwrap();
            let pixels=|e:&photocraft_automation::Headless|photocraft_compose::render(&e.session.active().unwrap().doc,photocraft_geom::Rect::new(0,0,240,80)).px.clone();
            let solid=pixels(&engine);
            // Paint alpha multiplies the run alpha, so leave the run opaque for this parity check.
            engine.command_run("type.setStyle",json!({"layer":id,"color":[color[0],color[1],color[2],1.],"pattern":fill})).unwrap();
            let painted=pixels(&engine);
            assert!(painted.iter().any(|p|p[3]>0.1),"visible pattern at {depth:?}");
            for (a,b) in solid.iter().zip(&painted){for c in 0..4{assert!((a[c]-b[c]).abs()<0.01,"pattern/solid parity at {depth:?}: {a:?} vs {b:?}");}}
            engine.command_run("type.edit",json!({"layer":id,"text":"Retained مرحبا"})).unwrap();
            let info=engine.command_run("type.info",json!({"layer":id})).unwrap();
            assert_eq!(info["runs"][0]["style"]["pattern"],serde_json::to_value(&fill).unwrap());
            let mut doc=(*engine.session.active().unwrap().doc).clone();
            assert_eq!(prepare(&mut doc).unwrap(),1);
            let LayerContent::Text(t)=&mut doc.layer_mut(photocraft_doc::LayerId(id)).unwrap().content else {panic!()};
            for run in &mut t.runs{run.style.pattern=None;}
            assert_eq!(restore(&mut doc).unwrap(),1);
            let LayerContent::Text(t)=&doc.layer(photocraft_doc::LayerId(id)).unwrap().content else {panic!()};
            assert_eq!(t.runs[0].style.pattern,Some(fill));
        }
    }
    #[test]
    fn pattern_missing_invalid_and_conflicting_resources_refuse_without_history_mutation() {
        let (mut engine,id,fill)=pattern_fixture(SampleType::F32,[0.4,0.2,0.6,1.]);
        let original=engine.session.active().unwrap().doc.clone();
        let mut missing=fill.clone();let Fill::Pattern{id:pid,name,..}=&mut missing else{panic!()};*pid="missing".into();*name="missing".into();
        for params in [
            json!({"layer":id,"pattern":missing}),
            json!({"layer":id,"pattern":fill,"gradient":gradient()}),
            json!({"layer":id,"pattern":{"Solid":{"mode":"Rgb","c":[1,0,0,0],"alpha":1}}}),
        ] {
            assert!(engine.command_run("type.setStyle",params).is_err());
            assert!(Arc::ptr_eq(&original,&engine.session.active().unwrap().doc));
        }
    }

    #[test]
    fn positioned_pattern_uses_native_wrapped_sampler_and_preserves_glyph_coverage() {
        use photocraft_geom::Rect;
        let (mut engine,id)=fixture();
        let mut surface=photocraft_raster::Surface::new(photocraft_color::PixelFormat::RGBA32F);
        surface.write_region(Rect::new(0,0,2,2),&[1.4,0.2,-0.1,0.4, 0.1,0.7,0.3,1., 0.6,0.1,1.2,0.8, 0.3,0.5,0.2,0.]);
        let pattern=photocraft_doc::Pattern::new("Checker alpha",surface,2,2);
        engine.session.edit("Retain checker",|doc,_|{doc.patterns.push(pattern.clone());Ok(())}).unwrap();
        engine.command_run("type.setStyle",json!({"layer":id,"color":"#ffffff","underline":true,"strikethrough":true})).unwrap();
        let render=|e:&photocraft_automation::Headless|photocraft_compose::render(&e.session.active().unwrap().doc,Rect::new(0,0,240,80)).px.clone();
        let coverage=render(&engine);let tile=photocraft_compose::pattern::Tile::new(&pattern).unwrap();
        for (scale,angle,link,phase) in [(1.,0.,true,(0.,0.)),(0.4,37.,true,(3.,-2.)),(1.7,-22.,false,(-4.,5.))] {
            let fill=Fill::Pattern{name:pattern.name.clone(),id:pattern.id.clone(),scale,angle,link,phase};
            engine.command_run("type.setStyle",json!({"layer":id,"pattern":fill})).unwrap();
            let doc=&engine.session.active().unwrap().doc;
            let LayerContent::Text(t)=&doc.layer(photocraft_doc::LayerId(id)).unwrap().content else{panic!()};
            let frame=t.cache.as_ref().unwrap().content_bounds();
            let placement=photocraft_compose::pattern::Placement::new(frame,link,phase,scale,angle);
            let painted=render(&engine);
            // The renderer positions paint against the rendered frame, including transparent margins.
            // Unlinked paint has a fixed document origin and gives an independent sampler oracle.
            if !link {
                for (i,(a,b)) in coverage.iter().zip(&painted).enumerate(){
                    let color=tile.sample_area(&placement,(i%240) as f64+0.5,(i/240) as f64+0.5);
                    assert!((b[3]-a[3]*color[3]).abs()<1e-5);
                    if b[3]>1e-5{for c in 0..3{assert!((b[c]-color[c]).abs()<1e-4);}}
                }
            }
            assert_ne!(painted,coverage);
        }
    }

    #[test]
    fn unlinked_pattern_resamples_on_integer_move_and_matches_a_fresh_refresh() {
        let (mut engine,id)=fixture();let rect=photocraft_geom::Rect::new(0,0,2,1);
        let mut surface=photocraft_raster::Surface::new(photocraft_color::PixelFormat::RGBA32F);
        surface.write_region(rect,&[1.,0.,0.,1., 0.,0.,1.,1.]);
        let pattern=photocraft_doc::Pattern::new("Fixed canvas stripes",surface,2,1);
        let fill=Fill::Pattern{name:pattern.name.clone(),id:pattern.id.clone(),scale:1.,angle:0.,link:false,phase:(0.,0.)};
        engine.session.edit("Retain fixed tile",|doc,_|{doc.patterns.push(pattern);Ok(())}).unwrap();
        engine.command_run("type.setStyle",json!({"layer":id,"pattern":fill})).unwrap();
        engine.command_run("layer.translate",json!({"layer":id,"dx":1,"dy":0})).unwrap();
        let mut fresh=(*engine.session.active().unwrap().doc).clone();
        let snapshot=fresh.clone();let LayerContent::Text(t)=&mut fresh.layer_mut(photocraft_doc::LayerId(id)).unwrap().content else{panic!()};
        photocraft_engine::type_cmds::refresh(&snapshot,t).unwrap();
        let bounds=photocraft_geom::Rect::new(0,0,240,80);
        assert_eq!(photocraft_compose::render(&fresh,bounds).px,photocraft_compose::render(&engine.session.active().unwrap().doc,bounds).px);
    }

}
