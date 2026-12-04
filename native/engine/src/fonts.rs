use serde_json::{Value, json};
use std::{fs, path::Path, collections::{BTreeMap,BTreeSet}, sync::{Mutex,OnceLock}};
static DESIGN_FONTS:OnceLock<Mutex<BTreeMap<String,Vec<u8>>>>=OnceLock::new();

/// Register only a retained local font inside this worker's authorized data directory.
pub fn register(root: &Path, params: &Value) -> Result<Value, String> {
    let name = params["path"].as_str().ok_or("Choose a retained local font file.")?;
    let file = Path::new(name).canonicalize().map_err(|e| e.to_string())?;
    let allowed = root.canonicalize().map_err(|e| e.to_string())?;
    if !file.starts_with(&allowed) { return Err("Keep native font files inside the tool data directory.".into()); }
    let meta = fs::metadata(&file).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > 16 * 1024 * 1024 { return Err("Choose a regular font file below 16 MiB.".into()); }
    let mut bytes = fs::read(file).map_err(|e| e.to_string())?;
    if bytes.starts_with(b"wOF2") || bytes.starts_with(b"wOFF") {
        if bytes.len() < 20 || u32::from_be_bytes(bytes[16..20].try_into().map_err(|_| "Restore a valid font header.")?) > 16 * 1024 * 1024 {
            return Err("Choose a font whose expanded data stays below 16 MiB.".into());
        }
        bytes = if bytes.starts_with(b"wOF2") { wuff::decompress_woff2(&bytes) } else { wuff::decompress_woff1(&bytes) }
            .map_err(|e| format!("Choose a valid local web font: {e:?}"))?;
    }
    if bytes.len() > 16 * 1024 * 1024 { return Err("Choose a font whose expanded data stays below 16 MiB.".into()); }
    let byte_length = bytes.len();
    let mut text = photocraft_text::shared().lock().map_err(|_| "The native font registry failed; reopen Canvas.")?;
    let families = if let Some(alias) = params.get("alias") {
        let alias = alias.as_str().filter(|name| !name.is_empty() && name.len() <= 100 && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
            .ok_or("Use a bounded ASCII alias for this export font.")?;
        let mut retained=DESIGN_FONTS.get_or_init(Default::default).lock().map_err(|_| "Reopen the native design font registry.")?;if !retained.contains_key(alias)&&retained.len()>=64||retained.values().map(Vec::len).sum::<usize>()-retained.get(alias).map_or(0,Vec::len)+bytes.len()>64*1024*1024{return Err("Keep retained native design fonts within sixty-four faces and MiB.".into());}retained.insert(alias.into(),bytes.clone());text.fonts.register_font_data_as(bytes, alias)
    } else { text.fonts.register_font_data(bytes) };
    if families.is_empty() { return Err("The retained font could not be decoded. Reinstall the verified font resource.".into()); }
    Ok(json!({"families": families, "byteLength": byte_length}))
}

/// Verify the actual shaped faces; an installed fallback must not masquerade as the selected file.
pub fn design_info(engine:&photocraft_automation::Headless,p:&Value)->Result<Value,String>{
 let active=engine.session.active().ok_or("Open the design before text layout.")?;let id=photocraft_doc::LayerId(p["layer"].as_u64().ok_or("Choose the native type layer.")?);
 let photocraft_doc::LayerContent::Text(t)=&active.doc.layer(id).ok_or("Restore the native type layer.")?.content else{return Err("Choose a native type layer.".into());};
 let aliases=p["aliases"].as_array().filter(|a|!a.is_empty()&&a.len()<=64).ok_or("Supply exact local layout font aliases.")?;
 let mut text=photocraft_text::shared().lock().map_err(|_|"Reopen the native text engine.")?;let layout=text.layout(t,active.doc.resolution_dpi);
 let registry=DESIGN_FONTS.get_or_init(Default::default).lock().map_err(|_|"Reopen the native design font registry.")?;
 let allowed:Result<Vec<_>,_>=aliases.iter().map(|a|a.as_str().and_then(|a|registry.get(a)).ok_or("Register every exact local layout face before shaping.")).collect();let allowed=allowed?;
 for face in layout.glyphs.iter().map(|g|g.face as usize).collect::<BTreeSet<_>>(){let bytes=layout.faces.get(face).ok_or("Restore valid native glyph faces.")?.font.data.as_ref();if !allowed.iter().any(|a|a.as_slice()==bytes){return Err("The selected local font lacks this script. Import or select a font covering the text; native layout will not silently substitute a system face.".into());}}
 for (glyph,range) in layout.glyphs.iter().zip(&layout.glyph_ranges){if glyph.id==0&&t.text.get(range.clone()).is_some_and(|s|s.chars().any(|c|!c.is_whitespace()&&!matches!(c,'\u{200c}'|'\u{200d}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))){return Err("The selected local font is missing a text glyph. Import a covering font before native export.".into());}}
 let warp=photocraft_text::render::layout_deform(&layout,t);
 let at=|n:usize|t.text[..n.min(t.text.len())].chars().count();
 Ok(json!({"lines":layout.lines.iter().map(|l|json!({"baseline":l.baseline,"x0":l.x0,"x1":l.x1})).collect::<Vec<_>>(),"clusters":layout.clusters.iter().map(|c|json!({"start":at(c.range.start),"end":at(c.range.end),"x":c.x,"advance":c.advance,"line":c.line,"rtl":c.rtl,"frame":warp.as_ref().and_then(|w|match w.place_glyph(f64::from(c.x+c.advance/2.)){photocraft_text::warp::Placement::Frame(m)=>Some(m),_=>None}),"visible":!warp.as_ref().is_some_and(|w|matches!(w.place_glyph(f64::from(c.x+c.advance/2.)),photocraft_text::warp::Placement::Hidden))})).collect::<Vec<_>>()}))
}


pub fn glyph_paths(engine:&mut photocraft_automation::Headless,p:&Value,filled:bool)->Result<Value,String>{
 use photocraft_doc::{Layer,LayerContent,LayerId,ShapeLayer,Path,PathOp,vector::{Knot,Subpath}};
 use photocraft_text::render::{glyph_outlines,PathEl};
 let active=engine.session.active().ok_or("Open the design before styled glyph strokes.")?;
 let LayerContent::Text(t)=&active.doc.layer(LayerId(p["layer"].as_u64().ok_or("Choose a native text layer.")?)).ok_or("Restore the native text layer.")?.content else{return Err("Choose editable native text for glyph strokes.".into());};
 let offsets:Vec<_>=t.text.char_indices().map(|(i,_)|i).chain(std::iter::once(t.text.len())).collect();
 let input=p["ranges"].as_array().filter(|r|r.len()<=1000).ok_or("Keep styled glyph strokes within 1000 contiguous ranges per line.")?;
 let mut ranges=Vec::new();let mut end=0;for range in input{let a=range["start"].as_u64().ok_or("Supply a character stroke start.")? as usize;let b=range["end"].as_u64().ok_or("Supply a character stroke end.")? as usize;if a<end||a>=b||b>=offsets.len(){return Err("Supply ordered nonoverlapping character stroke ranges.".into());}ranges.push(offsets[a]..offsets[b]);end=b;}
 let mut text=photocraft_text::shared().lock().map_err(|_|"Reopen the native text engine.")?;let layout=text.layout(t,active.doc.resolution_dpi);let warp=photocraft_text::render::layout_deform(&layout,t);let mut selected=layout.clone();selected.glyphs.clear();selected.glyph_ranges.clear();selected.decorations.clear();
 let mut represented=layout.glyph_ranges.clone();represented.sort_by_key(|r|(r.start,r.end));let mut covered:Vec<std::ops::Range<usize>>=Vec::new();for r in represented{if let Some(previous)=covered.last_mut().filter(|p|p.end>=r.start){previous.end=previous.end.max(r.end);}else{covered.push(r);}}
 let directions:BTreeMap<usize,bool>=layout.clusters.iter().map(|c|(c.range.start,c.rtl)).collect();
 let tails:BTreeMap<usize,(usize,bool)>=layout.clusters.iter().filter(|c|c.advance>0.&&t.text.get(c.range.clone()).is_some_and(|s|!s.chars().all(char::is_whitespace))&&{let i=covered.partition_point(|r|r.start<=c.range.start);i==0||covered[i-1].end<=c.range.start}).map(|c|(c.range.start,(c.range.end,c.rtl))).collect();let heads:BTreeMap<usize,(usize,bool)>=tails.iter().map(|(&start,&(end,rtl))|(end,(start,rtl))).collect();
 let mut paths:Vec<Path>=ranges.iter().map(|_|Path::new(Vec::new())).collect();let mut budget=0usize;
 fn finish(knots:&mut Vec<Knot>,path:&mut Path){if knots.len()>1&&knots.first().unwrap().anchor==knots.last().unwrap().anchor{let last=knots.pop().unwrap();knots[0].in_ctrl=last.in_ctrl;}if knots.len()>1{path.subpaths.push(Subpath{closed:true,knots:std::mem::take(knots),op:PathOp::Combine});}else{knots.clear();}}
 for (glyph,span) in layout.glyphs.iter().zip(&layout.glyph_ranges){
  let mut span=span.clone();if directions.get(&span.start)==Some(&true){while let Some(&(start,rtl))=heads.get(&span.start){if !rtl||start>=span.start{break;}span.start=start;}}else{while let Some(&(end,rtl))=tails.get(&span.end){if rtl||end<=span.end{break;}span.end=end;}}
  let first=ranges.partition_point(|r|r.end<=span.start);let last=ranges.partition_point(|r|r.start<span.end);if first>=last{continue;}if last-first!=1||ranges[first].start>span.start||ranges[first].end<span.end{return Err(if filled{"This fill boundary divides a shaped ligature. Keep the ligature in one fill style or use the preview renderer while preserving the editable text."}else{"This stroke boundary divides a shaped ligature. Keep the ligature in one stroke style or use the preview renderer while preserving the editable text."}.into());}
  selected.glyphs.clear();selected.glyphs.push(*glyph);let path=&mut paths[first];
  let outlines=glyph_outlines(&selected,&photocraft_geom::Affine::IDENTITY,warp.as_ref());if outlines.is_empty()&&warp.is_none()&&photocraft_text::render::ink_bounds(&selected).is_some(){return Err(if filled{"This font glyph has no vector outline for a native character fill. Keep its editable text and use the preview renderer or choose an outline font."}else{"This font glyph has no vector outline for a native character stroke. Keep its editable text and use the preview renderer or choose an outline font."}.into());}
  for glyph in outlines{let first_contour=path.subpaths.len();let mut knots=Vec::new();for el in glyph.elements{budget+=1;if budget>200_000{return Err("Reduce styled glyph outlines below 200000 commands per line.".into());}match el{
   PathEl::MoveTo(a)=>{finish(&mut knots,path);knots.push(Knot::corner(a[0],a[1]));},
   PathEl::LineTo(a)=>knots.push(Knot::corner(a[0],a[1])),
   PathEl::QuadTo(c,a)=>{let previous=knots.last_mut().ok_or("Restore a valid glyph contour.")?;previous.out_ctrl=photocraft_geom::Point::new(previous.anchor.x+(c[0]-previous.anchor.x)*2./3.,previous.anchor.y+(c[1]-previous.anchor.y)*2./3.);let mut next=Knot::corner(a[0],a[1]);next.in_ctrl=photocraft_geom::Point::new(a[0]+(c[0]-a[0])*2./3.,a[1]+(c[1]-a[1])*2./3.);knots.push(next);},
   PathEl::CurveTo(c,d,a)=>{knots.last_mut().ok_or("Restore a valid glyph contour.")?.out_ctrl=photocraft_geom::Point::new(c[0],c[1]);let mut next=Knot::corner(a[0],a[1]);next.in_ctrl=photocraft_geom::Point::new(d[0],d[1]);knots.push(next);},
   PathEl::Close=>finish(&mut knots,path)
  }}finish(&mut knots,path);
   // Join contours within each glyph so nonzero fill retains its counters.
   if filled&&path.subpaths.len()>first_contour{for contour in &mut path.subpaths[first_contour+1..]{contour.op=PathOp::Join;}}}
 }
 drop(text);for path in &paths{photocraft_vector::flatten::validate_shape(path,None).map_err(str::to_string)?;}
 let ids=engine.session.edit("Prepare positioned styled glyph paths",move|doc,_|{Ok(paths.into_iter().map(|path|if path.subpaths.is_empty(){None}else{let layer=Layer::new(if filled{"Styled glyph fill"}else{"Styled glyph stroke"},LayerContent::Shape(ShapeLayer{path,fill:None,..Default::default()}));let id=layer.id;doc.layers.push(layer);Some(id.0)}).collect::<Vec<_>>())}).map_err(|e|e.to_string())?;
 Ok(json!({"layers":ids}))
}
