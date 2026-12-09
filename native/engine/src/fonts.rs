use serde_json::{Value, json};
use std::{fs, path::Path, collections::{BTreeMap,BTreeSet}, sync::{Mutex,OnceLock}};
static DESIGN_FONTS:OnceLock<Mutex<BTreeMap<String,Vec<u8>>>>=OnceLock::new();

/// Keep the isolated design worker's already-linear RGB coverage in linear light.
/// This fixed operation accepts no paths or user color-setting overrides.
pub fn linear_design_text(engine: &mut photocraft_automation::Headless, params: &Value) -> Result<Value, String> {
    if !params.is_null() && !params.as_object().is_some_and(|p| p.is_empty()) {
        return Err("Use the fixed linear design text operation without color settings or paths.".into());
    }
    engine.session.color.settings.blend_text_gamma = 1.;
    photocraft_compose::psblend::set_text_gamma(1.);
    Ok(json!({"blendTextGamma":1}))
}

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
        let mut retained=DESIGN_FONTS.get_or_init(Default::default).lock().map_err(|_| "Reopen the native design font registry.")?;if !retained.contains_key(alias)&&retained.len()>=64||retained.values().map(Vec::len).sum::<usize>()-retained.get(alias).map_or(0,Vec::len)+bytes.len()>64*1024*1024{return Err("Keep retained native design fonts within sixty-four faces and MiB.".into());}if retained.get(alias).is_some_and(|registered|registered==&bytes){return Ok(json!({"families":[alias],"byteLength":byte_length}));}retained.insert(alias.into(),bytes.clone());text.fonts.register_font_data_as(bytes, alias)
    } else { text.fonts.register_font_data(bytes) };
    if families.is_empty() { return Err("The retained font could not be decoded. Reinstall the verified font resource.".into()); }
    Ok(json!({"families": families, "byteLength": byte_length}))
}


/// Reject fallback only within the explicitly changed Photo character range.
pub fn type_face_check(engine:&photocraft_automation::Headless,p:&Value)->Result<Value,String>{
 let active=engine.session.active().ok_or("Open Photo before checking its local text face.")?;
 let id=photocraft_doc::LayerId(p["layer"].as_u64().ok_or("Choose the local-font text layer.")?);
 let photocraft_doc::LayerContent::Text(t)=&active.doc.layer(id).ok_or("Restore the local-font text layer.")?.content else{return Err("Choose editable text for a local font face.".into());};
 let offsets:Vec<_>=t.text.char_indices().map(|(i,_)|i).chain(std::iter::once(t.text.len())).collect();
 let (start,end)=if let Some(range)=p.get("range"){let r=range.as_array().filter(|r|r.len()==2).ok_or("Supply two Unicode character bounds.")?;let a=r[0].as_u64().ok_or("Supply the first selected character.")? as usize;let b=r[1].as_u64().ok_or("Supply the final selected character.")? as usize;if a>=b||b>=offsets.len(){return Err("Keep the font selection inside its current text.".into());}(offsets[a],offsets[b])}else{(0,t.text.len())};
 let mut text=photocraft_text::shared().lock().map_err(|_|"Reopen the native text engine.")?;let layout=text.layout(t,active.doc.resolution_dpi);
 let registry=DESIGN_FONTS.get_or_init(Default::default).lock().map_err(|_|"Reopen the native font registry.")?;
 let bytes=p["alias"].as_str().and_then(|a|registry.get(a)).ok_or("Register the exact chosen local font before checking text.")?;
 for(glyph,range)in layout.glyphs.iter().zip(&layout.glyph_ranges){if range.start>=end||range.end<=start{continue;}let selected=t.text.get(range.clone()).ok_or("Restore valid shaped character ranges.")?;if selected.chars().all(|c|c.is_whitespace()||matches!(c,'\u{200c}'|'\u{200d}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')){continue;}let actual=layout.faces.get(glyph.face as usize).ok_or("Restore valid shaped font faces.")?.font.data.as_ref();if glyph.id==0||actual!=bytes.as_slice(){return Err("The chosen local font does not cover the selected text. Choose a covering face or a smaller character range; fallback will not be saved as success.".into());}}
 Ok(json!({"verified":true}))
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
 if t.cache.as_ref().is_none_or(|cache|cache.content_bounds().is_empty()) && layout.styles.iter().any(|style|style.color.alpha>0.) && !photocraft_text::render::ink_rect_warped(&layout,&t.transform,warp.as_ref()).is_empty(){
  return Err("Reduce the text length, size or deformation to fit the native coverage budget; the original design remains retained.".into());
 }
 let at=|n:usize|t.text[..n.min(t.text.len())].chars().count();
 Ok(json!({"bounds":layout.bounds(),"caretMasks":photocraft_text::render::supports_caret_masks(&layout),"lines":layout.lines.iter().map(|l|json!({"baseline":l.baseline,"x0":l.x0,"x1":l.x1})).collect::<Vec<_>>(),"clusters":layout.clusters.iter().map(|c|json!({"start":at(c.range.start),"end":at(c.range.end),"x":c.x,"advance":c.advance,"line":c.line,"rtl":c.rtl,"frame":warp.as_ref().and_then(|w|match w.place_glyph(f64::from(c.x+c.advance/2.)){photocraft_text::warp::Placement::Frame(m)=>Some(m),_=>None}),"visible":!warp.as_ref().is_some_and(|w|matches!(w.place_glyph(f64::from(c.x+c.advance/2.)),photocraft_text::warp::Placement::Hidden))})).collect::<Vec<_>>()}))
}


fn justify_decorations(text:&mut photocraft_text::TextEngine,t:&photocraft_doc::TextLayer,dpi:f32,layout:&mut photocraft_text::TextLayout)->bool{
 let justified=t.paragraph_runs().iter().any(|r|r.style.align==photocraft_doc::text::TextAlign::JustifyAll);
 if justified&&layout.lines.len()==1&&!layout.decorations.is_empty(){
  // The upstream last-line justification moves glyphs/clusters after emitting decorations.
  let mut flat=t.clone();flat.paragraphs=t.paragraph_runs();for r in &mut flat.paragraphs{r.style.align=photocraft_doc::text::TextAlign::Left;}let base=text.layout(&flat,dpi);
  let actual:BTreeMap<_,_>=layout.clusters.iter().map(|c|((c.range.start,c.range.end),c.x)).collect();let mut stops:Vec<_>=base.clusters.iter().filter_map(|c|actual.get(&(c.range.start,c.range.end)).map(|&x|(c.x,x))).collect();stops.sort_by(|a,b|a.0.total_cmp(&b.0));if let Some(last)=base.clusters.iter().max_by(|a,b|a.x.total_cmp(&b.x)){if let Some(&x)=actual.get(&(last.range.start,last.range.end)){stops.push((last.x+last.advance,x+last.advance));}}
  let map=|x:f32|{let i=stops.partition_point(|(a,_)|*a<=x).saturating_sub(1);let (a,b)=stops[i];if let Some(&(c,d))=stops.get(i+1).filter(|(c,_)|*c>a){b+(x-a)*(d-b)/(c-a)}else{b+x-a}};
  for d in &mut layout.decorations{d.x0=map(d.x0);d.x1=map(d.x1);}
 }
 justified
}

fn overline_spans(p:&Value,text:&str)->Result<Vec<(std::ops::Range<usize>,f32,f32)>,String>{
  let overlines=p.get("overlines").and_then(Value::as_array).filter(|a|a.len()<=10000);if p.get("overlines").is_some()&&overlines.is_none(){return Err("Keep native overlines within 10000 spans per line.".into());}
 let offsets:Vec<_>=text.char_indices().map(|(i,_)|i).chain(std::iter::once(text.len())).collect();
 let mut extra=Vec::new();for line in overlines.into_iter().flatten(){let a=line["start"].as_u64().ok_or("Supply an overline character start.")? as usize;let b=line["end"].as_u64().ok_or("Supply an overline character end.")? as usize;let y=line["y"].as_f64().filter(|v|v.is_finite()&&v.abs()<=100000.).ok_or("Supply a bounded overline baseline.")? as f32;let h=line["height"].as_f64().filter(|v|v.is_finite()&&*v>0.&&*v<=100000.).ok_or("Supply a bounded positive overline height.")? as f32;if a>=b||b>=offsets.len(){return Err("Keep overlines inside their positioned text line.".into());}extra.push((offsets[a]..offsets[b],y,h));}
 Ok(extra)
}

fn glyph_paint_spans(layout:&photocraft_text::TextLayout,text:&str)->Vec<std::ops::Range<usize>>{
 let mut represented=layout.glyph_ranges.clone();represented.sort_by_key(|r|(r.start,r.end));let mut covered:Vec<std::ops::Range<usize>>=Vec::new();for r in represented{if let Some(previous)=covered.last_mut().filter(|p|p.end>=r.start){previous.end=previous.end.max(r.end);}else{covered.push(r);}}
 let directions:BTreeMap<usize,bool>=layout.clusters.iter().map(|c|(c.range.start,c.rtl)).collect();
 let tails:BTreeMap<usize,(usize,bool)>=layout.clusters.iter().filter(|c|c.advance>0.&&text.get(c.range.clone()).is_some_and(|s|!s.chars().all(char::is_whitespace))&&{let i=covered.partition_point(|r|r.start<=c.range.start);i==0||covered[i-1].end<=c.range.start}).map(|c|(c.range.start,(c.range.end,c.rtl))).collect();let heads:BTreeMap<usize,(usize,bool)>=tails.iter().map(|(&start,&(end,rtl))|(end,(start,rtl))).collect();
 layout.glyph_ranges.iter().map(|span|{
  let mut span=span.clone();if directions.get(&span.start)==Some(&true){while let Some(&(start,rtl))=heads.get(&span.start){if !rtl||start>=span.start{break;}span.start=start;}}else{while let Some(&(end,rtl))=tails.get(&span.end){if rtl||end<=span.end{break;}span.end=end;}}
 span
 }).collect()
}

fn glyph_paint_bands(layout:&photocraft_text::TextLayout,span:&std::ops::Range<usize>,ranges:&[std::ops::Range<usize>],offsets:&[usize],max_parts:usize)->Result<Vec<(usize,[f64;2])>,String>{
 let mut clusters:Vec<_>=layout.clusters.iter().filter(|c|c.range.start<span.end&&c.range.end>span.start&&c.advance>0.).collect();clusters.sort_by(|a,b|a.x.total_cmp(&b.x));
 if clusters.is_empty(){return Err("Restore measured caret clusters before dividing a shaped glyph.".into());}
 let low=clusters.iter().map(|c|f64::from(c.x)).fold(f64::INFINITY,f64::min);let high=clusters.last().map_or(low,|c|f64::from(c.x)+f64::from(c.advance));
 let character_at=|byte:usize|offsets.partition_point(|&b|b<byte);let mut parts=Vec::new();
 for (i,range) in ranges.iter().enumerate().filter(|(_,r)|r.start<span.end&&r.end>span.start){for (ci,c) in clusters.iter().enumerate(){
  let a=c.range.start.max(span.start).max(range.start);let b=c.range.end.min(span.end).min(range.end);if a>=b{continue;}
  let n=character_at(c.range.end)-character_at(c.range.start);if n==0{continue;}let a=(character_at(a)-character_at(c.range.start)) as f64/n as f64;let b=(character_at(b)-character_at(c.range.start)) as f64/n as f64;
  let x=f64::from(c.x);let advance=clusters.get(ci+1).map_or(f64::from(c.advance),|next|f64::from(next.x)-x);let (a,b)=if c.rtl{(x+advance*(1.-b),x+advance*(1.-a))}else{(x+advance*a,x+advance*b)};
  parts.push((i,[if a<=low+1e-6{-1e9}else{a},if b>=high-1e-6{1e9}else{b}]));if parts.len()>max_parts{return Err(format!("Keep this paint-region read within {max_parts} bounded regions."));}
 }}Ok(parts)
}

fn paint_decorations(layout:&photocraft_text::TextLayout,ranges:&[std::ops::Range<usize>],members:&[usize],extra:&[(std::ops::Range<usize>,f32,f32)],justified:bool)->Result<Vec<photocraft_text::layout::DecorationRect>,String>{
 let mut decorations=Vec::new();
   let mut visual:Vec<_>=layout.clusters.iter().collect();visual.sort_by(|a,b|a.x.total_cmp(&b.x));for d in &layout.decorations{for (ci,c) in visual.iter().enumerate().filter(|(_,c)|members.iter().any(|&j|c.range.start<ranges[j].end&&c.range.end>ranges[j].start)){let end=if justified{visual.get(ci+1).map_or(c.x+c.advance,|n|n.x).max(c.x+c.advance)}else{c.x+c.advance};let x0=d.x0.max(c.x);let x1=d.x1.min(end);if x1>x0{let mut part=*d;part.x0=x0;part.x1=x1;if decorations.len()>=10000{return Err("Keep selected text decorations within 10000 spans per line.".into());}decorations.push(part);}}}
   for (span,y,h) in extra{for (ci,c) in visual.iter().enumerate().filter(|(_,c)|members.iter().any(|&j|c.range.start<ranges[j].end&&c.range.end>ranges[j].start)&&c.range.start<span.end&&c.range.end>span.start){let end=if justified{visual.get(ci+1).map_or(c.x+c.advance,|n|n.x).max(c.x+c.advance)}else{c.x+c.advance};if decorations.len()>=10000{return Err("Keep selected text decorations within 10000 spans per line.".into());}decorations.push(photocraft_text::layout::DecorationRect{x0:c.x,y0:*y,x1:end,y1:y+h,style:0});}}
 Ok(decorations)
}

pub fn glyph_paths(engine:&mut photocraft_automation::Headless,p:&Value,filled:bool)->Result<Value,String>{
 use photocraft_doc::{Layer,LayerContent,LayerId,ShapeLayer,Path,PathOp,vector::{Knot,Subpath}};
 use photocraft_text::render::{glyph_outlines,PathEl};
 let active=engine.session.active().ok_or("Open the design before styled glyph strokes.")?;
 let LayerContent::Text(t)=&active.doc.layer(LayerId(p["layer"].as_u64().ok_or("Choose a native text layer.")?)).ok_or("Restore the native text layer.")?.content else{return Err("Choose editable native text for glyph strokes.".into());};
 let offsets:Vec<_>=t.text.char_indices().map(|(i,_)|i).chain(std::iter::once(t.text.len())).collect();
 let input=p["ranges"].as_array().filter(|r|r.len()<=1000).ok_or("Keep styled glyph strokes within 1000 contiguous ranges per line.")?;
 let mut ranges=Vec::new();let mut end=0;for range in input{let a=range["start"].as_u64().ok_or("Supply a character stroke start.")? as usize;let b=range["end"].as_u64().ok_or("Supply a character stroke end.")? as usize;if a<end||a>=b||b>=offsets.len(){return Err("Supply ordered nonoverlapping character stroke ranges.".into());}ranges.push(offsets[a]..offsets[b]);end=b;}
 let mut group_for=Vec::with_capacity(input.len());for (i,range) in input.iter().enumerate(){let group=match range.get("group"){None=>i,Some(v)=>v.as_u64().and_then(|n|usize::try_from(n).ok()).ok_or("Choose a valid native paint group.")?};if group>i||group<i&&group_for[group]!=group{return Err("Keep native paint groups anchored at their first range.".into());}group_for.push(group);}
 let mut text=photocraft_text::shared().lock().map_err(|_|"Reopen the native text engine.")?;let mut layout=text.layout(t,active.doc.resolution_dpi);
 let justified=if filled{justify_decorations(&mut text,t,active.doc.resolution_dpi,&mut layout)}else{false};
 let bounds=if let Some(value)=p.get("warpBounds"){
  if matches!(t.shape,photocraft_doc::text::TextShape::Path {..}){return Err("Choose paragraph preset warp separately from text on a path.".into());}
  let values=value.as_array().filter(|v|v.len()==4).ok_or("Supply four finite paragraph warp bounds.")?;
  let mut bounds=[0f32;4];for (i,v) in values.iter().enumerate(){bounds[i]=v.as_f64().filter(|v|v.is_finite()&&v.abs()<=1_000_000.).ok_or("Keep paragraph warp bounds finite and within one million pixels.")? as f32;}
  if bounds[0]>=bounds[2]||bounds[1]>=bounds[3]{return Err("Keep paragraph warp bounds positive.".into());}
  Some(bounds)
 }else{layout.bounds()};
 let warp=if p.get("warpBounds").is_some(){t.warp.as_ref().zip(bounds).and_then(|(w,b)|photocraft_text::warp::Warp::new(w,b))}else{photocraft_text::render::layout_deform(&layout,t)};
 let mut flows=Vec::new();if let Some(layers)=p.get("flowLayers"){
  let layers=layers.as_array().filter(|a|!a.is_empty()&&a.len()<=64).ok_or("Keep native flow coverage within sixty-four text layers.")?;
  for layer in layers{let id=photocraft_doc::LayerId(layer.as_u64().ok_or("Choose each native flow text layer explicitly.")?);let LayerContent::Text(part)=&active.doc.layer(id).ok_or("Restore every native flow text layer.")?.content else{return Err("Choose text layers for flow coverage.".into());};if part.text!=t.text{return Err("Keep the complete original text in every flow segment.".into());}flows.push(photocraft_text::render::layout_deform(&layout,part).ok_or("Attach every native flow segment to its path.")?);}
 }
 let warps:Vec<_>=if flows.is_empty(){vec![warp.as_ref()]}else{flows.iter().map(Some).collect()};let stroke_deform=if !filled&&warps.iter().any(|w|w.is_some_and(|w|matches!(w.place_glyph(0.),photocraft_text::warp::Placement::Bend))){Some(json!({"warp":t.warp,"bounds":bounds}))}else{None};let mut selected=layout.clone();selected.glyphs.clear();selected.glyph_ranges.clear();selected.decorations.clear();
 let spans=glyph_paint_spans(&layout,&t.text);
 let mut paths:Vec<Path>=ranges.iter().map(|_|Path::new(Vec::new())).collect();let mut glyphs=vec![Vec::new();ranges.len()];let mut budget=0usize;
 fn finish(knots:&mut Vec<Knot>,path:&mut Path){if knots.len()>1&&knots.first().unwrap().anchor==knots.last().unwrap().anchor{let last=knots.pop().unwrap();knots[0].in_ctrl=last.in_ctrl;}if knots.len()>1{path.subpaths.push(Subpath{closed:true,knots:std::mem::take(knots),op:PathOp::Combine});}else{knots.clear();}}
 fn append_outlines(outlines:Vec<photocraft_text::render::GlyphOutline>,path:&mut Path,budget:&mut usize)->Result<(),String>{
  for glyph in outlines{let mut knots=Vec::new();for el in glyph.elements{*budget+=1;if *budget>200_000{return Err("Reduce styled glyph outlines below 200000 commands per line.".into());}match el{
   PathEl::MoveTo(a)=>{finish(&mut knots,path);knots.push(Knot::corner(a[0],a[1]));},
   PathEl::LineTo(a)=>knots.push(Knot::corner(a[0],a[1])),
   PathEl::QuadTo(c,a)=>{let previous=knots.last_mut().ok_or("Restore a valid glyph contour.")?;previous.out_ctrl=photocraft_geom::Point::new(previous.anchor.x+(c[0]-previous.anchor.x)*2./3.,previous.anchor.y+(c[1]-previous.anchor.y)*2./3.);let mut next=Knot::corner(a[0],a[1]);next.in_ctrl=photocraft_geom::Point::new(a[0]+(c[0]-a[0])*2./3.,a[1]+(c[1]-a[1])*2./3.);knots.push(next);},
   PathEl::CurveTo(c,d,a)=>{knots.last_mut().ok_or("Restore a valid glyph contour.")?.out_ctrl=photocraft_geom::Point::new(c[0],c[1]);let mut next=Knot::corner(a[0],a[1]);next.in_ctrl=photocraft_geom::Point::new(d[0],d[1]);knots.push(next);},
   PathEl::Close=>finish(&mut knots,path)
  }}finish(&mut knots,path);}
  Ok(())
 }
 let raw=p["matrix"].as_array().filter(|a|a.len()==6).ok_or("Supply the character paint transform.")?;let values:Result<Vec<_>,_>=raw.iter().map(|v|v.as_f64().filter(|n|n.is_finite()&&n.abs()<=1e6).ok_or("Keep character paint transforms finite and bounded.")).collect();let transform=photocraft_geom::Affine{m:values?.try_into().map_err(|_|"Supply six character paint transform values.")?};
 let mut deformed=Vec::new();let mut partitions:Vec<(LayerContent,Value)>=Vec::new();let mut partition_pixels=0u64;
 for (glyph,span) in layout.glyphs.iter().zip(&spans){
  let span=span.clone();
  let first=ranges.partition_point(|r|r.end<=span.start);let last=ranges.partition_point(|r|r.start<span.end);if first>=last{continue;}if last-first!=1||ranges[first].start>span.start||ranges[first].end<span.end{
   let parts:Vec<_>=glyph_paint_bands(&layout,&span,&ranges,&offsets,64)?.into_iter().map(|(i,band)|json!({"range":group_for[i],"band":band})).collect();
   if let Some(bend)=warps.iter().flatten().find(|w|matches!(w.place_glyph(0.),photocraft_text::warp::Placement::Bend)){
    if !filled{
     selected.glyphs=vec![*glyph];selected.glyph_ranges=vec![span.clone()];selected.decorations.clear();
     let mut path=Path::new(Vec::new());append_outlines(glyph_outlines(&selected,&photocraft_geom::Affine::IDENTITY,None),&mut path,&mut budget)?;
     if path.subpaths.is_empty(){return Err("Choose an outline font before dividing bent glyph strokes.".into());}
     partitions.push((LayerContent::Shape(ShapeLayer{path,fill:None,..Default::default()}),json!({"parts":parts,"matrix":transform.m})));continue;
    }
    selected.glyphs=vec![*glyph];selected.glyph_ranges=vec![span.clone()];selected.decorations.clear();for style in &mut selected.styles{style.color=photocraft_color::Color::WHITE;}
    let bounds=photocraft_text::render::ink_rect_warped(&selected,&transform,Some(bend));
    partition_pixels=partition_pixels.saturating_add((u64::from(bounds.width())*u64::from(bounds.height())).saturating_mul(parts.len() as u64));
    if bounds.width()>4096||bounds.height()>4096||partition_pixels>16_000_000{return Err("Keep divided bent glyph masks within the native pixel budget.".into());}
    for part in parts{
     let band=[part["band"][0].as_f64().unwrap(),part["band"][1].as_f64().unwrap()];
     let rendered=photocraft_text::render::rasterize_warped_caret(&selected,&transform,active.doc.pixel_format(),t.antialias,bend,band);
     if rendered.rect.is_empty(){return Err("Choose an outline font and a bounded bent glyph before dividing its paint.".into());}
     deformed.push((rendered.surface,part["range"].clone()));
    }continue;
   }
   let frames:Vec<_>=warps.iter().filter_map(|w|photocraft_text::render::glyph_text_frame(&layout,glyph,*w)).collect();if frames.is_empty(){continue;}if frames.len()!=1{return Err("Give each divided glyph one visible rigid text frame.".into());}
   let frame=transform.mul(&frames[0]);
   selected.glyphs=vec![*glyph];selected.glyph_ranges=vec![span.clone()];selected.decorations.clear();
   let content=if filled{
    for style in &mut selected.styles{style.color=photocraft_color::Color::WHITE;}
    let bounds=photocraft_text::render::ink_rect_warped_many(&selected,&transform,&warps);partition_pixels=partition_pixels.saturating_add(u64::from(bounds.width())*u64::from(bounds.height()));
    if bounds.width()>4096||bounds.height()>4096||partition_pixels>16_000_000{return Err("Keep divided glyph masks within the existing native pixel budget.".into());}
    if bounds.is_empty(){continue;}let rendered=photocraft_text::render::rasterize_warped_many(&selected,&transform,active.doc.pixel_format(),t.antialias,&warps);if rendered.rect.is_empty(){return Err("Reduce this divided glyph to fit native raster memory.".into());}LayerContent::Raster(rendered.surface)
   }else{
    let outlines:Vec<_>=warps.iter().flat_map(|w|glyph_outlines(&selected,&photocraft_geom::Affine::IDENTITY,*w)).collect();let mut path=Path::new(Vec::new());append_outlines(outlines,&mut path,&mut budget)?;if path.subpaths.is_empty(){return Err("Choose an outline font before dividing a glyph stroke.".into());}photocraft_vector::flatten::validate_shape(&path,None).map_err(str::to_string)?;LayerContent::Shape(ShapeLayer{path,fill:None,..Default::default()})
   };
   partitions.push((content,json!({"parts":parts,"matrix":frame.m})));continue;
  }
  if filled{glyphs[first].push((*glyph,span));continue;}
  selected.glyphs.clear();selected.glyphs.push(*glyph);let path=&mut paths[group_for[first]];
  let outlines:Vec<_>=warps.iter().flat_map(|w|glyph_outlines(&selected,&photocraft_geom::Affine::IDENTITY,if stroke_deform.is_some(){None}else{*w})).collect();if outlines.is_empty()&&warp.is_none()&&photocraft_text::render::ink_bounds(&selected).is_some(){return Err("This font glyph has no vector outline for a native character stroke. Keep its editable text and use the preview renderer or choose an outline font.".into());}
  append_outlines(outlines,path,&mut budget)?;
 }
 if filled{
  if layout.lines.len()>1{return Err("Prepare character fill masks one positioned line at a time.".into());}
  let extra=overline_spans(p,&t.text)?;
  let mut masks=Vec::new();let mut pixels=partition_pixels;for i in 0..ranges.len(){
   if group_for[i]!=i{masks.push(None);continue;}let members:Vec<_>=(0..ranges.len()).filter(|&j|group_for[j]==i).collect();
   selected.glyphs=members.iter().flat_map(|&j|glyphs[j].iter().map(|(g,_)|*g)).collect();selected.glyph_ranges=members.iter().flat_map(|&j|glyphs[j].iter().map(|(_,r)|r.clone())).collect();selected.decorations.clear();
   selected.decorations=paint_decorations(&layout,&ranges,&members,&extra,justified)?;
   for style in &mut selected.styles{style.color=photocraft_color::Color::WHITE;}
   let bounds=photocraft_text::render::ink_rect_warped_many(&selected,&transform,&warps);let area=u64::from(bounds.width())*u64::from(bounds.height());pixels=pixels.saturating_add(area);if bounds.width()>4096||bounds.height()>4096||pixels>16_000_000{return Err("Keep character fill masks within 4096 pixels per side and 16 megapixels per line.".into());}
   if bounds.is_empty(){masks.push(None);continue;}let rendered=photocraft_text::render::rasterize_warped_many(&selected,&transform,active.doc.pixel_format(),t.antialias,&warps);if rendered.rect.is_empty(){return Err("The native character fill mask exceeded its raster budget. Reduce the text size and retry.".into());}masks.push(Some(rendered.surface));
  }
  let reference=if partitions.is_empty()&&deformed.is_empty(){None}else{
   let mut full=layout.clone();for style in &mut full.styles{style.color=photocraft_color::Color::WHITE;}
   let mut visual:Vec<_>=layout.clusters.iter().collect();visual.sort_by(|a,b|a.x.total_cmp(&b.x));for (span,y,h) in &extra{for (ci,c) in visual.iter().enumerate().filter(|(_,c)|c.range.start<span.end&&c.range.end>span.start){let end=if justified{visual.get(ci+1).map_or(c.x+c.advance,|n|n.x).max(c.x+c.advance)}else{c.x+c.advance};full.decorations.push(photocraft_text::layout::DecorationRect{x0:c.x,y0:*y,x1:end,y1:y+h,style:0});}}
   let bounds=photocraft_text::render::ink_rect_warped_many(&full,&transform,&warps);pixels=pixels.saturating_add(u64::from(bounds.width())*u64::from(bounds.height()));if bounds.width()>4096||bounds.height()>4096||pixels>16_000_000{return Err("Keep shared glyph paint coverage within the existing native pixel budget.".into());}
   let rendered=photocraft_text::render::rasterize_warped_many(&full,&transform,active.doc.pixel_format(),t.antialias,&warps);if rendered.rect.is_empty(){return Err("Reduce shared glyph coverage to fit native raster memory.".into());}Some(rendered.surface)
  };
  drop(text);let ids=engine.session.edit("Prepare native character fill masks",move|doc,_|{let layers=masks.into_iter().map(|mask|mask.map(|surface|{let layer=Layer::new("Character fill mask",LayerContent::Raster(surface));let id=layer.id;doc.layers.push(layer);id.0})).collect::<Vec<_>>();let partitions=partitions.into_iter().map(|(content,mut meta)|{let layer=Layer::new("Divided glyph paint source",content);meta["layer"]=json!(layer.id.0);doc.layers.push(layer);meta}).collect::<Vec<_>>();let deformed=deformed.into_iter().map(|(surface,range)|{let layer=Layer::new("Bent glyph paint region",LayerContent::Raster(surface));let id=layer.id.0;doc.layers.push(layer);json!({"layer":id,"range":range})}).collect::<Vec<_>>();let reference=reference.map(|surface|{let layer=Layer::new("Shared glyph paint coverage",LayerContent::Raster(surface));let id=layer.id;doc.layers.push(layer);id.0});Ok(json!({"layers":layers,"partitions":partitions,"deformed":deformed,"reference":reference}))}).map_err(|e|e.to_string())?;return Ok(ids);
 }
 drop(text);for path in &paths{photocraft_vector::flatten::validate_shape(path,None).map_err(str::to_string)?;}
 let result=engine.session.edit("Prepare positioned styled glyph paths",move|doc,_|{
  let layers=paths.into_iter().map(|path|if path.subpaths.is_empty(){None}else{let layer=Layer::new("Styled glyph stroke",LayerContent::Shape(ShapeLayer{path,fill:None,..Default::default()}));let id=layer.id;doc.layers.push(layer);Some(id.0)}).collect::<Vec<_>>();
  let partitions=partitions.into_iter().map(|(content,mut meta)|{let layer=Layer::new("Divided glyph stroke source",content);meta["layer"]=json!(layer.id.0);doc.layers.push(layer);meta}).collect::<Vec<_>>();
  Ok(json!({"layers":layers,"partitions":partitions,"deform":stroke_deform}))
 }).map_err(|e|e.to_string())?;Ok(result)
}

/// Measure all flow segments with the same sampler that places native path text.
pub fn path_info(engine:&photocraft_automation::Headless,p:&Value)->Result<Value,String>{
 let active=engine.session.active().ok_or("Open the native design before measuring its text path.")?;
 let id=photocraft_doc::LayerId(p["layer"].as_u64().ok_or("Choose the native text path shape.")?);
 let photocraft_doc::LayerContent::Shape(shape)=&active.doc.layer(id).ok_or("Restore the native text path shape.")?.content else{return Err("Choose a native path shape.".into());};
 if shape.path.subpaths.is_empty()||shape.path.subpaths.len()>64{return Err("Keep a text flow between one and sixty-four subpaths.".into());}
 let mut total=0.;let rows:Result<Vec<_>,String>=shape.path.subpaths.iter().enumerate().map(|(i,s)|{
  let geometry=photocraft_text::warp::PathGeometry::new(s,false).ok_or("Give every text flow subpath a finite nonzero length.")?;
  let length=geometry.canonical_length_f32();if !length.is_finite()||length<=0.||length>1_000_000.{return Err("Keep each text flow subpath below one million pixels.".into());}
  total+=f64::from(length);if total>1_000_000.{return Err("Keep total text flow length below one million pixels.".into());}
  Ok(json!({"subpath":i,"length":length}))
 }).collect();Ok(json!({"subpaths":rows?}))
}

/// Keep full-line shaping while giving this segment a single, bounded traversal.
pub fn flow_path(engine:&mut photocraft_automation::Headless,p:&Value)->Result<Value,String>{
 let id=photocraft_doc::LayerId(p["layer"].as_u64().ok_or("Choose the native flow text layer.")?);
 let start=p["start"].as_f64().filter(|n|n.is_finite()&&n.abs()<=1_000_000.).ok_or("Keep the native flow offset finite and bounded.")? as f32;
 let last=p["last"].as_bool().ok_or("Identify the final text flow segment explicitly.")?;
 let active=engine.session.active().ok_or("Open the design before placing flow text.")?;
 let photocraft_doc::LayerContent::Text(t)=&active.doc.layer(id).ok_or("Restore the native flow text layer.")?.content else{return Err("Choose a native text layer.".into());};
 let photocraft_doc::text::TextShape::Path{path,flip,..}=&t.shape else{return Err("Attach flow text to its path before setting its interval.".into());};
 let geometry=photocraft_text::warp::PathGeometry::new(path,false).ok_or("Give the native flow path a nonzero length.")?;
 let mut end=geometry.canonical_length_f32();if !end.is_finite()||end<=0.||end>1_000_000.{return Err("Keep the native flow path below one million pixels.".into());}
 // A shared endpoint belongs to the next segment; use the preceding representable f32.
 if !last{end=f32::from_bits(end.to_bits()-1);}
 let mut path=path.clone();if path.closed{path.closed=false;path.knots.push(path.knots[0].clone());}
 let shape=photocraft_doc::text::TextShape::Path{path,start,end:Some(end.max(start)),flip:*flip};
 engine.session.edit("Place native text flow segment",move|doc,_|{let photocraft_doc::LayerContent::Text(t)=&mut doc.layer_mut(id).unwrap().content else{unreachable!()};t.shape=shape;Ok(())}).map_err(|e|e.to_string())?;
 Ok(json!({"layer":id.0}))
}

fn svg_path(outline:Vec<photocraft_text::render::PathEl>,count:&mut usize)->Result<String,String>{
 use photocraft_text::render::PathEl;
 let mut path=String::new();
 for element in outline{
  *count+=1;if *count>250_000{return Err("Keep SVG text within 250,000 path commands; split the text before exporting.".into());}
  let (command,points)=match element{PathEl::MoveTo(a)=>("M",vec![a]),PathEl::LineTo(a)=>("L",vec![a]),PathEl::QuadTo(a,b)=>("Q",vec![a,b]),PathEl::CurveTo(a,b,c)=>("C",vec![a,b,c]),PathEl::Close=>("Z",vec![])};
  path.push_str(command);for point in points{for v in point{if !v.is_finite()||v.abs()>1_000_000.{return Err("Keep exported glyph coordinates finite and bounded.".into());}path.push_str(&format!("{v} "));}}
 }
 Ok(path)
}

/// Read document-space glyph paths without converting the editable source or its history.
pub fn svg_outlines(engine:&photocraft_automation::Headless,p:&Value)->Result<Value,String>{
 let active=engine.session.active().ok_or("Open the design before reading SVG glyphs.")?;
 let id=photocraft_doc::LayerId(p["layer"].as_u64().ok_or("Choose the owned SVG text source.")?);
 let photocraft_doc::LayerContent::Text(t)=&active.doc.layer(id).ok_or("Restore the owned SVG text source.")?.content else{return Err("Keep an editable outline-font source before SVG export.".into());};
 let values=p["matrix"].as_array().filter(|v|v.len()==6).ok_or("Supply the complete SVG glyph transform.")?;
 let mut m=[0.;6];for(i,v)in values.iter().enumerate(){m[i]=v.as_f64().filter(|v|v.is_finite()&&v.abs()<=1_000_000.).ok_or("Keep the SVG glyph transform finite and bounded.")?;}
 if (m[0]*m[3]-m[1]*m[2]).abs()<1e-12{return Err("Keep an invertible SVG glyph transform.".into());}
 let mut text=photocraft_text::shared().lock().map_err(|_|"Reopen the native text engine.")?;let mut layout=text.layout(t,active.doc.resolution_dpi);let justified=justify_decorations(&mut text,t,active.doc.resolution_dpi,&mut layout);

 if layout.decorations.len()>10000{return Err("Keep SVG text decorations within ten thousand spans.".into());}
 if !photocraft_text::render::supports_caret_masks(&layout){return Err("Choose outline-font glyphs before native SVG export; bitmap or color glyph fallback is unavailable.".into());}
 let warp=if let Some(value)=p.get("warpBounds"){
  let values=value.as_array().filter(|v|v.len()==4).ok_or("Supply four shared paragraph warp bounds.")?;let mut b=[0f32;4];
  for(i,v)in values.iter().enumerate(){b[i]=v.as_f64().filter(|v|v.is_finite()&&v.abs()<=1_000_000.).ok_or("Keep paragraph warp bounds finite and bounded.")? as f32;}
  if b[0]>=b[2]||b[1]>=b[3]{return Err("Keep paragraph warp bounds positive.".into());}
  t.warp.as_ref().and_then(|w|photocraft_text::warp::Warp::new(w,b))
 }else{photocraft_text::render::layout_deform(&layout,t)};
 // Keep the glyph warp frame independent of extra overline ink, as in glyph_paths.
 let extra=overline_spans(p,&t.text)?;if !extra.is_empty()&&p.get("paintRanges").is_none(){
  if layout.lines.len()>1{return Err("Prepare exported overlines one positioned line at a time.".into());}
  let mut visual:Vec<_>=layout.clusters.iter().collect();visual.sort_by(|a,b|a.x.total_cmp(&b.x));let mut overlines=Vec::new();
  for (span,y,h) in &extra{for (ci,c) in visual.iter().enumerate().filter(|(_,c)|c.range.start<span.end&&c.range.end>span.start){let end=if justified{visual.get(ci+1).map_or(c.x+c.advance,|n|n.x).max(c.x+c.advance)}else{c.x+c.advance};if layout.decorations.len()+overlines.len()>=10000{return Err("Keep SVG text decorations within ten thousand spans.".into());}overlines.push(photocraft_text::layout::DecorationRect{x0:c.x,y0:*y,x1:end,y1:y+h,style:0});}}
  // Join touching spans before deformation so alpha masks have no per-character seams.
  overlines.sort_by(|a,b|a.y0.total_cmp(&b.y0).then(a.y1.total_cmp(&b.y1)).then(a.x0.total_cmp(&b.x0)));
  let mut merged:Vec<photocraft_text::layout::DecorationRect>=Vec::new();for d in overlines{if let Some(last)=merged.last_mut(){if last.y0==d.y0&&last.y1==d.y1&&d.x0<=last.x1{last.x1=last.x1.max(d.x1);continue;}}merged.push(d);}
  layout.decorations.extend(merged);
 }

 let coverage_request = match p.get("coverageContours") {
  None => false,
  Some(Value::Bool(value)) => *value,
  _ => return Err("Choose an explicit SVG coverage-contour read.".into()),
 };
 if coverage_request && (p.get("paintRanges").is_some() || p.get("paintFields").is_some()) {
  return Err("Read native coverage contours only for one shared glyph paint.".into());
 }
 let field_request=match p.get("paintFields"){None=>false,Some(Value::Bool(v))=>*v,_=>return Err("Choose an explicit SVG paint-field read.".into())};
 if field_request&&(p.get("paintRanges").is_none()||layout.lines.len()!=1||layout.vertical||matches!(t.shape,photocraft_doc::text::TextShape::Path{..})){return Err("Read paint fields from one positioned horizontal text line with explicit ranges; retain path and vertical text contours.".into());}
 let _field_memory=if field_request{Some(photocraft_raster::memory::try_reserve_operation(64*1024*1024).map_err(|e|e.to_string())?)}else{None};
 let mut field_outlines:Option<Vec<Vec<Vec<photocraft_text::render::PathEl>>>>=None;
 let mut divided_paints=false;
 let mut fill_paths:Option<Vec<Vec<usize>>>=None;
 let outlines:Vec<_>=if let Some(value)=p.get("paintRanges"){
  let input=value.as_array().filter(|r|r.len()<=1000).ok_or("Keep vector character paints within 1000 ordered ranges per line.")?;
  let offsets:Vec<_>=t.text.char_indices().map(|(i,_)|i).chain(std::iter::once(t.text.len())).collect();let mut ranges=Vec::new();let mut end=0;
  for r in input{let a=r["start"].as_u64().ok_or("Supply a vector paint character start.")? as usize;let b=r["end"].as_u64().ok_or("Supply a vector paint character end.")? as usize;if a<end||a>=b||b>=offsets.len(){return Err("Keep vector paint ranges ordered, nonoverlapping and inside their text line.".into());}ranges.push(offsets[a]..offsets[b]);end=b;}
  if field_request{
   let bounds=photocraft_text::render::ink_rect(&layout,&photocraft_geom::Affine::IDENTITY);
   if !bounds.is_empty(){
    let (left,right)=(f64::from(bounds.x0)-2.,f64::from(bounds.x1)+2.);let mut top=f64::from(bounds.y0)-2.;let mut bottom=f64::from(bounds.y1)+2.;
    for(_,y,h)in &extra{top=top.min(f64::from(*y)-2.);bottom=bottom.max(f64::from(*y+*h)+2.);}
    if [left,right,top,bottom].iter().any(|v|!v.is_finite()||v.abs()>1_000_000.){return Err("Keep original SVG paint fields inside bounded text coordinates.".into());}
    let mut selected=layout.clone();selected.glyphs.clear();selected.glyph_ranges.clear();selected.decorations.clear();let mut fields=vec![Vec::new();ranges.len()];let mut field_commands=0usize;
    for(range,band)in glyph_paint_bands(&layout,&(0..t.text.len()),&ranges,&offsets,10000)?{
     let(a,b)=(band[0].max(left),band[1].min(right));if a>=b{continue;}
     selected.decorations=vec![photocraft_text::layout::DecorationRect{x0:a as f32,y0:top as f32,x1:b as f32,y1:bottom as f32,style:0}];
     for outline in photocraft_text::render::painted_outlines(&selected,&photocraft_geom::Affine{m},warp.as_ref()){field_commands=field_commands.saturating_add(outline.len());if field_commands>250_000{return Err("Keep SVG paint fields within 250000 commands; split the text before export.".into());}fields[range].push(outline);}
    }
    field_outlines=Some(fields);
   }else{field_outlines=Some(vec![Vec::new();ranges.len()]);}
  }
  fill_paths=Some(vec![Vec::new();ranges.len()]);let spans=glyph_paint_spans(&layout,&t.text);let mut outlines=Vec::new();
  for glyph in photocraft_text::render::glyph_outlines(&layout,&photocraft_geom::Affine{m},warp.as_ref()){
   let span=&spans[glyph.glyph_index];let first=ranges.partition_point(|r|r.end<=span.start);let last=ranges.partition_point(|r|r.start<span.end);if first>=last{continue;}
   if last-first!=1||ranges[first].start>span.start||ranges[first].end<span.end{
    divided_paints=true;
    let mut selected=layout.clone();selected.glyphs=vec![layout.glyphs[glyph.glyph_index]];selected.glyph_ranges=vec![span.clone()];selected.decorations.clear();
    for (range,band) in glyph_paint_bands(&layout,span,&ranges,&offsets,64)?{
     let elements=photocraft_text::render::caret_outlines(&selected,&photocraft_geom::Affine{m},warp.as_ref(),band,250_000).ok_or("Keep divided vector glyph contours finite and within 250000 commands.")?;
     if !elements.is_empty(){outlines.push((elements,Some(range)));}
    }
   }else{outlines.push((glyph.elements,Some(first)));}
  }
  for range in 0..ranges.len(){
   let mut selected=layout.clone();selected.glyphs.clear();selected.glyph_ranges.clear();selected.decorations=paint_decorations(&layout,&ranges,&[range],&extra,justified)?;
   // Join touching equal-height spans before bending to avoid same-paint seams.
   selected.decorations.sort_by(|a,b|a.y0.total_cmp(&b.y0).then(a.y1.total_cmp(&b.y1)).then(a.x0.total_cmp(&b.x0)));
   let mut merged:Vec<photocraft_text::layout::DecorationRect>=Vec::new();for d in selected.decorations{if let Some(last)=merged.last_mut(){if last.y0==d.y0&&last.y1==d.y1&&d.x0<=last.x1{last.x1=last.x1.max(d.x1);continue;}}merged.push(d);}selected.decorations=merged;
   outlines.extend(photocraft_text::render::painted_outlines(&selected,&photocraft_geom::Affine{m},warp.as_ref()).into_iter().map(|path|(path,Some(range))));
  }outlines
 }else if coverage_request {
  let outline = photocraft_text::render::coverage_outlines(&layout, &photocraft_geom::Affine { m }, warp.as_ref(), 250_000)
   .ok_or("Keep native SVG coverage contours within 250000 closed commands.")?;
  vec![(outline, None)]
 }else{photocraft_text::render::painted_outlines(&layout,&photocraft_geom::Affine{m},warp.as_ref()).into_iter().map(|path|(path,None)).collect()};
 let mut paths=Vec::new();let mut count=0;
 for (outline,range) in outlines{
  let path=svg_path(outline,&mut count)?;
  if !path.is_empty(){if let Some(range)=range{fill_paths.as_mut().unwrap()[range].push(paths.len());}paths.push(path);}
 }
 let mut paint_fields=None;
 if let Some(fields)=field_outlines{let mut encoded=Vec::new();for group in fields{let mut paths=Vec::new();for outline in group{let path=svg_path(outline,&mut count)?;if !path.is_empty(){paths.push(path);}}encoded.push(paths);}paint_fields=Some(encoded);}
 let mut result=json!({"paths":paths,"commands":count,"space":"document","paintContours":true,"coverageContours":coverage_request,"overlineContours":true,"fillContours":fill_paths.is_some(),"rangedDecorationContours":true,"fills":fill_paths});if field_request{result["paintFields"]=json!(paint_fields);result["paintFieldContours"]=json!(true);result["paintFieldMode"]=json!(if divided_paints{"caret"}else{"layers"});}Ok(result)
}
