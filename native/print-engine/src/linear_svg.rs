//! Strict source ownership for the analytic vector-gradient print path.
use designcraft_pdf::AnalyticGradient;
use roxmltree::Node;
const ERROR: &str = "PDF needs its actual opaque full-page solid background and one supported gradient-filled vector object; preserve the design and choose SVG or PNG for overlapping paints, strokes or effects.";
type Matrix = [f64; 6];
fn property<'a>(n: Node<'a, 'a>, key: &str) -> Option<&'a str> {
    n.attribute("style").and_then(|s| s.split(';').filter_map(|v| v.split_once(':')).rev().find(|(k, _)| k.trim().eq_ignore_ascii_case(key)).map(|(_, v)| v.trim())).or_else(|| n.attribute(key))
}
fn number(s: &str) -> Result<f64, String> { s.trim().parse::<f64>().ok().filter(|v| v.is_finite() && v.abs() <= 1e6).ok_or_else(|| ERROR.into()) }
fn scalar(n: Node<'_, '_>, key: &str) -> Result<f64, String> { let v = number(property(n, key).unwrap_or("1"))?; if (0.0..=1.0).contains(&v) { Ok(v) } else { Err(ERROR.into()) } }
fn color(s: &str) -> Result<[f64; 4], String> {
    if s == "white" { return Ok([1.,1.,1.,1.]); }
    if s == "black" { return Ok([0.,0.,0.,1.]); }
    if let Some(s) = s.strip_prefix('#') {
        if s.len() == 6 || s.len() == 8 {
            let mut rgba = [1.;4]; for (i, v) in rgba.iter_mut().enumerate().take(s.len()/2) { *v = u8::from_str_radix(&s[i*2..i*2+2],16).map_err(|_|ERROR.to_string())? as f64 / 255.; } return Ok(rgba);
        }
    }
    let (s, alpha) = if let Some(s) = s.strip_prefix("rgba(") { (s, true) } else if let Some(s) = s.strip_prefix("rgb(") { (s, false) } else { return Err(ERROR.into()); };
    let parts = s.strip_suffix(')').ok_or(ERROR)?.split(',').map(number).collect::<Result<Vec<_>,_>>()?;
    if parts.len() != if alpha {4}else{3} || parts[..3].iter().any(|v| !(0.0..=255.0).contains(v)) || alpha && !(0.0..=1.0).contains(&parts[3]) { return Err(ERROR.into()); }
    Ok([parts[0]/255.,parts[1]/255.,parts[2]/255.,if alpha {parts[3]}else{1.}])
}
fn transform(n: Node<'_, '_>) -> Result<Matrix,String> {
    let mut m = [1.,0.,0.,1.,0.,0.];
    for node in n.ancestors().filter(|n| n.is_element()).collect::<Vec<_>>().into_iter().rev() {
        let Some(t) = node.attribute("transform") else {continue;};
        let v = t.trim().strip_prefix("matrix(").and_then(|s|s.strip_suffix(')')).ok_or(ERROR)?.split([',',' ']).filter(|s|!s.is_empty()).map(number).collect::<Result<Vec<_>,_>>()?;
        if v.len()!=6 {return Err(ERROR.into());}
        m=[m[0]*v[0]+m[2]*v[1],m[1]*v[0]+m[3]*v[1],m[0]*v[2]+m[2]*v[3],m[1]*v[2]+m[3]*v[3],m[0]*v[4]+m[2]*v[5]+m[4],m[1]*v[4]+m[3]*v[5]+m[5]];
    }
    Ok(m)
}
fn covers(n: Node<'_, '_>, width:f64,height:f64) -> Result<bool,String> {
    if n.tag_name().name()!="rect" {return Ok(false);}
    let x=number(n.attribute("x").unwrap_or("0"))?;let y=number(n.attribute("y").unwrap_or("0"))?;
    let w=number(n.attribute("width").ok_or(ERROR)?)?;let h=number(n.attribute("height").ok_or(ERROR)?)?;
    if number(n.attribute("rx").unwrap_or("0"))?!=0. || number(n.attribute("ry").unwrap_or("0"))?!=0. {return Ok(false);}
    let m=transform(n)?;let x0=m[0]*x+m[2]*y+m[4];let y0=m[1]*x+m[3]*y+m[5];
    Ok(m[1].abs()<1e-9&&m[2].abs()<1e-9&&x0.abs()<1e-9&&y0.abs()<1e-9&&(m[0]*w-width).abs()<1e-9&&(m[3]*h-height).abs()<1e-9)
}
pub fn parse(svg:&str,width:f64,height:f64)->Result<AnalyticGradient,String>{
    if svg.len()>16*1024*1024 {return Err(ERROR.into());}
    let xml=roxmltree::Document::parse(svg).map_err(|_|ERROR.to_string())?;
    if xml.descendants().count()>100_000 {return Err(ERROR.into());}
    let root=xml.root_element();
    if let Some(v)=root.attribute("viewBox") {let v=v.split([',',' ']).filter(|s|!s.is_empty()).map(number).collect::<Result<Vec<_>,_>>()?;if v!=[0.,0.,width,height]{return Err(ERROR.into());}}
    let mut ids=std::collections::HashSet::new();
    for n in xml.descendants().filter(|n|n.is_element()) {
        if n.attribute("style").is_some_and(|s|s.split(';').filter_map(|v|v.split_once(':')).any(|(k,_)|{let k=k.trim().to_ascii_lowercase();!["fill","fill-opacity","fill-rule","opacity","mix-blend-mode","stroke","stroke-width","stroke-opacity","stroke-dasharray","stroke-dashoffset","stroke-linecap","stroke-linejoin","stroke-miterlimit","clip-path","clip-rule","stop-color","stop-opacity","display","visibility","color-interpolation","paint-order","vector-effect","filter","mask"].contains(&k.as_str())})){return Err(ERROR.into());}
        if n!=root&&n.tag_name().name()=="svg"||n.attribute("id").is_some_and(|id|!ids.insert(id))||property(n,"display").is_some_and(|v|v!="inline")||property(n,"visibility").is_some_and(|v|v!="visible")||property(n,"color-interpolation").is_some_and(|v|!matches!(v,"sRGB"|"auto")) {return Err(ERROR.into());}
        if matches!(n.tag_name().name(),"image"|"text"|"use"|"mask"|"filter"|"pattern"|"a") || property(n,"filter").is_some_and(|v|v!="none") || property(n,"mask").is_some_and(|v|v!="none") {return Err(ERROR.into());}
        if property(n,"stroke").is_some_and(|v|v!="none"&&v!="transparent") && number(property(n,"stroke-width").unwrap_or("1"))?!=0. {return Err(ERROR.into());}
    }
    let painted=xml.descendants().filter(|n|n.is_element()&&matches!(n.tag_name().name(),"rect"|"path"|"circle"|"ellipse"|"polygon"|"polyline")).filter(|n|!n.ancestors().any(|a|a.is_element()&&matches!(a.tag_name().name(),"defs"|"clipPath"))).filter(|n|property(*n,"fill")!=Some("none")&&property(*n,"fill-opacity")!=Some("0")).collect::<Vec<_>>();
    if painted.len()!=2 {return Err(ERROR.into());}
    let background=painted[0];let node=painted[1];let back=color(property(background,"fill").ok_or(ERROR)?)?;
    if back[3]!=1.||scalar(background,"fill-opacity")?!=1.||!covers(background,width,height)? {return Err(ERROR.into());}
    for n in background.ancestors().filter(|n|n.is_element()) {
        if scalar(n,"opacity")?!=1.||scalar(n,"fill-opacity")?!=1.||property(n,"mix-blend-mode").is_some_and(|v|v!="normal") {return Err(ERROR.into());}
        if let Some(c)=property(n,"clip-path") {
            let id=c.strip_prefix("url(#").and_then(|s|s.strip_suffix(')')).ok_or(ERROR)?;
            let clip=xml.descendants().find(|n|n.attribute("id")==Some(id)&&n.tag_name().name()=="clipPath").ok_or(ERROR)?;
            let children=clip.children().filter(|n|n.is_element()).collect::<Vec<_>>();
            if clip.attribute("clipPathUnits").is_some_and(|v|v!="userSpaceOnUse")||children.len()!=1||property(clip,"clip-path").is_some()||property(children[0],"clip-path").is_some()||!covers(children[0],width,height)? {return Err(ERROR.into());}
        }
    }
    let id=property(node,"fill").and_then(|s|s.strip_prefix("url(#")).and_then(|s|s.strip_suffix(')')).ok_or(ERROR)?;
    let gradient=xml.descendants().find(|n|n.attribute("id")==Some(id)&&matches!(n.tag_name().name(),"linearGradient"|"radialGradient")).ok_or(ERROR)?;
    if gradient.attribute("spreadMethod").is_some_and(|v|v!="pad")||gradient.attribute("href").is_some() {return Err(ERROR.into());}
    let stops=gradient.children().filter(|n|n.is_element()&&n.tag_name().name()=="stop").collect::<Vec<_>>();
    if stops.len()!=2 {return Err(ERROR.into());}
    let mut values=[[0.;5];2];
    for (i,n) in stops.into_iter().enumerate() {
        let offset=n.attribute("offset").ok_or(ERROR)?;let offset=if let Some(v)=offset.strip_suffix('%'){number(v)?/100.}else{number(offset)?};
        if offset!=i as f64 {return Err(ERROR.into());}
        let c=color(property(n,"stop-color").ok_or(ERROR)?)?;values[i]=[offset,c[0],c[1],c[2],c[3]*scalar(n,"stop-opacity")?];
    }
    for parent in node.ancestors().skip(1).filter(|n|n.is_element()) {if scalar(parent,"fill-opacity")?!=1. {return Err(ERROR.into());}}
    let mut opacity=scalar(node,"fill-opacity")?;let mut blend="normal";let mut blended=false;
    for n in node.ancestors().filter(|n|n.is_element()) {
        opacity*=scalar(n,"opacity")?;
        if let Some(v)=property(n,"mix-blend-mode").filter(|v|*v!="normal") {
            if blended||!matches!(v,"multiply"|"screen") {return Err(ERROR.into());}blend=v;blended=true;
        } else if blended&&n.parent_element().is_some()&&n.tag_name().name()=="g"&&property(n,"opacity").is_some_and(|v|v!="1") {return Err(ERROR.into());}
    }
    Ok(AnalyticGradient{stops:values,backdrop:[back[0],back[1],back[2]],opacity,blend:blend.into()})
}


pub struct OverlapPlan {
    pub variants: Vec<(String, AnalyticGradient)>,
    pub regions: Vec<(usize, [f64; 4])>,
}
fn styled(svg: &str, node: Node<'_, '_>, declarations: &str) -> Result<String,String> {
    if let Some(attribute) = node.attributes().find(|a|a.name()=="style") {
        let range=attribute.range();let at=range.end.checked_sub(1).ok_or(ERROR)?;
        if !matches!(svg.as_bytes().get(at),Some(b'"'|b'\'')){return Err(ERROR.into());}
        Ok(format!("{};{}{}", &svg[..at],declarations,&svg[at..]))
    } else {
        let at=node.attributes().last().ok_or(ERROR)?.range().end;
        Ok(format!("{} style=\"{}\"{}",&svg[..at],declarations,&svg[at..]))
    }
}
pub fn parse_overlap(svg:&str,width:f64,height:f64)->Result<OverlapPlan,String>{
    if svg.len()>16*1024*1024{return Err(ERROR.into());}
    let xml=roxmltree::Document::parse(svg).map_err(|_|ERROR.to_string())?;
    if xml.descendants().count()>100_000{return Err(ERROR.into());}
    let painted=xml.descendants().filter(|n|n.is_element()&&matches!(n.tag_name().name(),"rect"|"path"|"circle"|"ellipse"|"polygon"|"polyline")).filter(|n|!n.ancestors().any(|a|a.is_element()&&matches!(a.tag_name().name(),"defs"|"clipPath"))).filter(|n|property(*n,"fill")!=Some("none")&&property(*n,"fill-opacity")!=Some("0")).collect::<Vec<_>>();
    if !(3..=5).contains(&painted.len()){return Err(ERROR.into());}
    let page_clips=painted[0].ancestors().filter(|n|n.is_element()).filter_map(|n|property(n,"clip-path")).collect::<Vec<_>>();
    let mut priors=Vec::new();
    for &prior in &painted[1..painted.len()-1]{
        if prior.tag_name().name()!="rect"||number(prior.attribute("rx").unwrap_or("0"))?!=0.||number(prior.attribute("ry").unwrap_or("0"))?!=0.||property(prior,"mix-blend-mode").is_some_and(|v|v!="normal"){return Err(ERROR.into());}
        let source=color(property(prior,"fill").ok_or(ERROR)?)?;let alpha=source[3]*scalar(prior,"opacity")?*scalar(prior,"fill-opacity")?;
        for n in prior.ancestors().filter(|n|n.is_element()){
            if n!=prior&&(scalar(n,"opacity")?!=1.||scalar(n,"fill-opacity")?!=1.||property(n,"mix-blend-mode").is_some_and(|v|v!="normal"))||property(n,"clip-path").is_some_and(|c|!page_clips.contains(&c)){return Err(ERROR.into());}
        }
        let m=transform(prior)?;if m[1].abs()>1e-9||m[2].abs()>1e-9||m[0]<=0.||m[3]<=0.{return Err(ERROR.into());}
        let x=number(prior.attribute("x").unwrap_or("0"))?;let y=number(prior.attribute("y").unwrap_or("0"))?;let w=number(prior.attribute("width").ok_or(ERROR)?)?;let h=number(prior.attribute("height").ok_or(ERROR)?)?;if w<=0.||h<=0.{return Err(ERROR.into());}
        let bounds=[(m[0]*x+m[4]).max(0.),(m[3]*y+m[5]).max(0.),(m[0]*(x+w)+m[4]).min(width),(m[3]*(y+h)+m[5]).min(height)];
        if bounds.iter().any(|v|!v.is_finite()||(v-v.round()).abs()>1e-9)||bounds[2]<=bounds[0]||bounds[3]<=bounds[1]{return Err(ERROR.into());}
        priors.push((bounds,source,alpha));
    }
    // Edit from the end so earlier original XML byte positions remain valid.
    let mut outside_svg=svg.to_string();
    for &prior in painted[1..painted.len()-1].iter().rev(){outside_svg=styled(&outside_svg,prior,"fill:none")?;}
    let outside=parse(&outside_svg,width,height)?;
    let mut xs=vec![0.,width];let mut ys=vec![0.,height];
    for (b,_,_) in &priors{xs.extend([b[0],b[2]]);ys.extend([b[1],b[3]]);}
    xs.sort_by(f64::total_cmp);xs.dedup();ys.sort_by(f64::total_cmp);ys.dedup();
    let mut regions:Vec<(usize,[f64;4])>=Vec::new();
    for y in ys.windows(2){
        let mut row:Vec<(usize,[f64;4])>=Vec::new();
        for x in xs.windows(2){
            let mask=priors.iter().enumerate().fold(0,|mask,(i,(b,_,_))|if x[0]>=b[0]&&x[1]<=b[2]&&y[0]>=b[1]&&y[1]<=b[3]{mask|(1<<i)}else{mask});
            if mask==0{continue;}
            if let Some((_,b))=row.last_mut().filter(|(previous,b)|*previous==mask&&b[0]+b[2]==x[0]){b[2]+=x[1]-x[0];}
            else{row.push((mask,[x[0],y[0],x[1]-x[0],y[1]-y[0]]));}
        }
        for (mask,b) in row{
            if let Some((_,previous))=regions.iter_mut().find(|(m,p)|*m==mask&&p[0]==b[0]&&p[2]==b[2]&&p[1]+p[3]==b[1]){previous[3]+=b[3];}
            else{regions.push((mask,b));}
        }
    }
    if regions.is_empty()||regions.len()>64{return Err(ERROR.into());}
    let decode=|v:f64|if v<=0.04045{v/12.92}else{((v+0.055)/1.055).powf(2.4)};
    let encode=|v:f64|if v<=0.0031308{v*12.92}else{1.055*v.powf(1./2.4)-0.055};
    let derived=roxmltree::Document::parse(&outside_svg).map_err(|_|ERROR.to_string())?;
    let background=derived.descendants().find(|n|n.is_element()&&matches!(n.tag_name().name(),"rect"|"path"|"circle"|"ellipse"|"polygon"|"polyline")&&!n.ancestors().any(|a|a.is_element()&&matches!(a.tag_name().name(),"defs"|"clipPath"))&&property(*n,"fill")!=Some("none")&&property(*n,"fill-opacity")!=Some("0")).ok_or(ERROR)?;
    let mut variants=Vec::new();let mut mapped=std::collections::BTreeMap::new();let mut bytes=outside_svg.len();
    for mask in regions.iter().map(|(m,_)|*m).collect::<std::collections::BTreeSet<_>>(){
        let mut back=outside.backdrop.map(decode);
        for (i,(_,source,alpha)) in priors.iter().enumerate(){if mask&(1<<i)!=0{for c in 0..3{back[c]=back[c]*(1.-alpha)+decode(source[c])*alpha;}}}
        let back=back.map(encode);
        if bytes.checked_add(outside_svg.len()).and_then(|v|v.checked_add(256)).is_none_or(|v|v>32*1024*1024){return Err(ERROR.into());}
        let source=styled(&outside_svg,background,&format!("fill:rgb({:.12},{:.12},{:.12});fill-opacity:1;opacity:1",back[0]*255.,back[1]*255.,back[2]*255.))?;
        bytes=bytes.checked_add(source.len()).ok_or(ERROR)?;if bytes>32*1024*1024{return Err(ERROR.into());}
        let gradient=parse(&source,width,height)?;mapped.insert(mask,variants.len()+1);variants.push((source,gradient));
    }
    for (mask,_) in &mut regions{*mask=*mapped.get(mask).ok_or(ERROR)?;}
    variants.insert(0,(outside_svg,outside));
    Ok(OverlapPlan{variants,regions})
}
