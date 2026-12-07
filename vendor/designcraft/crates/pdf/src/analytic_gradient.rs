//! Exact linear-light composition of one source-owned vector gradient onto its verified backdrop.
use craft_pdf::syntax::{Pdf, object::{Array, Dict, Name, Object, ObjectIdentifier}};
use crate::{PdfError, Result};
use crate::optional_content::{append_with, edited_with, trailer_and_size};

#[derive(Clone, Debug)]
pub struct AnalyticGradient {
    pub stops: [[f64; 5]; 2],
    pub backdrop: [f64; 3],
    pub opacity: f64,
    pub blend: String,
}
fn invalid() -> PdfError { PdfError::Write("PDF needs a verified solid backdrop and one supported vector gradient; keep the design and choose SVG or PNG".into()) }
fn linear(v: f64) -> f64 { if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) } }
impl AnalyticGradient {
    fn calculator(&self) -> Result<String> {
        if self.stops[0][0] != 0. || self.stops[1][0] != 1. ||
            self.stops.iter().flatten().chain(self.backdrop.iter()).chain(std::iter::once(&self.opacity)).any(|v| !v.is_finite() || !(0.0..=1.0).contains(v)) ||
            !matches!(self.blend.as_str(), "normal" | "multiply" | "screen") { return Err(invalid()); }
        let mut channels = Vec::new();
        for k in 0..3 {
            let a = self.stops[0]; let b = self.stops[1]; let back = linear(self.backdrop[k]);
            let mode = match self.blend.as_str() {
                "multiply" => format!(" {back:.12} mul"),
                "screen" => format!(" 1 {back:.12} sub mul {back:.12} add"),
                _ => String::new(),
            };
            let alpha0 = a[4] * self.opacity; let delta_alpha = (b[4] - a[4]) * self.opacity;
            channels.push(format!("dup {:.12} mul {:.12} add dup .04045 le {{ 12.92 div }} {{ .055 add 1.055 div 2.4 exp }} ifelse{mode} 1 index {delta_alpha:.12} mul {alpha0:.12} add mul exch {delta_alpha:.12} mul {alpha0:.12} add 1 exch sub {back:.12} mul add dup .0031308 le {{ 12.92 mul }} {{ .416666666667 exp 1.055 mul .055 sub }} ifelse", b[k+1]-a[k+1], a[k+1]));
        }
        Ok(format!("{{ dup {} exch dup {} exch {} }}", channels[0], channels[1], channels[2]))
    }
}
fn rgb(dict: &Dict<'_>) -> bool {
    if dict.get::<Name<'_>>(b"ColorSpace").is_some_and(|n| n.as_ref() == b"DeviceRGB") { return true; }
    dict.get::<Array<'_>>(b"ColorSpace").is_some_and(|a| {
        a.iter::<Name<'_>>().next().is_some_and(|n| n.as_ref() == b"ICCBased") &&
        a.iter::<Object<'_>>().nth(1).is_some_and(|o| matches!(o, Object::Stream(s) if s.dict().get::<i32>(b"N") == Some(3)))
    })
}
/// The caller admits the actual SVG's backdrop/paint/group ownership before generating this PDF.
/// Only the sole RGB shading and its owned opacity states change; paths, clips, fonts, profiles and intents retain their bytes.
pub fn analytic_gradient(bytes: &[u8], gradient: &AnalyticGradient) -> Result<Vec<u8>> {
    if bytes.len() > 40 * 1024 * 1024 { return Err(invalid()); }
    let code = gradient.calculator()?;
    let pdf = Pdf::new(bytes.to_vec()).map_err(|_| invalid())?;
    let (_, _, size) = trailer_and_size(bytes, invalid, invalid)?;
    let function = format!("<</FunctionType 4/Domain[0 1]/Range[0 1 0 1 0 1]/Length {}>>\nstream\n{}\nendstream", code.len(), code);
    let mut changes = vec![(ObjectIdentifier { obj_number: size, gen_number: 0 }, function.into_bytes())];
    let reference = format!("{size} 0 R");
    let mut count = 0;
    for object in pdf.objects() {
        let Object::Dict(dict) = object else { continue; };
        let body = if matches!(dict.get::<i32>(b"ShadingType"), Some(2 | 3)) && rgb(&dict) {
            count += 1;
            edited_with(&dict, &[(b"Function", reference.as_bytes())], invalid)?
        } else if dict.get::<Name<'_>>(b"Type").is_some_and(|n| n.as_ref() == b"ExtGState") {
            edited_with(&dict, &[(b"ca", b"1"), (b"CA", b"1"), (b"SMask", b"/None"), (b"BM", b"/Normal")], invalid)?
        } else { continue; };
        if changes.len() >= 1000 { return Err(invalid()); }
        changes.push((dict.obj_id().ok_or_else(invalid)?, body));
    }
    if count != 1 { return Err(invalid()); }
    let output = append_with(bytes, &changes, None, invalid, invalid)?;
    if output.len() > 40 * 1024 * 1024 { return Err(invalid()); }
    Ok(output)
}

/// Preserve the actual RGB working space of an opaque analytic-region page at the PDF/X boundary.
/// The caller has constructed this page exclusively from validated opaque RGB vector forms.
/// Paint profiles and the print output intent stay untouched; unrelated or mixed-color pages refuse.
pub fn opaque_rgb_page_group(bytes: &[u8]) -> Result<Vec<u8>> {
    if bytes.len() > 40 * 1024 * 1024 { return Err(invalid()); }
    let pdf=Pdf::new(bytes.to_vec()).map_err(|_|invalid())?;
    let mut color_space=None;let mut profile_bytes:Option<Vec<u8>>=None;let mut groups=0;
    for object in pdf.objects() {
        let dict=match object{Object::Dict(d)=>d,Object::Stream(s)=>s.dict().clone(),_=>continue};
        if dict.get::<Name<'_>>(b"Subtype").is_some_and(|n|n.as_ref()==b"Image"){return Err(invalid());}
        let Some(group)=dict.get::<Dict<'_>>(b"Group") else{continue};
        if !group.get::<Name<'_>>(b"S").is_some_and(|n|n.as_ref()==b"Transparency"){return Err(invalid());}
        let cs=group.get::<Array<'_>>(b"CS").ok_or_else(invalid)?;
        if cs.iter::<Object<'_>>().count()!=2||!cs.iter::<Name<'_>>().next().is_some_and(|n|n.as_ref()==b"ICCBased"){return Err(invalid());}
        let Some(Object::Stream(icc))=cs.iter::<Object<'_>>().nth(1) else{return Err(invalid())};
        if icc.dict().get::<i32>(b"N")!=Some(3){return Err(invalid());}
        let data=icc.decoded_within(1024*1024).map_err(|_|invalid())?;
        if data.len()<128||&data[36..40]!=b"acsp"||&data[16..20]!=b"RGB "||profile_bytes.as_ref().is_some_and(|p|p.as_slice()!=data.as_ref()){return Err(invalid());}
        if color_space.is_none(){color_space=Some(format!("[{}]",std::str::from_utf8(cs.data()).map_err(|_|invalid())?));profile_bytes=Some(data.to_vec());}
        groups+=1;if groups>1000{return Err(invalid());}
    }
    let cs=color_space.ok_or_else(invalid)?;
    let group=format!("<</S /Transparency/CS {cs}/I true>>");
    let mut changes=Vec::new();
    for object in pdf.objects(){
        let Object::Dict(dict)=object else{continue};
        if !dict.get::<Name<'_>>(b"Type").is_some_and(|n|n.as_ref()==b"Page"){continue;}
        if dict.contains_key(b"Group"){return Err(invalid());}
        changes.push((dict.obj_id().ok_or_else(invalid)?,edited_with(&dict,&[(b"Group",group.as_bytes())],invalid)?));
    }
    if changes.len()!=1{return Err(invalid());}
    let result=append_with(bytes,&changes,None,invalid,invalid)?;
    if result.len()>40*1024*1024{return Err(invalid());}
    Ok(result)
}
