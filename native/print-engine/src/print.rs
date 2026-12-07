//! Local SVG-page print bridge. All image/font bytes are embedded, never fetched.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use designcraft_compose::Cache;
use designcraft_doc::{Asset, AssetData, AssetId, Content, Document, Graphic, Hyperlink, HyperlinkDest, HyperlinkSource, Item, ItemId, Shape, SpreadRef, build::NewDocument};
use designcraft_geom::{Affine, Rect, shapes};
use designcraft_pdf::{Marks, PdfOptions, Standard, export_pdf_with_report};
use serde_json::{Value, json};
use std::{collections::HashSet, fs, path::Path, sync::Arc};

fn number(value: &Value, low: f64, high: f64, name: &str) -> Result<f64, String> {
    value.as_f64().filter(|v| v.is_finite() && *v >= low && *v <= high).ok_or_else(|| format!("Choose {name} from {low} to {high}."))
}
fn validate_svg(svg: &str, families: &HashSet<String>, font_bytes: &[Vec<u8>], font_names: &[String]) -> Result<(), String> {
    let xml = roxmltree::Document::parse(svg).map_err(|e| format!("Cannot print malformed SVG: {e}"))?;
    if xml.root_element().tag_name().name() != "svg" { return Err("Print pages must be SVG documents.".into()); }
    for node in xml.descendants().filter(|n| n.is_element()) {
        let tag = node.tag_name().name();
        if !["svg","g","defs","path","rect","circle","ellipse","line","polyline","polygon","text","tspan","textPath","image","clipPath","mask","linearGradient","radialGradient","stop","pattern","filter","feGaussianBlur","feOffset","feFlood","feComposite","feBlend","feColorMatrix","feMerge","feMergeNode","title","desc","use"].contains(&tag) {
            return Err(format!("Native print does not yet support SVG {tag}. Preserve the design and use another output format."));
        }
        for attribute in node.attributes() {
            let value = attribute.value();
            if attribute.name().starts_with("on") { return Err("Active SVG content cannot be printed.".into()); }
            if attribute.name() == "href" && !value.starts_with('#') && !(tag=="image" && ["data:image/png;base64,","data:image/jpeg;base64,","data:image/webp;base64,"].iter().any(|prefix|value.starts_with(prefix))) {
                return Err("Print only embedded PNG/JPEG/WebP images and local SVG references. External resources and interactive links require a qualified export path.".into());
            }
            if value.contains("url(") {
                for url in value.split("url(").skip(1) {
                    if !url.trim_start().trim_start_matches(['\'','"']).starts_with('#') { return Err("Print resources must be embedded; external CSS URLs are unavailable.".into()); }
                }
            }
            let declarations = if attribute.name()=="font-family" { vec![value] } else if attribute.name()=="style" {
                value.split(';').filter_map(|s|s.split_once(':')).filter(|(k,_)|k.trim()=="font-family").map(|(_,v)|v).collect()
            } else { Vec::new() };
            for declaration in declarations {
                let family=declaration.split(',').next().unwrap_or("").trim().trim_matches(['\'','"']).to_lowercase();
                if !families.contains(&family) { return Err(format!("The exact print font {family} is missing. Restore its local font file before exporting.")); }
            }
        }
    }
    for node in xml.descendants().filter(|n| n.is_text() && n.ancestors().any(|p|p.is_element()&&p.tag_name().name()=="text")) {
        let family=node.ancestors().filter(|p|p.is_element()).find_map(|p|{
            p.attribute("font-family").map(str::to_string).or_else(||p.attribute("style").and_then(|style|style.split(';').filter_map(|v|v.split_once(':')).find(|(key,_)|key.trim()=="font-family").map(|(_,value)|value.to_string())))
        }).ok_or("Choose an explicit local font for every print text object.")?;
        let family=family.split(',').next().unwrap_or("").trim().trim_matches(['\'','"']).to_lowercase();
        let faces:Vec<_>=font_bytes.iter().enumerate().filter_map(|(index,bytes)|ttf_parser::Face::parse(bytes,0).ok().map(|face|(index,face))).filter(|(index,face)|font_names[*index].to_lowercase()==family || face.names().into_iter().filter(|n|[1,16].contains(&n.name_id)).filter_map(|n|n.to_string()).any(|name|name.to_lowercase()==family)).map(|(_,face)|face).collect();
        for character in node.text().unwrap_or("").chars().filter(|c|!c.is_control()&&!c.is_whitespace()&&!matches!(*c,'\u{200c}'|'\u{200d}'|'\u{fe00}'..='\u{fe0f}'|'\u{e0100}'..='\u{e01ef}')) {
            if !faces.iter().any(|face|face.glyph_index(character).is_some()) { return Err(format!("The print font {family} has no glyph for {character}. Choose a local font covering this text; no substitute was exported.")); }
        }
    }
    Ok(())
}
fn fonts(job: &Value) -> Result<(Vec<Vec<u8>>, HashSet<String>, Vec<String>), String> {
    let mut files=Vec::new();let mut aliases=Vec::new();let mut total=0usize;
    let mut families=HashSet::new();
    let entries=job["fonts"].as_array().ok_or("Supply explicit local print fonts, or an empty list.")?;
    if entries.len()>64 { return Err("Print at most 64 font files in one job.".into()); }
    for entry in entries {
        let mut bytes=STANDARD.decode(entry["base64"].as_str().ok_or("Supply embedded font bytes.")?).map_err(|e|e.to_string())?;
        if bytes.len()>8*1024*1024 { return Err("Each compressed print font must be below eight MiB.".into()); }
        if bytes.starts_with(b"wOF2") || bytes.starts_with(b"wOFF") {
            if bytes.len()<20 || u32::from_be_bytes(bytes[16..20].try_into().map_err(|_|"Invalid font header")?)>16*1024*1024 { return Err("The expanded print font exceeds sixteen MiB.".into()); }
            bytes=if bytes.starts_with(b"wOF2"){wuff::decompress_woff2(&bytes)}else{wuff::decompress_woff1(&bytes)}.map_err(|e|format!("Cannot decode the chosen print font: {e:?}"))?;
        }
        if bytes.len()>16*1024*1024 { return Err("The expanded print font exceeds sixteen MiB.".into()); }
        total+=bytes.len();if total>64*1024*1024{return Err("The expanded print fonts exceed sixty-four MiB. Export fewer font families.".into());}
        let face=ttf_parser::Face::parse(&bytes,0).map_err(|e|format!("Cannot read the chosen print font: {e:?}"))?;
        if face.permissions()==Some(ttf_parser::Permissions::Restricted) || !face.is_subsetting_allowed() || !face.is_outline_embedding_allowed() {
            return Err("This font forbids the embedding/subsetting required by PDF export. Choose an appropriately licensed local font.".into());
        }
        let declared=entry["family"].as_str().ok_or("Name each print font family.")?.to_lowercase();
        let names:HashSet<String>=face.names().into_iter().filter(|n|[1,16].contains(&n.name_id)).filter_map(|n|n.to_string()).map(|n|n.to_lowercase()).collect();
        if !names.contains(&declared) && entry["alias"].as_bool()!=Some(true) { return Err(format!("The supplied font bytes do not match {declared}. Restore the exact design font.")); }
        families.extend(names);families.insert(declared.clone());aliases.push(declared);
        files.push(bytes);
    }
    Ok((files,families,aliases))
}
pub fn render(root: &Path, params: &Value) -> Result<Value,String> {
    let id=params["job"].as_str().filter(|v|v.len()==36 && v.chars().all(|c|c.is_ascii_hexdigit()||c=='-')).ok_or("Use a host-created print job ID.")?;
    let path=root.join("print").join(format!("{id}.json")).canonicalize().map_err(|e|format!("The local print job is missing: {e}"))?;
    if !path.starts_with(root.canonicalize().map_err(|e|e.to_string())?) { return Err("The print job is outside Canvas storage.".into()); }
    if fs::metadata(&path).map_err(|e|e.to_string())?.len()>64*1024*1024 { return Err("This print job exceeds sixty-four MiB.".into()); }
    let job:Value=serde_json::from_slice(&fs::read(path).map_err(|e|e.to_string())?).map_err(|e|format!("Cannot read the local print job: {e}"))?;
    let pages=job["svgPages"].as_array().filter(|p|!p.is_empty()&&p.len()<=100).ok_or("Print one to one hundred selected pages.")?;
    let sizes=job["sizes"].as_array().filter(|p|p.len()==pages.len()).ok_or("Supply the actual size of every selected page.")?;
    if !job["imposition"].is_null() { return Err("Native folded-sheet export is not qualified yet; export ordinary pages while preserving the imposition request.".into()); }
    let standard=match job["standard"].as_str().unwrap_or("pdf") {"pdf"=>Standard::None,"pdfx4"=>Standard::PdfX4,_=>return Err("Choose PDF or PDF/X-4.".into())};
    if standard==Standard::PdfX4 && job["profile"].as_str()!=Some("fogra39") { return Err("Choose the verified Coated FOGRA39 profile before PDF/X-4 export.".into()); }
    let bleed=number(&job["bleedMm"],0.0,25.0,"bleed millimeters")?*72.0/25.4;
    let overlap_requested=match job.get("analyticOverlap"){None|Some(Value::Null)|Some(Value::Bool(false))=>false,Some(Value::Bool(true))=>true,_=>return Err("Choose an explicit analytic overlap print mode.".into())};
    if overlap_requested&&(job["analyticGradient"]!=true||job["links"].as_array().is_some_and(|pages|pages.iter().any(|p|p.as_array().is_some_and(|links|!links.is_empty())))){return Err("Analytic overlap print needs its explicit gradient mode without unowned hyperlink regions; preserve linked scenes and choose SVG or PNG.".into());}
    if overlap_requested&&standard==Standard::PdfX4{return Err("PDF/X-4 cannot yet preserve this overlap backdrop through its print profile. Choose ordinary PDF or SVG; your editable design stays unchanged.".into());}
    let mut overlap=None;
    let analytic=match job.get("analyticGradient"){None|Some(Value::Null)|Some(Value::Bool(false))=>None,Some(Value::Bool(true))=>{
        if pages.len()!=1||bleed!=0.||job["cropMarks"].as_bool().unwrap_or(false){return Err("Analytic gradient print currently needs one ordinary page without bleed or marks; keep your print settings and choose SVG or PNG.".into());}
        let source=pages[0].as_str().ok_or("Supply SVG page text.")?;let width=number(&sizes[0]["width"],1.,100000.,"page width")?;let height=number(&sizes[0]["height"],1.,100000.,"page height")?;
        if overlap_requested{overlap=Some(crate::linear_svg::parse_overlap(source,width,height)?);None}else{Some(crate::linear_svg::parse(source,width,height)?)}
    },_=>return Err("Choose an explicit analytic gradient print mode.".into())};
    let (font_bytes,families,font_names)=fonts(&job)?;
    let title=job["title"].as_str().unwrap_or("Canvas design");
    let mut doc=Document::new(&NewDocument{title:title.into(),pages:pages.len(),facing_pages:false,bleed:[bleed;4],..Default::default()});
    let layer=doc.default_layer();
    for (index,page) in pages.iter().enumerate() {
        let svg=page.as_str().ok_or("Supply SVG text for each selected page.")?;
        validate_svg(svg,&families,&font_bytes,&font_names)?;
        let width=number(&sizes[index]["width"],1.0,20000.0,"page width")?*0.75;
        let height=number(&sizes[index]["height"],1.0,20000.0,"page height")?*0.75;
        let spread=Arc::make_mut(&mut doc.spreads[index]);spread.pages[0].width=width;spread.pages[0].height=height;
        let asset=AssetId(doc.alloc());
        doc.assets.insert(asset,Arc::new(Asset{id:asset,name:format!("Page {}",index+1),mime:"image/svg+xml".into(),data:AssetData::embedded(svg.as_bytes().to_vec()),..Default::default()}));
        let mut item=Item::new(ItemId(doc.alloc()),layer,Shape::Rectangle,shapes::rectangle(Rect::new(-bleed,-bleed,width+bleed,height+bleed)));
        item.content=Content::Graphic(Graphic{layer_options:None,asset,size:(width+2.0*bleed,height+2.0*bleed),xf:Affine::translate((-bleed,-bleed)),clip:None,auto_fit:Default::default(),fit_align:4,crop:[0.0;4],wrap:Default::default(),fill:Default::default()});
        doc.insert_item(SpreadRef::Doc(index),item,None).map_err(|e|e.to_string())?;
        if let Some(links)=job["links"].get(index).and_then(Value::as_array) {
            if links.len()>1000 { return Err("Print at most one thousand links per page.".into()); }
            if standard==Standard::PdfX4 && !links.is_empty() { return Err("Choose ordinary PDF to retain interactive links. This PDF/X-4 print path does not preserve interactive annotations.".into()); }
            for link in links {
                let url=link["url"].as_str().filter(|u|designcraft_doc::is_safe_link_url(u)).ok_or("Choose a safe web or email PDF link.")?;
                let x=number(&link["x"],-100000.0,100000.0,"link x")?*0.75;
                let y=number(&link["y"],-100000.0,100000.0,"link y")?*0.75;
                let w=number(&link["width"],0.0,100000.0,"link width")?*0.75;
                let h=number(&link["height"],0.0,100000.0,"link height")?*0.75;
                let id=ItemId(doc.alloc());let frame=Item::new(id,layer,Shape::Rectangle,shapes::rectangle(Rect::new(x,y,x+w,y+h)));
                doc.insert_item(SpreadRef::Doc(index),frame,None).map_err(|e|e.to_string())?;
                let link_id=doc.alloc();doc.hyperlinks.push(Hyperlink{id:link_id,name:url.into(),source:HyperlinkSource::Item{id},dest:HyperlinkDest::Url(url.into())});
            }
        }
    }
    let options=PdfOptions{svg_fonts:font_bytes,svg_font_names:font_names,managed_svg_rgb:true,standard,bleed:bleed>0.0,marks:Marks{crop:job["cropMarks"].as_bool().unwrap_or(false),..Marks::NONE},title:Some(title.into()),compress_images:false,..Default::default()};
    let report=if let Some(plan)=overlap{crate::overlap::render(plan,sizes[0]["width"].as_f64().unwrap(),sizes[0]["height"].as_f64().unwrap(),title,&options)?}else{export_pdf_with_report(&doc,&Cache::new(),&options).map_err(|e|e.to_string())?};
    if !report.warnings.is_empty() { return Err(format!("Native print could not preserve every requested feature: {}",report.warnings.join("; "))); }
    let bytes=if let Some(gradient)=analytic {designcraft_pdf::analytic_gradient(&report.bytes,&gradient).map_err(|e|e.to_string())?}else{report.bytes};
    if bytes.len()>40*1024*1024 { return Err("The PDF exceeds the forty MiB native transport bound. Export fewer pages.".into()); }
    Ok(json!({"base64":STANDARD.encode(&bytes),"pages":report.pages,"standard":job["standard"].as_str().unwrap_or("pdf")}))
}
