// Regression reference captured from the existing compositor before preparing geometry.
#[cfg(test)]
mod tests{
 use photocraft_doc::GradientStyle;
 use photocraft_geom::Rect;
 use std::{hint::black_box,time::Instant};
 #[test]
 fn gradient_geometry_baseline_cost(){
  let bounds=Rect::new(-7,13,1193,813);let started=Instant::now();let mut sum=0f64;
  for style in [GradientStyle::Linear,GradientStyle::Radial,GradientStyle::Angle,GradientStyle::Reflected,GradientStyle::Diamond]{
   for i in 0..200_000{let x=black_box((i%1200)as f32+0.5);let y=black_box((i/1200)as f32+0.5);
    sum+=f64::from(photocraft_compose::effects::gradient_t(black_box(style),black_box(37.3),black_box(1.7),black_box(true),black_box((0.13,-0.21)),black_box(bounds),x,y));
   }
  }
  assert!(sum.is_finite());println!("Unprepared gradient geometry: {:?}; sum={sum:.12}",started.elapsed());
 }
 #[test]
 fn prepared_geometry_matches_one_off_queries(){
  use photocraft_compose::effects::{GradientGeometry,gradient_t};
  for style in [GradientStyle::Linear,GradientStyle::Radial,GradientStyle::Angle,GradientStyle::Reflected,GradientStyle::Diamond]{
   for bounds in [Rect::new(-7,13,1193,813),Rect::new(0,0,1,1),Rect::new(30,-40,130,160)]{
    for angle in [-180.0,-37.3,0.0,37.3,90.0,173.0]{for scale in [0.01,0.5,1.0,2.5]{for reverse in [false,true]{for offset in [(0.0,0.0),(0.13,-0.21)]{
     let geometry=GradientGeometry::new(style,angle,scale,reverse,offset,bounds);
     for (x,y) in [(-99.5,-40.5),(0.5,0.5),(30.5,60.5),(100.25,250.75),(1193.5,813.5)]{
      assert_eq!(geometry.sample(x,y).to_bits(),gradient_t(style,angle,scale,reverse,offset,bounds,x,y).to_bits());
     }
    }}}}
   }
  }
 }
 #[test]
 fn prepared_gradient_geometry_cost(){
  use photocraft_compose::effects::GradientGeometry;
  let bounds=Rect::new(-7,13,1193,813);let started=Instant::now();let mut sum=0f64;
  for style in [GradientStyle::Linear,GradientStyle::Radial,GradientStyle::Angle,GradientStyle::Reflected,GradientStyle::Diamond]{
   let geometry=GradientGeometry::new(black_box(style),black_box(37.3),black_box(1.7),black_box(true),black_box((0.13,-0.21)),black_box(bounds));
   for i in 0..200_000{sum+=f64::from(geometry.sample(black_box((i%1200)as f32+0.5),black_box((i/1200)as f32+0.5)));}
  }
  assert!(sum.is_finite());println!("Prepared gradient geometry: {:?}; sum={sum:.12}",started.elapsed());
 }

}
