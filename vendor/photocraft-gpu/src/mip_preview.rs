//! GPU-generated premultiplied mip chains and exact area sampling at explicit LOD.
//! Compositing precedes minification; cached source identity uses the same exact COW
//! Document equality as the pinned lower-stack cache, with conservative full invalidation.
use std::{collections::HashMap, num::NonZeroU64, time::{Duration, Instant}};
use photocraft_compose::Buffer;
use photocraft_doc::{Document,DocId};
use photocraft_geom::Rect;
use photocraft_raster::Interrupt;
use crate::{Compositor, Unsupported, health::WaitOutcome, paging::{first_error,grid_rects,lru_victims}, textures::{ChunkOut,Tex}};

pub const CACHE_BYTES:u64=16<<20;
const IN_FLIGHT_BYTES:u64=16<<20;
const ROWS:i32=64;
#[derive(Default,Debug)]
pub struct MipStats { pub generated:usize,pub hits:usize,pub evicted:usize,pub gpu_lod_samples:u32,pub invalidations:u64 }
struct Entry { tex:Tex,lod:u32,bytes:u64,stamp:u64 }
pub struct MipPreview {
 generate:wgpu::ComputePipeline,reduce:wgpu::ComputePipeline,
 generate_layout:wgpu::BindGroupLayout,reduce_layout:wgpu::BindGroupLayout,
 entries:HashMap<Rect,Entry>,context:Option<Document>,bytes:u64,budget:u64,stamp:u64,invalidations:u64,
}
fn texture_entry(binding:u32)->wgpu::BindGroupLayoutEntry{wgpu::BindGroupLayoutEntry{binding,visibility:wgpu::ShaderStages::COMPUTE,ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:false},count:None}}
fn uniform_entry(binding:u32,size:u64)->wgpu::BindGroupLayoutEntry{wgpu::BindGroupLayoutEntry{binding,visibility:wgpu::ShaderStages::COMPUTE,ty:wgpu::BindingType::Buffer{ty:wgpu::BufferBindingType::Uniform,has_dynamic_offset:false,min_binding_size:NonZeroU64::new(size)},count:None}}
fn storage_entry(binding:u32)->wgpu::BindGroupLayoutEntry{wgpu::BindGroupLayoutEntry{binding,visibility:wgpu::ShaderStages::COMPUTE,ty:wgpu::BindingType::Buffer{ty:wgpu::BufferBindingType::Storage{read_only:false},has_dynamic_offset:false,min_binding_size:None},count:None}}
fn uniform(device:&wgpu::Device,queue:&wgpu::Queue,words:&[u32])->wgpu::Buffer{
 let data:Vec<u8>=words.iter().flat_map(|v|v.to_le_bytes()).collect();
 let buffer=device.create_buffer(&wgpu::BufferDescriptor{label:Some("pc_mip_uniform"),size:data.len() as u64,usage:wgpu::BufferUsages::UNIFORM|wgpu::BufferUsages::COPY_DST,mapped_at_creation:false});queue.write_buffer(&buffer,0,&data);buffer
}
fn pipeline(device:&wgpu::Device,name:&str,source:&str,layout:&wgpu::BindGroupLayout)->wgpu::ComputePipeline{
 let module=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some(name),source:wgpu::ShaderSource::Wgsl(source.into())});
 let layout=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:Some(name),bind_group_layouts:&[Some(layout)],immediate_size:0});
 device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor{label:Some(name),layout:Some(&layout),module:&module,entry_point:Some(name),compilation_options:Default::default(),cache:None})
}
fn mip_size(rect:Rect)->Result<(u32,u32,u32,u64),Unsupported>{
 let w=rect.width().checked_next_power_of_two().ok_or_else(||Unsupported("mip width overflow".into()))?;
 let h=rect.height().checked_next_power_of_two().ok_or_else(||Unsupported("mip height overflow".into()))?;
 let levels=w.min(h).ilog2()+1;
 let bytes=(0..levels).map(|level|u64::from((w>>level).max(1))*u64::from((h>>level).max(1))*16).sum();
 Ok((w,h,levels,bytes))
}
fn wait(comp:&Compositor,device:&wgpu::Device,ctl:&Interrupt<'_>)->Result<(),Unsupported>{
 let health=comp.health().ok_or_else(||Unsupported("GPU mip readback requires the existing device health monitor".into()))?;
 match health.wait_timeout_cancellable(device,None,crate::readback::READBACK_WAIT_TIMEOUT,&||ctl.cancelled()){
  WaitOutcome::Finished=>if let Some(fault)=comp.fault(){Err(Unsupported(fault.to_string()))}else{Ok(())},
  WaitOutcome::Cancelled=>Err(Unsupported("GPU mip sampling canceled".into())),
  WaitOutcome::TimedOut=>Err(Unsupported("GPU mip sampling exceeded its bounded device wait".into())),
 }
}
fn read_buffer(comp:&Compositor,device:&wgpu::Device,buffer:&wgpu::Buffer,ctl:&Interrupt<'_>)->Result<Vec<u8>,Unsupported>{
 buffer.slice(..).map_async(wgpu::MapMode::Read,|_|{});wait(comp,device,ctl)?;
 let range=buffer.slice(..).get_mapped_range().map_err(|e|Unsupported(format!("GPU mip readback failed: {e}")))?;
 let bytes=range.to_vec();drop(range);buffer.unmap();Ok(bytes)
}
impl MipPreview {
 pub fn new(device:&wgpu::Device)->Result<Self,Unsupported>{
  let (value,error)=first_error(device,||{
   let generate_layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:Some("pc_mip_generate"),entries:&[texture_entry(0),wgpu::BindGroupLayoutEntry{binding:1,visibility:wgpu::ShaderStages::COMPUTE,ty:wgpu::BindingType::StorageTexture{access:wgpu::StorageTextureAccess::WriteOnly,format:wgpu::TextureFormat::Rgba32Float,view_dimension:wgpu::TextureViewDimension::D2},count:None},uniform_entry(2,16)]});
   let reduce_layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:Some("pc_mip_reduce"),entries:&[texture_entry(0),storage_entry(1),uniform_entry(2,48),storage_entry(3)]});
   Self{generate:pipeline(device,"generate",include_str!("mip_generate.wgsl"),&generate_layout),reduce:pipeline(device,"reduce",include_str!("mip_reduce.wgsl"),&reduce_layout),generate_layout,reduce_layout,entries:HashMap::new(),context:None,bytes:0,budget:CACHE_BYTES,stamp:0,invalidations:0}
  });
  match error{Some(error)=>Err(Unsupported(format!("GPU mip pipelines unavailable: {error}"))),None=>Ok(value)}
 }
 pub fn clear(&mut self){self.entries.clear();self.context=None;self.bytes=0;}
 pub fn prepare(&mut self,doc:&Document){
  if self.context.as_ref()!=Some(doc){if self.context.is_some(){self.invalidations+=1;}self.clear();self.context=Some(doc.clone());}
 }
 pub fn snapshot_id(&self)->Option<DocId>{self.context.as_ref().map(|doc|doc.id)}
 pub fn snapshot_matches(&self,doc:&Document)->bool{self.context.as_ref()==Some(doc)}
 /// Logical source bytes shared with the current document, not new pixel allocations.
 /// Repeated references conservatively overestimate unique tile storage.
 pub fn snapshot_tiles(&self)->(u64,u64){
  let mut count=0u64;let mut bytes=0u64;
  if let Some(doc)=&self.context{doc.for_each_surface(|surface|{let n=surface.tile_count() as u64;count=count.saturating_add(n);bytes=bytes.saturating_add(photocraft_raster::stored_tiles_bytes(n,&surface.format()));});}
  (count,bytes)
 }
 pub fn resident_bytes(&self)->u64{self.bytes}
 pub fn budget(&self)->u64{self.budget}
 pub fn set_budget(&mut self,bytes:u64){self.budget=bytes.min(CACHE_BYTES);if self.bytes>self.budget{self.clear();}}
 fn generate(&mut self,device:&wgpu::Device,queue:&wgpu::Queue,encoder:&mut wgpu::CommandEncoder,out:&ChunkOut<'_>,stats:&mut MipStats)->Result<(),Unsupported>{
  self.stamp+=1;if let Some(entry)=self.entries.get_mut(&out.rect){entry.stamp=self.stamp;stats.hits+=1;return Ok(());}
  let(w,h,levels,bytes)=mip_size(out.rect)?;if bytes>self.budget||w>device.limits().max_texture_dimension_2d||h>device.limits().max_texture_dimension_2d{return Err(Unsupported("GPU mip chunk exceeds its admitted texture/cache budget".into()));}
  let victims=lru_victims(self.entries.iter().map(|(key,e)|(e.stamp,*key,e.bytes)).collect(),self.bytes,bytes,self.budget);
  for key in victims{if let Some(entry)=self.entries.remove(&key){self.bytes-=entry.bytes;stats.evicted+=1;}}
  let tex=Tex::mipped(device,"pc_preview_mips",w,h,wgpu::TextureFormat::Rgba32Float,wgpu::TextureUsages::STORAGE_BINDING|wgpu::TextureUsages::TEXTURE_BINDING,levels);
  for level in 0..levels{
   let target=tex.texture.create_view(&wgpu::TextureViewDescriptor{base_mip_level:level,mip_level_count:Some(1),..Default::default()});
   let previous=if level>0{Some(tex.texture.create_view(&wgpu::TextureViewDescriptor{base_mip_level:level-1,mip_level_count:Some(1),..Default::default()}))}else{None};
   let input=previous.as_ref().unwrap_or(out.view);let params=uniform(device,queue,&[out.rect.width(),out.rect.height(),u32::from(level==0),0]);
   let group=device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("pc_mip_generate"),layout:&self.generate_layout,entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(input)},wgpu::BindGroupEntry{binding:1,resource:wgpu::BindingResource::TextureView(&target)},wgpu::BindGroupEntry{binding:2,resource:params.as_entire_binding()}]});
   let mut pass=encoder.begin_compute_pass(&wgpu::ComputePassDescriptor{label:Some("pc_generate_mip_level"),timestamp_writes:None});pass.set_pipeline(&self.generate);pass.set_bind_group(0,&group,&[]);pass.dispatch_workgroups((w>>level).max(1).div_ceil(8),(h>>level).max(1).div_ceil(8),1);
  }
  self.bytes+=bytes;self.entries.insert(out.rect,Entry{tex,lod:levels-1,bytes,stamp:self.stamp});stats.generated+=levels as usize;Ok(())
 }
 #[allow(clippy::too_many_arguments)]
 fn sample(&mut self,device:&wgpu::Device,queue:&wgpu::Queue,encoder:&mut wgpu::CommandEncoder,rect:Rect,bounds:Rect,target:(u32,u32),band:(u32,u32),accumulation:&wgpu::Buffer,counters:&wgpu::Buffer)->Result<(),Unsupported>{
  self.stamp+=1;let entry=self.entries.get_mut(&rect).ok_or_else(||Unsupported("Restore the owned GPU mip chunk before sampling".into()))?;entry.stamp=self.stamp;
  let scale=(bounds.width() as f64/target.0 as f64).min(bounds.height() as f64/target.1 as f64);
  let lod=(scale.max(1.0).log2().floor() as u32).min(entry.lod);
  let params=uniform(device,queue,&[(rect.x0-bounds.x0) as u32,(rect.y0-bounds.y0) as u32,rect.width(),rect.height(),bounds.width(),bounds.height(),target.0,target.1,band.0,band.1,lod,0]);
  let group=device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("pc_sample_explicit_lod"),layout:&self.reduce_layout,entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&entry.tex.view)},wgpu::BindGroupEntry{binding:1,resource:accumulation.as_entire_binding()},wgpu::BindGroupEntry{binding:2,resource:params.as_entire_binding()},wgpu::BindGroupEntry{binding:3,resource:counters.as_entire_binding()}]});
  let mut pass=encoder.begin_compute_pass(&wgpu::ComputePassDescriptor{label:Some("pc_area_lod"),timestamp_writes:None});pass.set_pipeline(&self.reduce);pass.set_bind_group(0,&group,&[]);pass.dispatch_workgroups(target.0.div_ceil(8),band.1.div_ceil(8),1);Ok(())
 }
 pub fn render(&mut self,comp:&mut Compositor,device:&wgpu::Device,queue:&wgpu::Queue,doc:&Document,target:(u32,u32),ctl:&Interrupt<'_>)->Result<(Buffer,MipStats),Unsupported>{
  let result=self.render_inner(comp,device,queue,doc,target,ctl);if result.is_err(){self.clear();}result
 }
 fn render_inner(&mut self,comp:&mut Compositor,device:&wgpu::Device,queue:&wgpu::Queue,doc:&Document,target:(u32,u32),ctl:&Interrupt<'_>)->Result<(Buffer,MipStats),Unsupported>{
  crate::plan(doc)?;if comp.acc_format()!=wgpu::TextureFormat::Rgba32Float{return Err(Unsupported("GPU mip previews require full float accumulation".into()));}
  if target.0==0||target.1==0||target.0>4096||target.1>4096{return Err(Unsupported("Keep GPU preview dimensions within 4096 pixels".into()));}
  self.prepare(doc);let bounds=doc.bounds();let mut output=Buffer::transparent(Rect::new(0,0,target.0 as i32,target.1 as i32));let mut stats=MipStats{invalidations:self.invalidations,..Default::default()};
  let deadline=Instant::now()+Duration::from_secs(110);
  let counters=device.create_buffer(&wgpu::BufferDescriptor{label:Some("pc_lod_counters"),size:8,usage:wgpu::BufferUsages::STORAGE|wgpu::BufferUsages::COPY_SRC|wgpu::BufferUsages::COPY_DST,mapped_at_creation:false});
  for top in (0..target.1).step_by(ROWS as usize){
   let rows=(target.1-top).min(ROWS as u32);let size=u64::from(target.0)*u64::from(rows)*16;
   if size>8<<20||size>u64::from(device.limits().max_storage_buffer_binding_size){return Err(Unsupported("GPU mip output band exceeds its bounded storage allocation".into()));}
   let accumulation=device.create_buffer(&wgpu::BufferDescriptor{label:Some("pc_lod_accumulation"),size,usage:wgpu::BufferUsages::STORAGE|wgpu::BufferUsages::COPY_SRC|wgpu::BufferUsages::COPY_DST,mapped_at_creation:false});
   let mut init=device.create_command_encoder(&wgpu::CommandEncoderDescriptor{label:Some("pc_lod_clear")});init.clear_buffer(&accumulation,0,None);if top==0{init.clear_buffer(&counters,0,None);}queue.submit([init.finish()]);
   let sy=f64::from(bounds.height())/f64::from(target.1);
   let first=bounds.y0+(f64::from(top)*sy).floor() as i32;let last=(bounds.y0+(f64::from(top+rows)*sy).ceil() as i32).min(bounds.y1);
   let mut y=first;
   while y<last{
    if ctl.cancelled(){return Err(Unsupported("GPU mip preview canceled".into()));}if Instant::now()>deadline{return Err(Unsupported("GPU mip preview exceeded its finite render deadline".into()));}if let Some(fault)=comp.fault(){return Err(Unsupported(fault.to_string()));}
    let region=Rect::new(bounds.x0,y,bounds.x1,(y+ROWS).min(last));let rects=grid_rects(region,comp.chunk_size());let mut incoming=0;
    for rect in &rects{if !self.entries.contains_key(rect){incoming+=mip_size(*rect)?.3;}}
    if incoming>IN_FLIGHT_BYTES{return Err(Unsupported("GPU mip source band exceeds its bounded in-flight texture budget".into()));}
    if rects.iter().all(|r|self.entries.contains_key(r)){
     let mut encoder=device.create_command_encoder(&wgpu::CommandEncoderDescriptor{label:Some("pc_cached_lod")});
     for rect in rects{stats.hits+=1;self.sample(device,queue,&mut encoder,rect,bounds,target,(top,rows),&accumulation,&counters)?;}queue.submit([encoder.finish()]);
    }else{
     let mut failure=None;
     comp.render(device,queue,doc,region,|encoder,out|{if failure.is_some(){return;}let sampled=self.generate(device,queue,encoder,&out,&mut stats).and_then(|()|self.sample(device,queue,encoder,out.rect,bounds,target,(top,rows),&accumulation,&counters));if let Err(error)=sampled{failure=Some(error);}})?;
     if let Some(error)=failure{return Err(error);}
    }
    // Release submitted eviction/upload work before another bounded source band is admitted.
    wait(comp,device,ctl)?;y=region.y1;
   }
   let staging=device.create_buffer(&wgpu::BufferDescriptor{label:Some("pc_lod_readback"),size,usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
   let mut encoder=device.create_command_encoder(&wgpu::CommandEncoderDescriptor{label:Some("pc_lod_readback")});encoder.copy_buffer_to_buffer(&accumulation,0,&staging,0,size);queue.submit([encoder.finish()]);
   let bytes=read_buffer(comp,device,&staging,ctl)?;
   for(index,pixel)in bytes.chunks_exact(16).enumerate(){let mut rgba=std::array::from_fn(|c|f32::from_le_bytes([pixel[c*4],pixel[c*4+1],pixel[c*4+2],pixel[c*4+3]]));if rgba[3]>0.0{for c in 0..3{rgba[c]/=rgba[3];}}output.px[top as usize*target.0 as usize+index]=rgba;}
  }
  let read=device.create_buffer(&wgpu::BufferDescriptor{label:Some("pc_lod_count_readback"),size:8,usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
  let mut encoder=device.create_command_encoder(&wgpu::CommandEncoderDescriptor{label:Some("pc_lod_count")});encoder.copy_buffer_to_buffer(&counters,0,&read,0,8);queue.submit([encoder.finish()]);let bytes=read_buffer(comp,device,&read,ctl)?;stats.gpu_lod_samples=u32::from_le_bytes([bytes[0],bytes[1],bytes[2],bytes[3]]);
  Ok((output,stats))
 }
}
