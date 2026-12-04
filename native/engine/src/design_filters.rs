// Design filter formulas follow the retained Fabric renderer's sRGB controls.
// Evaluate on an export-owned composite; never flatten the editable Photo graph.
use photocraft_automation::Headless;
use photocraft_color::{ColorMode,SampleType,convert::{linear_to_srgb,srgb_to_linear}};
use photocraft_doc::{Layer,LayerContent,PixelFormat};
use photocraft_raster::Surface;
use serde_json::{Value,json};

fn parse(p:&Value)->Result<Vec<(&str,f32)>,String>{
 let filters=p["filters"].as_array().filter(|a|a.len()<=32).ok_or("Keep at most 32 native design image filters.")?;
 filters.iter().map(|f|{
  let kind=f["type"].as_str().ok_or("Choose a design filter type.")?;
  let low=match kind{"brightness"|"contrast"|"saturation"|"hue"=>-1.,"blur"|"vignette"|"grayscale"|"sepia"=>0.,_=>return Err("Choose a connected design filter.".into())};
  let high=if kind=="blur"{0.25}else{1.};
  let amount=f["value"].as_f64().filter(|v|v.is_finite()&&*v>=low&&*v<=high).ok_or("Restore a bounded numeric design filter amount.")?;
  if matches!(kind,"grayscale"|"sepia")&&amount!=0.&&amount!=1.{return Err("Choose an explicit on/off design filter value.".into());}
  Ok((kind,amount as f32))
 }).collect()
}
fn color(rgb:[f32;3],kind:&str,v:f32,x:f32,y:f32)->[f32;3]{
 let [r,g,b]=rgb;
 let out=match kind{
  "brightness"=>rgb.map(|c|c+v),
  "contrast"=>{let factor=1.015*(v+1.)/(1.015-v);rgb.map(|c|factor*(c-0.5)+0.5)},
  "saturation"=>{let max=r.max(g).max(b);rgb.map(|c|c-(max-c)*v)},
  "hue"=>{let(c,s)=( (v*std::f32::consts::PI).cos(),(v*std::f32::consts::PI).sin());let a=(1.-c)/3.;let q=s/3_f32.sqrt();[r*(c+a)+g*(a-q)+b*(a+q),r*(a+q)+g*(c+a)+b*(a-q),r*(a-q)+g*(a+q)+b*(c+a)]},
  "grayscale"=>[(r+g+b)/3.;3],
  "sepia"=>[0.393*r+0.769*g+0.189*b,0.349*r+0.686*g+0.168*b,0.272*r+0.534*g+0.131*b],
  "vignette"=>{let t=((x.hypot(y)*std::f32::consts::SQRT_2-0.35)/0.7).clamp(0.,1.);rgb.map(|c|c*(1.-t*t*(3.-2.*t)*v))},
  _=>rgb,
 };
 out.map(|c|c.clamp(0.,1.))
}
fn blur(pixels:&mut Vec<[f32;4]>,width:usize,height:usize,amount:f32){
 // Deterministic separable triangular sampling, with alpha-weighted RGB and
 // clamped edge coordinates. The retained CPU renderer uses this 29-tap kernel.
 let radius=width.min(height) as f32*amount*0.12;
 for horizontal in [true,false]{
  let mut out=vec![[0.;4];pixels.len()];
  for y in 0..height{for x in 0..width{
   let mut sum=[0.;4];let mut total=0.;
   for j in -14..=14{
    let fraction=j as f32/15.;let weight=1.-fraction.abs();let offset=(radius*fraction).floor() as isize;
    let sx=if horizontal{(x as isize+offset).clamp(0,width as isize-1) as usize}else{x};
    let sy=if horizontal{y}else{(y as isize+offset).clamp(0,height as isize-1) as usize};
    let p=pixels[sy*width+sx];let a=p[3]*weight;
    for c in 0..3{sum[c]+=p[c]*a;}sum[3]+=a;total+=weight;
   }
   if sum[3]>0.{let alpha=sum[3];for c in &mut sum[..3]{*c/=alpha;}}sum[3]/=total;out[y*width+x]=sum;
  }}
  *pixels=out;
 }
}
pub fn apply(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let filters=parse(p)?;
 let doc=&engine.session.active().ok_or("Open an owned image source before filtering.")?.doc;
 if doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_000_000{return Err("Use a bounded float RGB source for design filtering.".into());}
 let srgb=photocraft_cms::Builtin::Srgb.profile().to_bytes();if doc.icc_profile.as_ref().is_some_and(|p|p.as_slice()!=srgb.as_slice()){return Err("Convert the owned design source to sRGB before filtering.".into());}
 if filters.is_empty(){return Ok(json!({"filters":0}));}
 let (width,height)=(doc.size.width as usize,doc.size.height as usize);let bounds=doc.bounds();
 let mut composed=photocraft_compose::render(doc,bounds);let mut pixels=std::mem::take(&mut composed.px);
 for p in &mut pixels{for c in &mut p[..3]{*c=linear_to_srgb(*c);}}
 for (kind,amount) in &filters{
  if *amount==0.{continue;}
  if *kind=="blur"{blur(&mut pixels,width,height,*amount);continue;}
  for (i,p) in pixels.iter_mut().enumerate(){let rgb=color([p[0],p[1],p[2]],kind,*amount,(i%width) as f32/width as f32-0.5,(i/width) as f32/height as f32-0.5);p[..3].copy_from_slice(&rgb);}
 }
 let mut data=Vec::with_capacity(pixels.len()*4);for mut p in pixels{for c in &mut p[..3]{*c=srgb_to_linear(*c);}data.extend_from_slice(&p);}
 let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(bounds,&data);surface.prune();
 let layer=Layer::new("Design image filters",LayerContent::Raster(surface));
 engine.session.edit("Evaluate design image filters",move|doc,_|{doc.layers=vec![layer];doc.selection=None;Ok(())}).map_err(|e|e.to_string())?;
 Ok(json!({"filters":filters.len(),"space":"srgb","precision":"float","blur":"deterministic-triangle-29"}))
}
