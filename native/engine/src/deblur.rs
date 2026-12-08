// SPDX-License-Identifier: LicenseRef-MatiQ-No-Sale
// Canvas-owned Richardson–Lucy restoration; third-party FFT retains its original license.
use rustfft::{FftPlanner,Fft,num_complex::Complex32};
use std::sync::Arc;
type Result<T>=std::result::Result<T,String>;
fn zeros<T:Default+Clone>(n:usize)->Result<Vec<T>>{let mut v=Vec::new();v.try_reserve_exact(n).map_err(|_|"Free memory before restoring this image.")?;v.resize(n,T::default());Ok(v)}
#[derive(Clone,Copy)] enum Blur{Disk(f32),Motion(f32,f32)}
fn kernel(blur:Blur)->Result<Vec<(i32,i32,f32)>>{
 let radius=match blur{Blur::Disk(r)|Blur::Motion(r,_)=>r};
 if !radius.is_finite()||!(0.1..=32.).contains(&radius){return Err("Choose a deblur radius from 0.1 to 32.".into());}
 let mut taps=Vec::new();
 match blur{
 Blur::Disk(r)=>{let side=r.ceil() as i32;for y in -side..=side{for x in -side..=side{let mut hit=0;for sy in 0..8{for sx in 0..8{let u=x as f32+(sx as f32+0.5)/8.-0.5;let v=y as f32+(sy as f32+0.5)/8.-0.5;if u*u+v*v<=r*r{hit+=1;}}}if hit>0{taps.push((x,y,hit as f32));}}}},
 Blur::Motion(r,angle)=>{if !angle.is_finite()||!(-180.0..=180.).contains(&angle){return Err("Keep the motion angle within -180 to 180 degrees.".into());}
 let a=angle.to_radians();let steps=(r*32.).ceil() as usize;
 let mut cells=std::collections::BTreeMap::new();for i in 0..=steps{let t=-r+2.*r*i as f32/steps as f32;let(x,y)=(t*a.cos(),t*a.sin());let(ix,iy)=(x.floor() as i32,y.floor() as i32);let(fx,fy)=(x-ix as f32,y-iy as f32);for(dx,wx)in[(0,1.-fx),(1,fx)]{for(dy,wy)in[(0,1.-fy),(1,fy)]{*cells.entry((ix+dx,iy+dy)).or_insert(0.)+=wx*wy;}}}
 taps=cells.into_iter().filter(|(_,v)|*v>0.).map(|((x,y),v)|(x,y,v)).collect();}
 }
 let sum=taps.iter().map(|t|t.2).sum::<f32>();if sum<=0.{return Err("Restore a nonempty blur kernel.".into());}for tap in &mut taps{tap.2/=sum;}Ok(taps)
}
struct Convolver{w:usize,h:usize,forward:[Arc<dyn Fft<f32>>;2],inverse:[Arc<dyn Fft<f32>>;2],scratch:Vec<Complex32>,column:Vec<Complex32>,data:Vec<Complex32>,kernel:Vec<Complex32>}
impl Convolver{
 fn new(w:usize,h:usize,taps:&[(i32,i32,f32)])->Result<Self>{
  let n=w.checked_mul(h).filter(|n|*n>0&&*n<=4_194_304).ok_or("Use deblur images up to one megapixel.")?;
  let mut p=FftPlanner::<f32>::new();let forward=[p.plan_fft_forward(w),p.plan_fft_forward(h)];let inverse=[p.plan_fft_inverse(w),p.plan_fft_inverse(h)];
  let scratch=zeros(forward.iter().chain(&inverse).map(|f|f.get_inplace_scratch_len()).max().unwrap_or(0))?;
  let mut s=Self{w,h,forward,inverse,scratch,column:zeros(h)?,data:zeros(n)?,kernel:zeros(n)?};
  for &(x,y,v)in taps{let x=x.rem_euclid(w as i32) as usize;let y=y.rem_euclid(h as i32) as usize;s.data[y*w+x].re+=v;}
  s.transform(false);s.kernel.copy_from_slice(&s.data);Ok(s)
 }
 fn transform(&mut self,inverse:bool){
  let plans=if inverse{&self.inverse}else{&self.forward};
  for row in self.data.chunks_exact_mut(self.w){plans[0].process_with_scratch(row,&mut self.scratch);}
  for x in 0..self.w{for y in 0..self.h{self.column[y]=self.data[y*self.w+x];}plans[1].process_with_scratch(&mut self.column,&mut self.scratch);for y in 0..self.h{self.data[y*self.w+x]=self.column[y];}}
 }
 fn apply(&mut self,input:&[f32],out:&mut[f32],adjoint:bool,check:&mut impl FnMut()->Result<()>)->Result<()>{
  if input.len()!=self.data.len()||out.len()!=input.len(){return Err("Restore complete deblur planes.".into());}
  check()?;for(z,v)in self.data.iter_mut().zip(input){*z=Complex32::new(*v,0.);}
  self.transform(false);check()?;for(z,k)in self.data.iter_mut().zip(&self.kernel){*z*=if adjoint{k.conj()}else{*k};}
  self.transform(true);let scale=1./input.len() as f32;for(v,z)in out.iter_mut().zip(&self.data){*v=z.re*scale;if !v.is_finite(){return Err("Reduce the deblur strength; numerical restoration became nonfinite.".into());}}
  check()
 }
}
fn restore(observed:&[f32],mask:&[f32],(w,h):(usize,usize),taps:&[(i32,i32,f32)],(iterations,damping):(usize,f32),check:&mut impl FnMut()->Result<()>)->Result<Vec<f32>>{
 let pixels=w.checked_mul(h).filter(|n|*n>0&&*n<=1_048_576&&w<=4096&&h<=4096).ok_or("Use nonempty deblur planes within one megapixel and 4096 pixels per side.")?;
 if observed.len()!=pixels||mask.len()!=pixels||!(1..=32).contains(&iterations)||!damping.is_finite()||!(0.0..=1.0).contains(&damping)||observed.iter().any(|v|!v.is_finite()||*v<0.)||mask.iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return Err("Restore finite nonnegative samples, scalar alpha and bounded deblur settings.".into());}
 let(fw,fh)=(w*2,h*2);let n=fw.checked_mul(fh).filter(|n|*n<=4_194_304).ok_or("Use deblur images up to one megapixel.")?;
 let mut m=zeros(n)?;let mut data=zeros(n)?;for y in 0..fh{for x in 0..fw{let a=if x<w{x}else{fw-1-x};let b=if y<h{y}else{fh-1-y};m[y*fw+x]=mask[b*w+a];data[y*fw+x]=observed[b*w+a];}}
 let mut c=Convolver::new(fw,fh,taps)?;let mut km=zeros(n)?;c.apply(&m,&mut km,false,check)?;
 let mut weights=zeros(n)?;for i in 0..n{weights[i]=if m[i]>0.{m[i]/km[i].max(1e-6)}else{0.};}
 let mut normal=zeros(n)?;c.apply(&weights,&mut normal,true,check)?;
 let mut estimate=data.clone();let mut work=zeros(n)?;let mut prediction=zeros(n)?;
 for _ in 0..iterations{
  for i in 0..n{work[i]=estimate[i]*m[i];}c.apply(&work,&mut prediction,false,check)?;
  for i in 0..n{let p=prediction[i].max(0.)/km[i].max(1e-6);work[i]=weights[i]*(data[i]+1e-6)/(p+1e-6);}
  c.apply(&work,&mut prediction,true,check)?;
  for i in 0..n{if m[i]>0.{let factor=prediction[i].max(0.)/normal[i].max(1e-6);estimate[i]*=(1.-damping)*factor+damping;if !estimate[i].is_finite(){return Err("Reduce deblur iterations; restoration became nonfinite.".into());}}}
 }
 let mut out=zeros(w*h)?;for y in 0..h{out[y*w..(y+1)*w].copy_from_slice(&estimate[y*fw..y*fw+w]);}Ok(out)
}
#[cfg(test)]mod tests{
 use super::*;
 fn mirror(i:i32,n:usize)->usize{let p=i.rem_euclid((2*n) as i32) as usize;if p<n{p}else{2*n-1-p}}
 fn direct(a:&[f32],w:usize,h:usize,k:&[(i32,i32,f32)])->Vec<f32>{(0..w*h).map(|i|k.iter().map(|&(dx,dy,v)|a[mirror(i as i32/w as i32-dy,h)*w+mirror(i as i32%w as i32-dx,w)] as f64*v as f64).sum::<f64>() as f32).collect()}
 #[test]fn kernels_are_normalized_and_motion_has_a_direction(){for k in[kernel(Blur::Disk(2.4)).unwrap(),kernel(Blur::Motion(3.,31.)).unwrap()]{assert!((k.iter().map(|t|t.2).sum::<f32>()-1.).abs()<1e-5);}assert!(kernel(Blur::Motion(3.,0.)).unwrap().iter().all(|t|t.1==0));assert!(kernel(Blur::Motion(3.,90.)).unwrap().iter().all(|t|t.0.abs()<=1));}
 #[test]fn fft_mirror_convolution_matches_float64_direct_kernel(){
  let(w,h)=(17,11);let a:Vec<_>=(0..w*h).map(|i|((i*17%31) as f32)/30.).collect();
  for k in[kernel(Blur::Disk(2.4)).unwrap(),kernel(Blur::Motion(3.,31.)).unwrap()]{
   let expected=direct(&a,w,h,&k);let mut b=vec![0.;w*h*4];for y in 0..h*2{for x in 0..w*2{b[y*w*2+x]=a[mirror(y as i32,h)*w+mirror(x as i32,w)];}}
   let mut c=Convolver::new(w*2,h*2,&k).unwrap();let mut out=vec![0.;b.len()];c.apply(&b,&mut out,false,&mut||Ok(())).unwrap();
   for y in 0..h{for x in 0..w{assert!((out[y*w*2+x]-expected[y*w+x]).abs()<2e-5,"Compare every mirrored boundary sample.");}}
  }
 }
 #[test]fn restoration_recovers_known_disk_and_motion_blur(){
  let(w,h)=(32,24);let truth:Vec<_>=(0..w*h).map(|i|if (i%w>7&&i%w<15&&i/w>5&&i/w<18)||(i%w>21&&i%w<26&&i/w>9&&i/w<15){0.8}else{0.05}).collect();
  for k in[kernel(Blur::Disk(1.8)).unwrap(),kernel(Blur::Motion(2.5,32.)).unwrap()]{
   let blurred=direct(&truth,w,h,&k);let out=restore(&blurred,&vec![1.;w*h],(w,h),&k,(20,0.),&mut||Ok(())).unwrap();
   let error=|a:&[f32]|a.iter().zip(&truth).map(|(a,b)|(*a as f64-*b as f64).powi(2)).sum::<f64>();
   println!("MSE before {} after {}",error(&blurred),error(&out));assert!(error(&out)<error(&blurred)*0.4);
  }
 }
 #[test]fn scalar_mask_preserves_constant_color_and_cancellation(){
  let(w,h)=(9,7);let k=kernel(Blur::Disk(2.)).unwrap();let a=vec![0.4;w*h];let mask:Vec<_>=(0..w*h).map(|i|if i%w<3{0.}else if i%w==3{0.25}else{1.}).collect();
  let out=restore(&a,&mask,(w,h),&k,(4,0.),&mut||Ok(())).unwrap();for(a,b)in a.iter().zip(out){assert!((a-b).abs()<1e-4);}
  let mut calls=0;let error=restore(&a,&mask,(w,h),&k,(4,0.),&mut||{calls+=1;if calls>4{Err("canceled".into())}else{Ok(())}}).unwrap_err();assert_eq!(error,"canceled");
 }
}

const KEY:&str="canvasDeblur";
#[derive(Clone,Copy)]struct Settings{blur:Blur,iterations:usize,damping:f32,amount:f32}
fn settings(p:&serde_json::Value)->Result<Option<Settings>>{
 let Some(v)=p.get(KEY)else{return Ok(None)};if v.as_object().is_none_or(|o|o.keys().any(|k|!["version","model","iterations","damping","angle"].contains(&k.as_str()))){return Err("Use the supported versioned deblur settings; retain unknown options until an updated Canvas can read them.".into());}if v["version"].as_u64()!=Some(1){return Err("Update Canvas before replaying these deblur settings.".into());}
 let n=|key:&str,default:f64,lo:f64,hi:f64|p.get(key).map_or(Ok(default),|v|v.as_f64().filter(|v|v.is_finite()&&*v>=lo&&*v<=hi).ok_or_else(||format!("Keep deblur {key} between {lo} and {hi}.")));
 if p.get("reduceNoise").is_some_and(|v|v.as_f64()!=Some(0.)){return Err("Disable Reduce noise before lens or motion deblurring; this restoration does not apply Gaussian noise reduction.".into());}
 let radius=n("radius",4.,0.1,32.)? as f32;let amount=n("amount",50.,1.,100.)? as f32/100.;
 let iterations=v["iterations"].as_u64().filter(|n|(1..=32).contains(n)).ok_or("Choose 1–32 whole deblur iterations.")? as usize;
 let damping=v["damping"].as_f64().filter(|n|n.is_finite()&&(0.0..=100.0).contains(n)).ok_or("Choose deblur iteration damping from zero to 100 percent.")? as f32/100.;
 let blur=match v["model"].as_str(){Some("disk")=>Blur::Disk(radius),Some("motion")=>Blur::Motion(radius,v["angle"].as_f64().filter(|n|n.is_finite()&&(-180.0..=180.0).contains(n)).ok_or("Choose a finite deblur motion angle from -180 to 180 degrees.")? as f32),_=>return Err("Choose disk or motion deblurring.".into())};
 Ok(Some(Settings{blur,iterations,damping,amount}))
}
pub fn validate(p:&serde_json::Value)->Result<()>{settings(p).map(|_|())}
pub fn apply(surf:&photocraft_raster::Surface,p:&serde_json::Value,selection:Option<&photocraft_raster::Surface>,ctl:&photocraft_raster::Interrupt<'_>)->Result<photocraft_raster::Surface>{
 use photocraft_color::{ColorMode,SampleType};
 let s=settings(p)?.ok_or("Restore explicit native deblur settings.")?;
 let fmt=surf.format();if fmt.mode!=ColorMode::Rgb||fmt.sample!=SampleType::F32{return Err("Choose RGB, 32-bit float in Image color and depth before lens or motion deblurring; the original stays retained.".into());}
 let area=surf.content_bounds();if area.is_empty(){return Ok(surf.clone());}
 let(w,h)=(area.width() as usize,area.height() as usize);let pixels=w.checked_mul(h).filter(|n|*n<=1_048_576&&w<=4096&&h<=4096).ok_or("Use native deblur targets up to one megapixel and 4096 pixels per side.")?;
 if pixels as u64*4*(2*s.iterations as u64+2)*3>400_000_000{return Err("Reduce deblur iterations or target dimensions to fit the current processing budget.".into());}
 let _working=photocraft_raster::memory::try_reserve_operation((pixels as u64*4*64).saturating_add(pixels as u64*32)).map_err(|e|e.to_string())?;
 let mut check=||ctl.check().map_err(|_|"Deblurring canceled; the editable source remains retained.".to_string());
 check()?;let input=surf.read_region(area);let ch=fmt.channels();let mut out=input.clone();let mut mask=zeros(pixels)?;
 for(i,px)in input.chunks_exact(ch).enumerate(){let a=if fmt.alpha{px[ch-1]}else{1.};if !a.is_finite()||!(0.0..=1.0).contains(&a)||a>0.&&px[..3].iter().any(|v|!v.is_finite()||*v<0.){return Err("Use finite, nonnegative RGB samples for deblurring; disable or adjust signed edits first. The original remains retained.".into());}mask[i]=a;}
 let taps=kernel(s.blur)?;
 for c in 0..3{
  let mut observed=zeros(pixels)?;for i in 0..pixels{observed[i]=if mask[i]>0.{input[i*ch+c]}else{0.};}
  let restored=restore(&observed,&mask,(w,h),&taps,(s.iterations,s.damping),&mut check)?;
  for i in 0..pixels{if mask[i]>0.{let coverage=selection.map_or(1.,|sel|sel.sample_channel(area.x0+(i%w) as i32,area.y0+(i/w) as i32,0));out[i*ch+c]=input[i*ch+c]+(restored[i]-input[i*ch+c])*s.amount*coverage;}}
 }
 check()?;let mut surface=surf.clone();surface.write_region(area,&out);surface.prune();Ok(surface)
}
