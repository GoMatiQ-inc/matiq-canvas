use photocraft_automation::Headless;
use photocraft_color::{BlendMode,ColorMode,SampleType};
use photocraft_doc::{Layer,LayerContent,LayerId,PixelFormat};
use photocraft_geom::Affine;
use photocraft_raster::Surface;
use serde_json::{Value,json};

// Exact unit-pixel area between two parallel caret boundaries. The original glyph's
// outer antialias coverage is applied once; complementary regions add to one.
fn band_area(inv:&[f64;6],x:f64,y:f64,lo:f64,hi:f64)->f32{
 let offset=inv[0]*x+inv[2]*y+inv[4];let min=offset+inv[0].min(0.)+inv[2].min(0.);let max=offset+inv[0].max(0.)+inv[2].max(0.);
 if max<=lo||min>=hi{return 0.;}if min>=lo&&max<=hi{return 1.;}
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
 if p.get("reference").is_some()||p["stroke"]==true{return join_paints(engine,p);}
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
type CaretRegion=(Affine,f64,f64);
fn caret_region(part:&Value)->Result<Option<CaretRegion>,String>{
 let Some(band)=part.get("band")else{return Ok(None)};
 let band=band.as_array().filter(|a|a.len()==2).ok_or("Supply two caret boundaries.")?;
 let a=band[0].as_f64().filter(|n|n.is_finite()&&n.abs()<=1e9).ok_or("Keep caret boundaries finite and bounded.")?;let b=band[1].as_f64().filter(|n|n.is_finite()&&n.abs()<=1e9).ok_or("Keep caret boundaries finite and bounded.")?;
 if a>=b{return Err("Order each caret interval from left to right.".into());}
 let raw=part["matrix"].as_array().filter(|m|m.len()==6).ok_or("Supply the original glyph frame.")?;let m:Result<Vec<_>,_>=raw.iter().map(|v|v.as_f64().filter(|v|v.is_finite()&&v.abs()<=1e6).ok_or("Keep the glyph frame finite and bounded.")).collect();
 let frame=Affine{m:m?.try_into().map_err(|_|"Supply six glyph frame coordinates.")?};Ok(Some((frame.inverse().ok_or("Keep the glyph frame invertible.")?,a,b)))
}
pub(crate) fn clip_polygon(mut polygon:Vec<(f64,f64)>,region:&CaretRegion)->Vec<(f64,f64)>{
 let (inv,lo,hi)=region;
 for (edge,sign) in [(*lo,1.),(*hi,-1.)]{
  let side=|p:(f64,f64)|sign*(inv.m[0]*p.0+inv.m[2]*p.1+inv.m[4]-edge);let mut clipped=Vec::new();
  for i in 0..polygon.len(){let a=polygon[i];let b=polygon[(i+1)%polygon.len()];let da=side(a);let db=side(b);if da>=0.{clipped.push(a);}
   if (da>=0.)!=(db>=0.){let t=da/(da-db);clipped.push((a.0+(b.0-a.0)*t,a.1+(b.1-a.1)*t));}
  }
  polygon=clipped;if polygon.is_empty(){break;}
 }
 polygon
}
fn stroke_path(doc:&photocraft_doc::Document,layers:&[(LayerId,LayerId,Option<CaretRegion>)])->Result<photocraft_doc::Path,String>{
 use photocraft_doc::{Path,PathOp,vector::{Knot,Subpath}};
 let mut path=Path::new(Vec::new());let mut points=0;let mut processed=0;
 for (_,mask,region) in layers{
  let LayerContent::Shape(shape)=&doc.layer(*mask).ok_or("Retain each original stroke shape.")?.content else{return Err("Keep stroke coverage as expanded vector geometry before painting.".into());};
  photocraft_vector::flatten::validate_shape(&shape.path,None).map_err(str::to_string)?;let mut first=true;
  for line in photocraft_vector::flatten_path(&shape.path,photocraft_vector::DEFAULT_TOLERANCE){
   processed+=line.pts.len();if processed>200_000{return Err("Keep shared stroke processing within 200000 outline points.".into());}
   let polygon=match region{Some(region)=>clip_polygon(line.pts,region),None=>line.pts};if polygon.len()<3{continue;}
   points+=polygon.len();if points>200_000{return Err("Keep shared stroke coverage within 200000 outline points.".into());}
   path.subpaths.push(Subpath{closed:true,knots:polygon.into_iter().map(|(x,y)|Knot::corner(x,y)).collect(),op:if first{PathOp::Combine}else{PathOp::Join}});first=false;
  }
 }
 Ok(path)
}
fn stroke_reference(doc:&photocraft_doc::Document,layers:&[(LayerId,LayerId,Option<CaretRegion>)])->Result<Vec<f32>,String>{
 Ok(photocraft_vector::path_coverage(&stroke_path(doc,layers)?,doc.bounds()))
}
// Resolve overlapping stroke polygons before vector export; the native rasterizer
// already unions them, while SVG viewers can leak coverage at their internal edges.
fn stroke_union(path:&photocraft_doc::Path)->Result<Vec<String>,String>{
 use linesweeper::topology::{BinaryWindingNumber,OneOfTwo,Topology};
 if path.subpaths.iter().map(|s|s.knots.len()).sum::<usize>()>20000{return Err("Keep exported stroke unions within 20000 input knots; split the text or choose PNG.".into());}
 photocraft_vector::flatten::validate_shape(path,None).map_err(str::to_string)?;
 let lines=photocraft_vector::flatten_path(path,photocraft_vector::DEFAULT_TOLERANCE);
 let components=path.components();
 let points=lines.iter().map(|line|line.pts.len()).sum::<usize>();
 if points>20000||components.len()>64{return Err("Keep exported stroke unions within 20000 points and 64 components; split the text or choose PNG.".into());}
 let mut union=kurbo::BezPath::new();
 for component in &components{
  let mut next=kurbo::BezPath::new();
  for line in lines.get(component.clone()).ok_or("Restore complete stroke component geometry.")?{
   if let Some(&(x,y))=line.pts.first(){next.move_to((x,y));for &(x,y) in &line.pts[1..]{next.line_to((x,y));}next.close_path();}
  }
  let top=Topology::<BinaryWindingNumber>::from_paths_with_automatic_limits(
   [(&union,OneOfTwo::A),(&next,OneOfTwo::B)],2_000_000/components.len().max(1) as u64,200_000
  ).map_err(|e|format!("Simplify overlapping stroke contours or choose PNG; bounded vector union failed: {e:?}."))?;
  let contours=top.try_contours(|w|w.shape_a!=0||w.shape_b!=0).map_err(|e|format!("Restore consistent stroke winding before vector export: {e:?}."))?;
  union=kurbo::BezPath::new();for contour in contours.contours(){union.extend(contour.path.iter());}
  if union.elements().len()>20000{return Err("Keep resolved stroke contours within 20000 commands; split the text or choose PNG.".into());}
 }
 let mut out=Vec::new();let mut d=String::new();
 for el in union.iter(){match el{
  kurbo::PathEl::MoveTo(p)=>{if !d.is_empty(){out.push(std::mem::take(&mut d));}d.push_str(&format!("M{} {} ",p.x,p.y));},
  kurbo::PathEl::LineTo(p)=>d.push_str(&format!("L{} {} ",p.x,p.y)),
  kurbo::PathEl::ClosePath=>d.push_str("Z "),
  _=>return Err("Keep expanded stroke union geometry polygonal before vector export.".into())
 }}
 if !d.is_empty(){out.push(d);}Ok(out)
}
/// Read the same frame-clipped stroke contours as native shared-paint coverage.
pub fn stroke_contours(engine:&Headless,p:&Value)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the native design before reading stroke contours.")?.doc;
 let layer=LayerId(p["layer"].as_u64().ok_or("Choose the owned expanded stroke layer.")?);
 let LayerContent::Shape(shape)=&doc.layer(layer).ok_or("Restore the owned expanded stroke layer.")?.content else{return Err("Choose an expanded stroke shape before reading its contours.".into());};
 if shape.stroke.is_some()||shape.path.inverted||shape.path.fill_rule!=photocraft_doc::FillRule::NonZero||shape.path.subpaths.iter().any(|s|!s.closed||!matches!(s.op,photocraft_doc::PathOp::Combine|photocraft_doc::PathOp::Join)){return Err("Keep expanded stroke contours closed, nonzero and unstyled before reading their caret cuts.".into());}
 let region=caret_region(p)?;let clipped=region.is_some();
 let path=match region{Some(region)=>stroke_path(doc,&[(layer,layer,Some(region))])?,None=>shape.path.clone()};
 let paths=stroke_union(&path)?;
 Ok(json!({"path":crate::saved_paths::encoded(&path),"strokeClipContours":clipped,"strokeUnionContours":true,"unionPaths":paths}))
}
fn join_paints(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let stroke=p["stroke"]==true;let reference=if stroke{None}else{Some(LayerId(p["reference"].as_u64().ok_or("Supply original shaped-line coverage.")?))};
 let parts=p["parts"].as_array().filter(|a|!a.is_empty()&&a.len()<=1000).ok_or("Supply bounded native paint contributions.")?;
 let doc=&engine.session.active().ok_or("Open the native design before joining paints.")?.doc;
 let area=u64::from(doc.size.width)*u64::from(doc.size.height);
 if doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||doc.size.width>4096||doc.size.height>4096||area>16_000_000||area*parts.len() as u64>64_000_000{return Err("Keep shared glyph paints within the native float RGB pixel and work budgets.".into());}
 let mut ids=std::collections::BTreeSet::new();if let Some(reference)=reference{ids.insert(reference);}let mut layers=Vec::new();
 for part in parts{let paint=LayerId(part["layer"].as_u64().ok_or("Supply a painted glyph contribution.")?);let coverage=LayerId(part["coverage"].as_u64().ok_or("Supply its original coverage.")?);if !ids.insert(paint)||!ids.insert(coverage){return Err("Keep shared glyph paint and coverage layers distinct.".into());}let region=caret_region(part)?;if !stroke&&region.is_some(){return Err("Use original line coverage for fill contributions.".into());}layers.push((paint,coverage,region));}
 if ids.iter().any(|id|!doc.layers.iter().any(|l|l.id==*id)){return Err("Retain every owned root glyph contribution before joining paints.".into());}
 let render=|id:LayerId|{let mut isolated=(**doc).clone();let mut layer=doc.layer(id).unwrap().clone();layer.opacity=1.;layer.blend=BlendMode::Normal;layer.visible=true;isolated.layers=vec![layer];photocraft_compose::render(&isolated,doc.bounds())};
 let reference=if let Some(reference)=reference{render(reference).px.iter().map(|p|p[3]).collect()}else{stroke_reference(doc,&layers)?};
 let mut acc=vec![[0f32;4];area as usize];let mut coverage=vec![0f32;area as usize];
 for (paint,mask,region) in layers{let color=render(paint);let mask=render(mask);for (i,(((out,total),pixel),mask)) in acc.iter_mut().zip(&mut coverage).zip(color.px.iter()).zip(mask.px.iter()).enumerate(){if mask[3]<=0.&&pixel[3]<=0.{continue;}let weight=region.as_ref().map_or(1.,|(inv,a,b)|band_area(&inv.m,(i%doc.size.width as usize) as f64,(i/doc.size.width as usize) as f64,*a,*b));*total+=mask[3]*weight;for c in 0..3{out[c]+=pixel[c]*pixel[3]*weight;}out[3]+=pixel[3]*weight;}}
 let mut data=Vec::with_capacity(area as usize*4);for ((pixel,coverage),reference) in acc.into_iter().zip(coverage).zip(reference){data.extend_from_slice(&normalize_fill(pixel,coverage,reference));}
 let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(doc.bounds(),&data);surface.prune();
 let layer=engine.session.edit("Join original shaped-line paint coverage",move|doc,_|{doc.layers.retain(|l|!ids.contains(&l.id));let layer=Layer::new("Shared shaped-line paint",LayerContent::Raster(surface));let id=layer.id;doc.layers.push(layer);Ok(id.0)}).map_err(|e|e.to_string())?;
 Ok(json!({"layer":layer}))
}

#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn clipped_stroke_geometry_keeps_original_edges(){
  let region=(Affine::IDENTITY,1.,3.);let rectangle=vec![(0.,0.),(4.,0.),(4.,2.),(0.,2.)];
  let area=|p:&[(f64,f64)]|(0..p.len()).map(|i|{let a=p[i];let b=p[(i+1)%p.len()];a.0*b.1-a.1*b.0}).sum::<f64>().abs()/2.;
  let clipped=clip_polygon(rectangle.clone(),&region);assert!((area(&clipped)-4.).abs()<1e-9);assert!(clipped.iter().all(|p|p.0>=1.&&p.0<=3.));
  let triangle=clip_polygon(rectangle,&(Affine{m:[1.,0.,1.,1.,0.,0.]},-1e9,1.));assert!((area(&triangle)-0.5).abs()<1e-9);
 }

 #[test]fn joined_translucent_fills_preserve_original_union_alpha(){
  let actual=normalize_fill([0.42,0.48,0.,0.9],1.5,0.9);assert!((actual[3]-0.54).abs()<1e-6);assert!((actual[0]-0.42/0.9).abs()<1e-6);assert_eq!(normalize_fill([0.;4],1.,1.),[0.;4]);assert_eq!(normalize_fill([1.;4],0.,1.),[0.;4]);
 }
 fn rect(x:f64,y:f64,w:f64,h:f64,op:photocraft_doc::PathOp,reverse:bool)->photocraft_doc::vector::Subpath{
  let mut p=vec![(x,y),(x+w,y),(x+w,y+h),(x,y+h)];if reverse{p.reverse();}
  photocraft_doc::vector::Subpath{closed:true,knots:p.into_iter().map(|(x,y)|photocraft_doc::vector::Knot::corner(x,y)).collect(),op}
 }
 #[test]fn stroke_union_preserves_holes_and_opposing_component_winding(){
  use photocraft_doc::{Path,PathOp};use kurbo::Shape;
  let path=Path::new(vec![rect(0.,0.,8.,8.,PathOp::Combine,false),rect(2.,2.,4.,4.,PathOp::Join,true),rect(5.,3.,5.,2.,PathOp::Combine,true)]);
  let before=crate::saved_paths::encoded(&path);
  let resolved=kurbo::BezPath::from_svg(&stroke_union(&path).unwrap().join(" ")).unwrap();
  for y in 0..9{for x in 0..11{let (px,py)=(x as f64+0.3,y as f64+0.3);let outer=px<8.&&py<8.;let hole=px>2.&&px<6.&&py>2.&&py<6.;let extra=px>5.&&px<10.&&py>3.&&py<5.;assert_eq!(resolved.winding(kurbo::Point::new(px,py))!=0,(outer&&!hole)||extra,"Keep union and counters at {px},{py}.");}}
  assert_eq!(crate::saved_paths::encoded(&path),before,"Contour reads must retain the editable path.");
 }
 #[test]fn stroke_union_rejects_excessive_input_and_allows_valid_retry(){
  use photocraft_doc::{Path,PathOp};
  let empty=Path::new(Vec::new());assert!(stroke_union(&empty).unwrap().is_empty());
  let mut large=rect(0.,0.,2.,2.,PathOp::Combine,false);large.knots.resize(20001,large.knots[0].clone());
  assert!(stroke_union(&Path::new(vec![large])).unwrap_err().contains("20000 input knots"));
  let many=Path::new((0..65).map(|i|rect(i as f64*3.,0.,2.,2.,PathOp::Combine,false)).collect());
  assert!(stroke_union(&many).unwrap_err().contains("64 components"));
  assert!(!stroke_union(&Path::new(vec![rect(0.,0.,2.,2.,PathOp::Combine,false)])).unwrap().is_empty());
 }
 #[test]fn caret_regions_have_fractional_area_and_complementary_alpha(){
  let identity=[1.,0.,0.,1.,0.,0.];
  assert_eq!(band_area(&identity,0.,0.,-1e9,0.25),0.25);assert_eq!(band_area(&identity,0.,0.,0.25,1e9),0.75);
  let diagonal=[1.,0.,1.,1.,0.,0.];assert!((band_area(&diagonal,0.,0.,-1e9,1.)-0.5).abs()<1e-6);
  for inv in [identity,diagonal,[1.2,0.,-0.7,1.,-0.33,0.]]{for x in -2..3{for y in -2..3{let a=band_area(&inv,x as f64,y as f64,-1e9,0.37);let b=band_area(&inv,x as f64,y as f64,0.37,1e9);assert!((a+b-1.).abs()<1e-6);}}}
 }
}
