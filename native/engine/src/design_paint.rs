use photocraft_automation::Headless;
use photocraft_color::{BlendMode,ColorMode,SampleType,convert::srgb_to_linear};
use photocraft_doc::{LayerContent,LayerId,PixelFormat};
use photocraft_raster::Surface;
use serde_json::{Value,json};

fn numbers(v:&Value,n:usize)->Result<Vec<f64>,String>{
 let a=v.as_array().filter(|a|a.len()==n).ok_or("Supply complete native gradient coordinates.")?;
 a.iter().map(|v|v.as_f64().filter(|v|v.is_finite()&&v.abs()<=1e6).ok_or_else(||"Supply finite bounded gradient coordinates.".into())).collect()
}
fn sample(kind:&str,c:&[f64],x:f64,y:f64)->Option<f64>{
 let (dx,dy)=(c[2]-c[0],c[3]-c[1]);let (px,py)=(x-c[0],y-c[1]);
 if kind=="linear"{let d=dx*dx+dy*dy;return (d>1e-20).then(||(px*dx+py*dy)/d);}
 let dr=c[5]-c[4];let a=dx*dx+dy*dy-dr*dr;let b=-2.*(px*dx+py*dy+c[4]*dr);let d=px*px+py*py-c[4]*c[4];
 let roots=if a.abs()<1e-15{if b.abs()<1e-15{return None;}vec![-d/b]}else{let q=b*b-4.*a*d;if q<0.{return None;}vec![(-b-q.sqrt())/(2.*a),(-b+q.sqrt())/(2.*a)]};
 roots.into_iter().filter(|t|t.is_finite()&&c[4]+t*dr>=0.).max_by(f64::total_cmp)
}
pub fn gradient(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let id=LayerId(p["layer"].as_u64().ok_or("Choose a native gradient layer.")?);let g=&p["gradient"];
 let kind=g["kind"].as_str().filter(|s|matches!(*s,"linear"|"radial")).ok_or("Choose a linear or radial gradient.")?;
 let m=numbers(&g["matrix"],6)?;let c=numbers(&g["coords"],if kind=="linear"{4}else{6})?;
 if kind=="radial"&&(c[4]<0.||c[5]<0.){return Err("Keep gradient radii nonnegative.".into());}
 let det=m[0]*m[3]-m[1]*m[2];if det.abs()<1e-12{return Err("Keep an invertible gradient transform.".into());}
 let raw=g["stops"].as_array().filter(|a|!a.is_empty()&&a.len()<=256).ok_or("Supply one to 256 native gradient stops.")?;
 let mut stops=Vec::new();for stop in raw{let a=numbers(stop,5)?;if !(0.0..=1.0).contains(&a[0])||a[1..].iter().any(|v|!(0.0..=1.0).contains(v)){return Err("Keep gradient offsets and RGBA stops inside [0,1].".into());}stops.push(a);}stops.sort_by(|a,b|a[0].total_cmp(&b[0]));
 let active=engine.session.active().ok_or("Open the native design before painting.")?;let doc=&active.doc;
 if doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_000_000{return Err("Use a bounded float RGB design before gradient painting.".into());}
 let mut isolated=(**doc).clone();let mut layer=doc.layer(id).ok_or("Restore the native gradient layer.")?.clone();layer.opacity=1.;layer.blend=BlendMode::Normal;isolated.layers=vec![layer];let coverage=photocraft_compose::render(&isolated,doc.bounds());let mut data=Vec::with_capacity(coverage.px.len()*4);
 for (i,pixel) in coverage.px.iter().enumerate(){
  let (x,y)=((i%doc.size.width as usize) as f64+0.5-m[4],(i/doc.size.width as usize) as f64+0.5-m[5]);let (u,v)=((m[3]*x-m[2]*y)/det,(-m[1]*x+m[0]*y)/det);
  let mut rgba=[0.;4];if pixel[3]>0.{if let Some(t)=sample(kind,&c,u,v){let t=t.clamp(0.,1.);let j=stops.partition_point(|s|s[0]<=t);let (a,b)=(&stops[j.saturating_sub(1)],&stops[j.min(stops.len()-1)]);let f=if b[0]>a[0]{((t-a[0])/(b[0]-a[0])).clamp(0.,1.)}else{0.};for k in 0..4{rgba[k]=(a[k+1]+(b[k+1]-a[k+1])*f) as f32;}for v in &mut rgba[..3]{*v=srgb_to_linear(*v);}rgba[3]*=pixel[3];}}
  data.extend_from_slice(&rgba);
 }
 let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(doc.bounds(),&data);surface.prune();
 engine.session.edit("Compose design gradient",move|doc,_|{doc.layer_mut(id).unwrap().content=LayerContent::Raster(surface);Ok(())}).map_err(|e|e.to_string())?;Ok(json!({"layer":id.0}))
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test] fn gradient_coordinates_cover_linear_radial_and_degenerate_cases(){
  assert_eq!(sample("linear",&[0.,0.,10.,0.],5.,2.),Some(0.5));assert_eq!(sample("radial",&[0.,0.,0.,0.,0.,10.],3.,4.),Some(0.5));assert_eq!(sample("linear",&[0.,0.,0.,0.],0.,0.),None);assert_eq!(sample("radial",&[0.,0.,0.,0.,5.,10.],0.,0.),Some(-1.));
 }
}
