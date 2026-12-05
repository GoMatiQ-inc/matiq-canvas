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

fn clip_values(value:&Value,doc:&photocraft_doc::Document,target:LayerId,rect:photocraft_geom::Rect,depth:usize,budget:&mut usize)->Result<Vec<f32>,String>{
 if depth>16||*budget==0{return Err("Keep clip trees within sixteen levels and one thousand nodes.".into());}*budget-=1;
 let mut coverage=if let Some(source)=value.get("layer"){
  let id=LayerId(source.as_u64().ok_or("Choose an owned text-mask layer.")?);if id==target{return Err("Keep the clipped layer separate from its mask source.".into());}
  let mut layer=doc.layers.iter().find(|layer|layer.id==id).ok_or("Retain the owned root text-mask source.")?.clone();layer.visible=true;layer.opacity=1.;layer.blend=BlendMode::Normal;
  let mut isolated=doc.clone();isolated.layers=vec![layer];let rendered=photocraft_compose::render(&isolated,rect);
  let mut values=Vec::with_capacity(rendered.px.len());for pixel in &rendered.px{if !pixel[3].is_finite(){return Err("Restore finite text-mask coverage before clipping.".into());}values.push(pixel[3].clamp(0.,1.));}values
 }else if let Some(children)=value.get("children"){
  let children=children.as_array().ok_or("Supply a native clip child list.")?;let mut union=vec![0.;rect.width() as usize*rect.height() as usize];
  for child in children{let values=clip_values(child,doc,target,rect,depth+1,budget)?;for (a,b) in union.iter_mut().zip(values){*a=1.-(1.-*a)*(1.-b);}}union
 }else{
  let mut path=photocraft_engine::vector_cmds::parse_path(value)?;
  if path.subpaths.len()>1000||path.subpaths.iter().map(|s|s.knots.len()).sum::<usize>()>10000||path.subpaths.iter().flat_map(|s|&s.knots).any(|k|[k.anchor,k.in_ctrl,k.out_ctrl].iter().any(|p|!p.x.is_finite()||!p.y.is_finite()||p.x.abs()>100000.||p.y.abs()>100000.)){return Err("Keep clip paths finite and bounded.".into());}
  path.inverted=false;photocraft_vector::path_coverage(&path,rect)
 };
 if let Some(nested)=value.get("clip"){for(a,b)in coverage.iter_mut().zip(clip_values(nested,doc,target,rect,depth+1,budget)?){*a*=b;}}
 if value.get("inverted").and_then(Value::as_bool).unwrap_or(false){for a in &mut coverage{*a=1.-*a;}}
 Ok(coverage)
}
/// Read the same clip coverage used by design composition without changing layers or history.
pub fn clip_mask(engine:&Headless,p:&Value)->Result<Value,String>{
 use base64::Engine as _;
 use photocraft_codecs::{ChannelLayout,Format,Image};
 let doc=&engine.session.active().ok_or("Open the design before reading editing clips.")?.doc;
 if doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_000_000{return Err("Keep editing clips inside the current design pixel budget.".into());}
 let rect=if let Some(frame)=p.get("bounds"){
  let coord=|key:&str|frame[key].as_i64().filter(|v|(-1_000_000..=1_000_000).contains(v)).ok_or("Keep mask frame origins integral and within one million pixels.");
  let extent=|key:&str|frame[key].as_u64().filter(|v|*v>0&&*v<=4096).ok_or("Keep mask frame dimensions between one and 4096 pixels.");
  let (x,y,w,h)=(coord("x")?,coord("y")?,extent("width")?,extent("height")?);
  if w*h>16_000_000||(x+w as i64).abs()>1_000_000||(y+h as i64).abs()>1_000_000{return Err("Reduce the mask frame or print bleed to fit the supported pixel budget.".into());}
  photocraft_geom::Rect::from_xywh(x as i32,y as i32,w as u32,h as u32)
 }else{doc.bounds()};
 let target=LayerId(p["layer"].as_u64().ok_or("Choose the owned text layer before reading its clips.")?);
 if doc.layer(target).is_none(){return Err("Restore the owned text layer before reading editing clips.".into());}
 let clips=p["clips"].as_array().filter(|a|!a.is_empty()&&a.len()<=1000).ok_or("Supply one to one thousand editing clip trees.")?;
 let mut coverage=vec![1f32;rect.width() as usize*rect.height() as usize];let mut budget=1000;
 for clip in clips{for(a,b)in coverage.iter_mut().zip(clip_values(clip,doc,target,rect,0,&mut budget)?){*a*=b;}}
 let binary=coverage.iter().all(|a|*a==0.||*a==1.);
 let pixels=coverage.into_iter().flat_map(|alpha|[255,255,255,(alpha.clamp(0.,1.)*255.).round() as u8]).collect();
 let image=Image::from_u8(rect.width(),rect.height(),ChannelLayout::Rgba,pixels).map_err(|e|e.to_string())?;
 let png=photocraft_codecs::encode(&image,Format::Png,&Default::default()).map_err(|e|e.to_string())?;
 Ok(json!({"mime":"image/png","x":rect.x0,"y":rect.y0,"width":rect.width(),"height":rect.height(),"binary":binary,"base64":base64::engine::general_purpose::STANDARD.encode(png)}))
}

pub fn clip(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let id=LayerId(p["layer"].as_u64().ok_or("Choose the native clipped layer.")?);let doc=&engine.session.active().ok_or("Open the design before clipping.")?.doc;
 if doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_000_000{return Err("Keep native clips inside the current design pixel budget.".into());}
 if doc.layer(id).is_none(){return Err("Restore the clipped native layer.".into());}
 let coverage=clip_values(&p["clip"],doc,id,doc.bounds(),0,&mut 1000)?;
 let mut mask=photocraft_doc::LayerMask::hide_all();mask.surface=Surface::with_default(PixelFormat::new(ColorMode::Grayscale,SampleType::F32,false),&[0.]);mask.surface.write_region(doc.bounds(),&coverage);mask.surface.prune();
 engine.session.edit("Compose nested design clip",move|doc,_|{doc.layer_mut(id).unwrap().mask=Some(mask);Ok(())}).map_err(|e|e.to_string())?;Ok(json!({"layer":id.0}))
}

pub fn pattern(engine:&mut Headless,root:&std::path::Path,p:&Value)->Result<Value,String>{
 let id=LayerId(p["layer"].as_u64().ok_or("Choose a native pattern target.")?);let fill=&p["pattern"];let m=numbers(&fill["matrix"],6)?;let det=m[0]*m[3]-m[1]*m[2];if det.abs()<1e-12{return Err("Keep an invertible pattern transform.".into());}
 let repeat=fill["repeat"].as_str().filter(|r|matches!(*r,"repeat"|"repeat-x"|"repeat-y"|"no-repeat")).ok_or("Choose a native pattern repeat mode.")?;
 let workspace=photocraft_automation::AuthorizedWorkspace::new(Some(root),None).map_err(|e|e.to_string())?;let bytes=workspace.read(p["path"].as_str().ok_or("Restore the owned native pattern checkpoint.")?).map_err(|e|e.to_string())?;
 if bytes.len()>128*1024*1024{return Err("Keep the native pattern checkpoint below 128 MiB.".into());}let source=photocraft_format::load_from_bytes(&bytes).map_err(|e|e.to_string())?;
 let doc=&engine.session.active().ok_or("Open the design before pattern painting.")?.doc;
 let srgb=photocraft_cms::Builtin::Srgb.profile().to_bytes();
 if source.mode!=ColorMode::Rgb||source.depth!=SampleType::F32||doc.mode!=ColorMode::Rgb||doc.depth!=SampleType::F32||[&source,&**doc].iter().any(|d|d.icc_profile.as_ref().is_some_and(|p|p.as_slice()!=srgb.as_slice()))||[&source,&**doc].iter().any(|d|d.size.width>4096||d.size.height>4096||u64::from(d.size.width)*u64::from(d.size.height)>16_000_000){return Err("Use bounded matching float RGB pattern and design sources.".into());}
 let tile=photocraft_compose::render(&source,source.bounds());let mut isolated=(**doc).clone();let mut layer=doc.layer(id).ok_or("Restore the native pattern target.")?.clone();layer.opacity=1.;layer.blend=BlendMode::Normal;isolated.layers=vec![layer];let coverage=photocraft_compose::render(&isolated,doc.bounds());
 let at=|x:i64,y:i64|{let w=i64::from(tile.rect.width());let h=i64::from(tile.rect.height());if (!matches!(repeat,"repeat"|"repeat-x")&&(x<0||x>=w))||(!matches!(repeat,"repeat"|"repeat-y")&&(y<0||y>=h)){return [0.;4];}tile.px[y.rem_euclid(h) as usize*tile.rect.width() as usize+x.rem_euclid(w) as usize]};
 let mut data=Vec::with_capacity(coverage.px.len()*4);
 for(i,pixel)in coverage.px.iter().enumerate(){let mut rgba=[0.;4];if pixel[3]>0.{let (x,y)=((i%doc.size.width as usize) as f64+0.5-m[4],(i/doc.size.width as usize) as f64+0.5-m[5]);let (u,v)=((m[3]*x-m[2]*y)/det-0.5,(-m[1]*x+m[0]*y)/det-0.5);if !u.is_finite()||!v.is_finite()||u.abs()>1e15||v.abs()>1e15{return Err("Keep pattern sampling coordinates within the supported numeric range.".into());}let (x0,y0)=(u.floor() as i64,v.floor() as i64);let (fx,fy)=((u-u.floor()) as f32,(v-v.floor()) as f32);for(dx,dy,weight)in [(0,0,(1.-fx)*(1.-fy)),(1,0,fx*(1.-fy)),(0,1,(1.-fx)*fy),(1,1,fx*fy)]{let sample=at(x0+dx,y0+dy);rgba[3]+=sample[3]*weight;for c in 0..3{rgba[c]+=sample[c]*sample[3]*weight;}}if rgba[3]>0.{let alpha=rgba[3];for c in &mut rgba[..3]{*c/=alpha;}}rgba[3]*=pixel[3];}data.extend_from_slice(&rgba);}
 let mut surface=Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));surface.write_region(doc.bounds(),&data);surface.prune();engine.session.edit("Compose native design pattern",move|doc,_|{doc.layer_mut(id).unwrap().content=LayerContent::Raster(surface);Ok(())}).map_err(|e|e.to_string())?;Ok(json!({"layer":id.0}))
}


pub fn stroke_outline(engine:&mut Headless,p:&Value)->Result<Value,String>{
 let id=LayerId(p["layer"].as_u64().ok_or("Choose the native glyph outline layer.")?);let values=numbers(&p["matrix"],6)?;let transform=photocraft_geom::Affine{m:values.try_into().map_err(|_|"Supply a finite text stroke transform.")?};let uniform=p["uniform"].as_bool().ok_or("Choose an explicit text stroke scaling mode.")?;
 let deform=if let Some(value)=p.get("deform").filter(|v|!v.is_null()){
  let warp:photocraft_doc::text::TextWarp=serde_json::from_value(value["warp"].clone()).map_err(|_|"Restore the native text deformation settings.")?;
  let bounds=numbers(&value["bounds"],4)?;let bounds:[f32;4]=bounds.into_iter().map(|v|v as f32).collect::<Vec<_>>().try_into().map_err(|_|"Supply the original text deformation bounds.")?;
  Some(photocraft_text::warp::Warp::new(&warp,bounds).ok_or("Choose an active bounded preset before deforming glyph strokes.")?)
 }else{None};
 let band=if let Some(value)=p.get("band").filter(|v|!v.is_null()){
  if deform.is_none(){return Err("Attach logical caret cuts to their text deformation.".into());}
  let raw=value.as_array().filter(|v|v.len()==2).ok_or("Supply two logical caret boundaries.")?;
  let lo=raw[0].as_f64().filter(|v|v.is_finite()&&v.abs()<=1e9).ok_or("Keep caret boundaries finite and bounded.")?;let hi=raw[1].as_f64().filter(|v|v.is_finite()&&v.abs()<=1e9).ok_or("Keep caret boundaries finite and bounded.")?;
  if lo>=hi{return Err("Order the logical caret boundaries from left to right.".into());}Some((photocraft_geom::Affine::IDENTITY,lo,hi))
 }else{None};
 let doc=&engine.session.active().ok_or("Open the design before stroking text.")?.doc;
 let LayerContent::Shape(original)=&doc.layer(id).ok_or("Restore the native glyph outline layer.")?.content else{return Err("Choose a native glyph outline shape.".into());};
 let mut shape=original.clone();let stroke=shape.stroke.as_ref().ok_or("Set a native glyph stroke before expanding its outline.")?;
 photocraft_vector::flatten::validate_shape(&shape.path,Some(stroke)).map_err(str::to_string)?;
 let source=if uniform{shape.path.transform(&transform)}else{shape.path.clone()};let style=photocraft_vector::stroke_style(stroke);
 let mut polygons=photocraft_vector::stroke_polygons(&photocraft_vector::flatten_path(&source,photocraft_vector::DEFAULT_TOLERANCE),&style,photocraft_vector::DEFAULT_TOLERANCE);
 if uniform&&deform.is_some(){
  let inverse=transform.inverse().ok_or("Keep warped text transforms invertible before preserving stroke width.")?;
  let m=inverse.m;for polygon in &mut polygons{for point in polygon{*point=(m[0]*point.0+m[2]*point.1+m[4],m[1]*point.0+m[3]*point.1+m[5]);}}
 }
 if let Some(region)=&band{polygons=polygons.into_iter().map(|p|crate::glyph_paints::clip_polygon(p,region)).collect();}
 if polygons.iter().map(Vec::len).sum::<usize>()>200_000{return Err("Reduce text stroke complexity below 200000 outline points.".into());}
 shape.path=photocraft_doc::Path::new(polygons.into_iter().filter(|p|p.len()>2).enumerate().map(|(i,points)|photocraft_doc::vector::Subpath{closed:true,op:if i==0{photocraft_doc::PathOp::Combine}else{photocraft_doc::PathOp::Join},knots:points.into_iter().map(|p|photocraft_doc::vector::Knot::corner(p.0,p.1)).collect()}).collect());
 if let Some(warp)=deform{
  shape.path=photocraft_vector::map::map_path(&shape.path,|p|{let (x,y)=warp.apply(p.x,p.y);let m=transform.m;photocraft_geom::Point::new(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5])},0.002);
 }else if !uniform{shape.path=shape.path.transform(&transform);}shape.fill=Some(stroke.paint.clone());shape.stroke=None;shape.live=None;
 photocraft_engine::vector_cmds::refresh_shape(doc,&mut shape);engine.session.edit("Compose native glyph stroke outline",move|doc,_|{doc.layer_mut(id).unwrap().content=LayerContent::Shape(shape);Ok(())}).map_err(|e|e.to_string())?;Ok(json!({"layer":id.0}))
}
