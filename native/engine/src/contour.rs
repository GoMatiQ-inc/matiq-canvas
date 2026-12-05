use photocraft_doc::Contour;
use serde_json::{Value,json};

// Read-only samples from the same compositor LUT used for effect rendering.
pub fn sample(params:&Value)->Result<Value,String>{
 let value=&params["curve"];
 let points=value["points"].as_array().filter(|p|(2..=16).contains(&p.len())).ok_or("Keep two to sixteen contour points.")?;
 let mut previous=None;
 for point in points {
  let pair=point.as_array().filter(|p|p.len()==2).ok_or("Give each contour point an input and output.")?;
  let x=pair[0].as_f64().filter(|v|v.is_finite()&&(0.0..=1.0).contains(v)).ok_or("Set contour inputs between zero and one.")?;
  pair[1].as_f64().filter(|v|v.is_finite()&&(0.0..=1.0).contains(v)).ok_or("Set contour outputs between zero and one.")?;
  if previous.is_some_and(|p|x-p<0.00001){return Err("Keep contour inputs increasing and distinct.".into());}previous=Some(x);
 }
 if let Some(corners)=value.get("corners") {let flags=corners.as_array().filter(|f|f.len()==points.len()).ok_or("Choose a corner flag for every contour point.")?;if flags.iter().any(|v|!v.is_boolean()){return Err("Choose explicit contour corner flags.".into());}}
 if let Some(name)=value.get("name"){let name=name.as_str().filter(|n|!n.trim().is_empty()&&n.chars().count()<=80&&!n.chars().any(char::is_control)).ok_or("Use a visible contour name of at most eighty characters.")?;let _=name;}
 let contour=photocraft_engine::layer_style::contour_from_param(value).ok_or("Restore a valid custom contour.")?;
 let lut=match contour {Contour::Linear=>(0..256).map(|i|i as f32/255.0).collect(),Contour::Custom{points,corners,..}=>photocraft_compose::adjust::contour_curve_lut(&points,&corners)};
 let samples:Vec<_>=(0..256).map(|i|{let index=(i*(lut.len()-1)+127)/255;json!([index as f64/(lut.len()-1) as f64,lut[index]])}).collect();
 Ok(json!({"samples":samples}))
}


// Read-only samples from the RAW development interpolation, independent of effect contours.
pub fn raw_sample(params:&Value)->Result<Value,String>{
 let values=params["points"].as_array().filter(|p|p.len()<=16).ok_or("Use at most sixteen RAW curve points.")?;
 let points:Vec<[f32;2]>=serde_json::from_value(Value::Array(values.clone())).map_err(|_|"Give every RAW curve point a numeric input and output.".to_string())?;
 photocraft_algo::camera_raw::validate_curve(&points)?;
 Ok(json!({"samples":photocraft_algo::camera_raw::curve_lut(&points,256)}))
}
