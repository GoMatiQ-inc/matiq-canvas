use photocraft_automation::Headless;
use photocraft_color::{BlendMode,ColorMode,SampleType};
use photocraft_doc::{Layer,LayerContent,LayerId,PixelFormat};
use photocraft_geom::Affine;
use photocraft_raster::Surface;
use serde_json::{Value,json};

// Exact unit-pixel area between two parallel caret boundaries. The original glyph's
// outer antialias coverage is applied once; complementary regions add to one.
fn band_area(inv:&[f64;6],x:f64,y:f64,lo:f64,hi:f64)->f32{
 let offset=inv[0]*x+inv[2]*y+inv[4];
 let mut polygon=vec![[0.,0.],[1.,0.],[1.,1.],[0.,1.]];
 for (edge,sign) in [(lo,1.),(hi,-1.)]{
  let side=|p:[f64;2]|sign*(inv[0]*p[0]+inv[2]*p[1]+offset-edge);
  let mut clipped=Vec::with_capacity(6);
  for i in 0..polygon.len(){let a=polygon[i];let b=polygon[(i+1)%polygon.len()];let da=side(a);let db=side(b);if da>=0.{clipped.push(a);}if (da>=0.)!=(db>=0.){let t=da/(da-db);clipped.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
  polygon=clipped;if polygon.is_empty(){return 0.;}
 }
 let area=(0..polygon.len()).map(|i|{let a=polygon[i];let b=polygon[(i+1)%polygon.len()];a[0]*b[1]-a[1]*b[0]}).sum::<f64>().abs()/2.;
 area.clamp(0.,1.) as f32
}
pub fn merge(engine:&mut Headless,p:&Value)->Result<Value,String>{
 if p.get("reference").is_some(){return join_fills(engine,p);}
 let raw=p["matrix"].as_array().filter(|a|a.len()==6).ok_or("Supply the divided glyph frame.")?;
 let m:Result<Vec<_>,_>=raw.iter().map(|v|v.as_f64().filter(|v|v.is_finite()&&v.abs()<=1e6).ok_or("Keep the divided glyph frame finite and bounded.")).collect();
 let frame=Affine{m:m?.try_into().map_err(|_|"Supply six glyph frame coordinates.")?};let inverse=frame.inverse().ok_or("Keep the divided glyph frame invertible.")?;
 let parts=p["parts"].as_array().filter(|a|!a.is_empty()&&a.len()<=64).ok_or("Supply one to sixty-four divided glyph paint regions.")?;
 let doc=&engine.session.active().ok_or("Open the native design before dividing glyph paints.")?.doc;
 let area=u64::from(doc.size.width)*u64::from(doc.size.height);
 if doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||doc.size.width>4096||doc.size.height>4096||area>16_000_000||area*parts.len() as u64>64_000_000{return Err("Keep divided glyph painting within the native float RGB pixel and work budgets.".into());}
 let mut regions=Vec::new();let mut ids=std::collections::BTreeSet::new();
 for part in parts{
  let id=LayerId(part["layer"].as_u64().ok_or("Supply each divided glyph paint layer.")?);
  if !ids.insert(id)||!doc.layers.iter().any(|l|l.id==id){return Err("Use distinct owned root layers for divided glyph paints.".into());}
  let band=part["band"].as_array().filter(|a|a.len()==2).ok_or("Supply both caret boundaries.")?;
  let a=band[0].as_f64().filter(|n|n.is_finite()&&n.abs()<=1e9).ok_or("Keep caret boundaries finite and bounded.")?;let b=band[1].as_f64().filter(|n|n.is_finite()&&n.abs()<=1e9).ok_or("Keep caret boundaries finite and bounded.")?;
  if a>=b{return Err("Order each caret paint interval from left to right.".into());}regions.push((id,a,b));
 }
 let mut intervals:Vec<_>=regions.iter().map(|&(_,a,b)|(a,b)).collect();intervals.sort_by(|a,b|a.0.total_cmp(&b.0));if intervals.windows(2).any(|w|w[0].1>w[1].0+1e-6){return Err("Keep divided glyph paint intervals disjoint.".into());}
 let mut acc=vec![0f32;area as usize*4];
 for (id,a,b) in &regions{
  let mut isolated=(**doc).clone();let mut layer=doc.layer(*id).unwrap().clone();layer.opacity=1.;layer.blend=BlendMode::Normal;layer.visible=true;isolated.layers=vec![layer];let rendered=photocraft_compose::render(&isolated,doc.bounds());
  for (i,(pixel,out)) in rendered.px.iter().zip(acc.chunks_exact_mut(4)).enumerate(){if pixel[3]<=0.{continue;}let coverage=band_area(&inverse.m,(i%doc.size.width as usize) as f64,(i/doc.size.width as usize) as f64,*a,*b);let alpha=pixel[3]*coverage;for c in 0..3{out[c]+=pixel[c]*alpha;}out[3]+=alpha;}
 }
 for out in acc.chunks_exact_mut(4){let alpha=out[3];if alpha>0.{for c in &mut out[..3]{*c/=alpha;}}out[3]=alpha.clamp(0.,1.);}
 let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(doc.bounds(),&acc);surface.prune();
 let layer=engine.session.edit("Compose divided glyph paints",move|doc,_|{doc.layers.retain(|l|!ids.contains(&l.id));let layer=Layer::new("Divided glyph paint",LayerContent::Raster(surface));let id=layer.id;doc.layers.push(layer);Ok(id.0)}).map_err(|e|e.to_string())?;
 Ok(json!({"layer":layer}))
}
// Normalize paint contributions against the shared original line coverage. Independent
// source-over would apply translucent paint twice where joined glyph outlines overlap.
fn normalize_fill(mut pixel:[f32;4],coverage:f32,reference:f32)->[f32;4]{
 let alpha=pixel[3];if alpha<=0.||coverage<=0.{return [0.;4];}
 for c in &mut pixel[..3]{*c/=alpha;}pixel[3]=(alpha/coverage*reference).clamp(0.,1.);pixel
}
fn join_fills(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let reference=LayerId(p["reference"].as_u64().ok_or("Supply original shaped-line coverage.")?);
 let parts=p["parts"].as_array().filter(|a|!a.is_empty()&&a.len()<=1000).ok_or("Supply bounded native fill contributions.")?;
 let doc=&engine.session.active().ok_or("Open the native design before joining fill contributions.")?.doc;
 let area=u64::from(doc.size.width)*u64::from(doc.size.height);
 if doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||doc.size.width>4096||doc.size.height>4096||area>16_000_000||area*parts.len() as u64>64_000_000{return Err("Keep shared glyph fills within the native float RGB pixel and work budgets.".into());}
 let mut ids=std::collections::BTreeSet::from([reference]);let mut layers=Vec::new();
 for part in parts{let paint=LayerId(part["layer"].as_u64().ok_or("Supply a painted glyph contribution.")?);let coverage=LayerId(part["coverage"].as_u64().ok_or("Supply its original coverage.")?);if !ids.insert(paint)||!ids.insert(coverage){return Err("Keep shared glyph paint and coverage layers distinct.".into());}layers.push((paint,coverage));}
 if ids.iter().any(|id|!doc.layers.iter().any(|l|l.id==*id)){return Err("Retain every owned root glyph contribution before joining paints.".into());}
 let render=|id:LayerId|{let mut isolated=(**doc).clone();let mut layer=doc.layer(id).unwrap().clone();layer.opacity=1.;layer.blend=BlendMode::Normal;layer.visible=true;isolated.layers=vec![layer];photocraft_compose::render(&isolated,doc.bounds())};
 let mut acc=vec![[0f32;4];area as usize];let mut coverage=vec![0f32;area as usize];
 for (paint,mask) in layers{let color=render(paint);let mask=render(mask);for (((out,total),pixel),mask) in acc.iter_mut().zip(&mut coverage).zip(color.px.iter()).zip(mask.px.iter()){*total+=mask[3];for c in 0..3{out[c]+=pixel[c]*pixel[3];}out[3]+=pixel[3];}}
 let reference=render(reference);let mut data=Vec::with_capacity(area as usize*4);for ((pixel,coverage),reference) in acc.into_iter().zip(coverage).zip(reference.px.iter()){data.extend_from_slice(&normalize_fill(pixel,coverage,reference[3]));}
 let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(doc.bounds(),&data);surface.prune();
 let layer=engine.session.edit("Join original shaped-line fill coverage",move|doc,_|{doc.layers.retain(|l|!ids.contains(&l.id));let layer=Layer::new("Shared shaped-line fill",LayerContent::Raster(surface));let id=layer.id;doc.layers.push(layer);Ok(id.0)}).map_err(|e|e.to_string())?;
 Ok(json!({"layer":layer}))
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn joined_translucent_fills_preserve_original_union_alpha(){
  let actual=normalize_fill([0.42,0.48,0.,0.9],1.5,0.9);assert!((actual[3]-0.54).abs()<1e-6);assert!((actual[0]-0.42/0.9).abs()<1e-6);assert_eq!(normalize_fill([0.;4],1.,1.),[0.;4]);assert_eq!(normalize_fill([1.;4],0.,1.),[0.;4]);
 }
 #[test]fn caret_regions_have_fractional_area_and_complementary_alpha(){
  let identity=[1.,0.,0.,1.,0.,0.];
  assert_eq!(band_area(&identity,0.,0.,-1e9,0.25),0.25);assert_eq!(band_area(&identity,0.,0.,0.25,1e9),0.75);
  let diagonal=[1.,0.,1.,1.,0.,0.];assert!((band_area(&diagonal,0.,0.,-1e9,1.)-0.5).abs()<1e-6);
  for inv in [identity,diagonal,[1.2,0.,-0.7,1.,-0.33,0.]]{for x in -2..3{for y in -2..3{let a=band_area(&inv,x as f64,y as f64,-1e9,0.37);let b=band_area(&inv,x as f64,y as f64,0.37,1e9);assert!((a+b-1.).abs()<1e-6);}}}
 }
}
