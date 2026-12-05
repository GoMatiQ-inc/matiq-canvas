use photocraft_automation::Headless;
use photocraft_doc::{Layer,LayerId};
use serde_json::{Value,json};
use std::collections::HashSet;

// Keep ancestor opacity and masks while removing unrelated artwork from this read-only copy.
fn selected(layers:&[Layer],ids:&HashSet<LayerId>)->Vec<Layer>{
 layers.iter().filter_map(|layer|{
  if ids.contains(&layer.id){return Some(layer.clone());}
  let mut copy=layer.clone();
  let children=copy.children_mut()?;
  *children=selected(children,ids);
  (!children.is_empty()).then_some(copy)
 }).collect()
}

pub fn regions(engine:&Headless,p:&Value)->Result<Value,String>{
 let doc=&engine.session.active().ok_or("Open the design before reading native hit coverage.")?.doc;
 if doc.size.width>4096||doc.size.height>4096||u64::from(doc.size.width)*u64::from(doc.size.height)>16_000_000{return Err("Keep native hit coverage within the design pixel budget.".into());}
 let targets=p["targets"].as_array().filter(|a|a.len()<=2000).ok_or("Supply at most two thousand native hit targets.")?;
 let mut result=Vec::new();let mut pixels=0u64;let mut spans=0usize;
 for target in targets{
  let ids=target["layers"].as_array().filter(|a|!a.is_empty()&&a.len()<=10000).ok_or("Supply the owned layers for native hit coverage.")?;
  let mut chosen=HashSet::new();let mut bounds=photocraft_geom::Rect::EMPTY;
  for value in ids{
   let id=LayerId(value.as_u64().ok_or("Choose integer native hit layer identities.")?);
   let layer=doc.layer(id).ok_or("Restore every owned native hit layer.")?;
   chosen.insert(id);bounds=bounds.union(&photocraft_engine::transform_cmds::transform_bounds(doc,layer));
  }
  let rect=bounds.intersect(&doc.bounds());pixels+=u64::from(rect.width())*u64::from(rect.height());
  if pixels>64_000_000{return Err("Keep total native hit sampling within sixty-four megapixels; split the page into smaller designs.".into());}
  let mut runs=Vec::<[i32;3]>::new();let mut visible=photocraft_geom::Rect::EMPTY;
  if !rect.is_empty(){
   let mut isolated=(**doc).clone();isolated.layers=selected(&doc.layers,&chosen);
   let rendered=photocraft_compose::render(&isolated,rect);let width=rect.width() as usize;
   for y in 0..rect.height() as usize{
    let mut x=0;while x<width{
     let alpha=rendered.px[y*width+x][3];if !alpha.is_finite(){return Err("Restore finite native hit coverage before selection.".into());}
     if alpha<=1./255.{x+=1;continue;}
     let start=x;x+=1;while x<width&&rendered.px[y*width+x][3]>1./255.{x+=1;}
     let (y,x0,x1)=(rect.y0+y as i32,rect.x0+start as i32,rect.x0+x as i32);
     runs.push([y,x0,x1]);visible=visible.union(&photocraft_geom::Rect::new(x0,y,x1,y+1));spans+=1;
     if spans>250_000{return Err("Keep native hit coverage within 250,000 row spans; split the page into smaller designs.".into());}
    }
   }
  }
  let bounds=if visible.is_empty(){Value::Null}else{json!([visible.x0,visible.y0,visible.x1,visible.y1])};
  result.push(json!({"bounds":bounds,"spans":runs}));
 }
 Ok(json!(result))
}
