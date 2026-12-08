//! Canvas-owned selection of the attributed tiled compositor and its CPU fallback.
use photocraft_compose::Buffer;
use photocraft_doc::Document;
use photocraft_geom::Rect;
use photocraft_gpu::{Compositor, context::NativeContext, readback::render_bands, mip_preview::{MipPreview,CACHE_BYTES}};
use photocraft_raster::Interrupt;
use serde_json::{Value, json};

enum State { Untried, Ready(NativeContext, Compositor), Unavailable(String) }
pub struct Renderer { state: State, initializations: u64, proxy_scale: u32, mips:Option<MipPreview>, mip_error:Option<String> }
impl Default for Renderer {
    fn default() -> Self { Self { state: State::Untried, initializations: 0, proxy_scale: 1, mips:None, mip_error:None } }
}
impl Renderer {
    /// Reconcile every command, including doc.close and source replacement.
    /// Mutations release the single stale COW source snapshot before reply.
    pub fn synchronize_documents(&mut self,documents:&[&Document]){
        if let State::Ready(_,compositor)=&mut self.state{
            compositor.retain_docs(|id|documents.iter().any(|doc|doc.id==id));
            if let Some(mips)=&mut self.mips{
                if let Some(id)=mips.snapshot_id(){
                    let current=documents.iter().find(|doc|doc.id==id);
                    if current.is_none()||!mips.snapshot_matches(current.unwrap()){
                        mips.clear();compositor.forget_doc(id);
                    }
                }
            }
        }
    }
    pub fn composite(&mut self, doc: &Document, side: u32, mode: &str) -> Result<(Buffer, Value), String> {
        if !matches!(mode, "auto" | "cpu") { return Err("Choose Auto or CPU only in Canvas Rendering settings.".into()); }
        let mut fallback = None;
        if mode == "auto" {
            match self.gpu(doc, side) {
                Ok((buffer, mut info)) => {
                    info["requested"] = json!(mode); info["initializations"] = json!(self.initializations);
                    return Ok((buffer, info));
                }
                Err(error) => {if let Some(mips)=&mut self.mips{mips.clear();}fallback = Some(error);},
            }
        } else {
            // An explicit return to CPU releases cached GPU resources and permits a later explicit retry.
            self.state = State::Untried;self.mips=None;self.mip_error=None;
        }
        Ok((photocraft_compose::thumbnail_buffer(doc, side), json!({
            "requested":mode, "backend":"cpu", "precision":"f32", "fallback":fallback,
            "initializations":self.initializations
        })))
    }
    fn gpu(&mut self, doc: &Document, side: u32) -> Result<(Buffer, Value), String> {
        // Refuse unsupported trees before the proxy's recursive traversal or allocation.
        photocraft_gpu::plan(doc).map_err(|error| error.to_string())?;
        if matches!(self.state, State::Untried) {
            self.initializations += 1;
            let initialized = (|| -> Result<(NativeContext, Compositor), String> {
                let context = NativeContext::new().map_err(|error| error.to_string())?;
                if context.acc_format() != wgpu::TextureFormat::Rgba32Float {
                    return Err("This adapter cannot accumulate 32-bit float pixels; rendering uses the CPU.".into());
                }
                let mut compositor = context.create_compositor().map_err(|error| error.to_string())?;
                compositor.set_memory_budget(128 * 1024 * 1024);
                compositor.set_pattern_budget(16 * 1024 * 1024);
                Ok((context, compositor))
            })();
            self.state = match initialized {
                Ok((context, compositor)) => State::Ready(context, compositor),
                Err(error) => State::Unavailable(error),
            };
        }
        let State::Ready(context, compositor) = &mut self.state else {
            return Err(match &self.state { State::Unavailable(error) => error.clone(), _ => "GPU initialization did not finish; rendering uses the CPU.".into() });
        };
        if !context.is_healthy() { return Err("The GPU device was lost; rendering uses the CPU until Rendering settings are reviewed or Canvas reopens.".into()); }
        // Reuse the pinned CPU thumbnail's conservative proxy admission. Original pixels stay
        // untouched; effects and vector masks that do not scale retain full-source compositing.
        let size=photocraft_compose::thumbnail_size(doc,side);
        let analytic=doc.walk().iter().all(|(_,_,layer)|layer.mask.is_none()&&matches!(&layer.content,photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Solid(_)|photocraft_doc::Fill::Gradient{..})|photocraft_doc::LayerContent::Group(_)));
        let proxy=if analytic{photocraft_compose::thumbnail_proxy(doc,side)}else{None};
        let scale=if proxy.is_some(){doc.bounds().width().max(doc.bounds().height()).max(1)/side.max(1).saturating_mul(2)}else{1};
        let doc=proxy.as_ref().unwrap_or(doc);
        if self.proxy_scale!=scale { compositor.reset_cache();self.proxy_scale=scale; }
        compositor.retain_docs(|id| id == doc.id);
        let bounds = doc.bounds();
        let (width, height) = size;
        let reduced=width!=bounds.width()||height!=bounds.height();
        let (output,mip_stats)=if reduced{
            if compositor.memory_budget()!=128*1024*1024-CACHE_BYTES{compositor.reset_cache();compositor.set_memory_budget(128*1024*1024-CACHE_BYTES);}
            if self.mips.is_none(){
                if let Some(error)=&self.mip_error{return Err(error.clone());}
                match MipPreview::new(context.device()){Ok(mips)=>self.mips=Some(mips),Err(error)=>{self.mip_error=Some(error.to_string());return Err(error.to_string());}}
            }
            let mips=self.mips.as_mut().ok_or("Initialize the GPU mip sampler before rendering.")?;
            let (output,stats)=mips.render(compositor,context.device(),context.queue(),doc,(width,height),&Interrupt::NONE).map_err(|e|e.to_string())?;
            (output,Some(stats))
        }else{
            if let Some(mips)=&mut self.mips{mips.clear();}
            compositor.set_memory_budget(128*1024*1024);
            let mut output=Buffer::transparent(Rect::new(0,0,width as i32,height as i32));
            render_bands(compositor,context.device(),context.queue(),doc,bounds,64,32*1024*1024,&Interrupt::NONE,|band,pixels|{reduce_band(&mut output,bounds,band,&pixels);Ok::<(),std::convert::Infallible>(())}).map_err(|e|e.to_string())?;
            (output,None)
        };
        let mip_budget=if reduced{self.mips.as_ref().map_or(CACHE_BYTES,MipPreview::budget)}else{0};
        let(snapshot_tiles,snapshot_source_bytes)=self.mips.as_ref().map_or((0,0),MipPreview::snapshot_tiles);
        Ok((output, json!({
            "backend":"gpu", "precision":"f32", "adapter":context.adapter_name(),
            "api":format!("{:?}",context.backend()), "software":context.is_software(),
            "fallback":null, "memoryBudget":compositor.memory_budget()+mip_budget,
            "mipCacheBudget":mip_budget, "mipCacheBytes":self.mips.as_ref().map_or(0,MipPreview::resident_bytes),
            "mipSnapshotCount":usize::from(self.mips.as_ref().is_some_and(|m|m.snapshot_id().is_some())),
            "mipSnapshotReferencedTileBytes":snapshot_source_bytes, "mipSnapshotTileReferences":snapshot_tiles,
            "mipLevelsGenerated":mip_stats.as_ref().map_or(0,|s|s.generated), "mipCacheHits":mip_stats.as_ref().map_or(0,|s|s.hits),
            "gpuLodSamples":mip_stats.as_ref().map_or(0,|s|s.gpu_lod_samples), "mipEvictions":mip_stats.as_ref().map_or(0,|s|s.evicted),
            "mipInvalidations":mip_stats.as_ref().map_or(0,|s|s.invalidations),
            "residentBytes":compositor.resident_bytes(), "compositeCacheBytes":compositor.composite_cache_bytes(),
            "proxyScale":scale, "compositedWidth":bounds.width(), "compositedHeight":bounds.height()
        })))
    }
}

fn reduced_span(start:i32,end:i32,origin:i32,source:u32,target:u32)->std::ops::Range<usize> {
    let scale= i64::from(target);let divisor=i64::from(source);
    let first=((i64::from(start)-i64::from(origin))*scale).div_euclid(divisor);
    let last=-(-(i64::from(end)-i64::from(origin))*scale).div_euclid(divisor);
    first.clamp(0,scale) as usize..last.clamp(0,scale) as usize
}

// Area-average in premultiplied float space, before display conversion. Bands bound staging;
// only the requested preview is retained, even when the source document is much larger.
fn reduce_band(output: &mut Buffer, bounds: Rect, band: Rect, pixels: &[[f32; 4]]) {
    let width = output.rect.width() as usize;
    if output.rect.width() == bounds.width() && output.rect.height() == bounds.height() {
        for y in band.y0..band.y1 {
            let source = (y-band.y0) as usize * band.width() as usize;
            let target = (y-bounds.y0) as usize * width + (band.x0-bounds.x0) as usize;
            output.px[target..target+band.width() as usize].copy_from_slice(&pixels[source..source+band.width() as usize]);
        }
        return;
    }
    let scale_x = f64::from(bounds.width()) / f64::from(output.rect.width());
    let scale_y = f64::from(bounds.height()) / f64::from(output.rect.height());
    for y in reduced_span(band.y0,band.y1,bounds.y0,bounds.height(),output.rect.height()) {
        let top = bounds.y0 as f64 + y as f64 * scale_y;
        let bottom = bounds.y0 as f64 + (y+1) as f64 * scale_y;
        let first_y = (top.floor() as i32).max(band.y0);
        let last_y = (bottom.ceil() as i32).min(band.y1);
        if first_y >= last_y { continue; }
        for x in reduced_span(band.x0,band.x1,bounds.x0,bounds.width(),output.rect.width()) {
            let left = bounds.x0 as f64 + x as f64 * scale_x;
            let right = bounds.x0 as f64 + (x+1) as f64 * scale_x;
            for sy in first_y..last_y {
                let overlap_y = bottom.min(sy as f64+1.0)-top.max(sy as f64);
                for sx in (left.floor() as i32).max(band.x0)..(right.ceil() as i32).min(band.x1) {
                    let weight = ((right.min(sx as f64+1.0)-left.max(sx as f64))*overlap_y/(scale_x*scale_y)) as f32;
                    let pixel = pixels[(sy-band.y0) as usize*band.width() as usize+(sx-band.x0) as usize];
                    let target = &mut output.px[y*width+x];
                    for index in 0..3 { target[index] += pixel[index]*pixel[3]*weight; }
                    target[3] += pixel[3]*weight;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_color::{BlendMode, Color, ColorMode, SampleType};
    use photocraft_doc::Layer;
    use photocraft_geom::Size;
    use photocraft_raster::Surface;

    fn document() -> Document {
        Document::with_background("GPU precision", Size::new(3, 2), ColorMode::Rgb, SampleType::F32, Color::BLACK)
    }
    #[test]
    fn cpu_choice_does_not_initialize_a_device() {
        let mut renderer=Renderer::default();
        let doc=document();
        let (_,info)=renderer.composite(&doc,64,"cpu").expect("Render the required CPU path");
        assert_eq!(info["backend"],"cpu");assert_eq!(info["initializations"],0);
        assert!(renderer.composite(&doc,64,"unknown").is_err());
        assert_eq!(renderer.initializations,0);
    }
    #[test]
    fn large_proxy_preview_matches_pinned_cpu_without_changing_source() {
        let mut doc=Document::new("Retained large source",Size::new(6001,4001),ColorMode::Rgb,SampleType::F32);
        let mut layer=Layer::new("Signed HDR fill",photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Solid(Color::rgb(2.0,-0.25,0.5))));
        layer.opacity=0.5;doc.layers.push(layer);
        let original=doc.clone();let side=96;
        let proxy=photocraft_compose::thumbnail_proxy(&doc,side).expect("Reuse the pinned faithful proxy for this large fill");
        assert!(proxy.size.width<doc.size.width/2);
        let (w,h)=photocraft_compose::thumbnail_size(&doc,side);
        let mut actual=Buffer::transparent(Rect::new(0,0,w as i32,h as i32));
        photocraft_compose::render_bands(&proxy,proxy.bounds(),7,|band|{
            reduce_band(&mut actual,proxy.bounds(),band.rect,&band.px);Ok::<(),String>(())
        }).expect("Reduce owned proxy bands");
        for pixel in &mut actual.px {if pixel[3]>0.0 {for i in 0..3 {pixel[i]/=pixel[3];}}}
        let expected=photocraft_compose::thumbnail_buffer(&doc,side);
        assert_eq!(actual.rect,expected.rect);
        assert!(actual.px.iter().any(|p|p[0]>1.0&&p[1]<0.0&&p[3]>0.0&&p[3]<1.0),"Keep HDR, signed channels and partial alpha in the proxy");
        for (a,b) in actual.px.iter().zip(&expected.px) {for i in 0..4 {assert!((a[i]-b[i]).abs()<1e-5,"Preserve signed HDR proxy reduction: {a:?} vs {b:?}");}}
        assert_eq!(doc.size,original.size);assert_eq!(doc.layers[0].opacity,original.layers[0].opacity);
        assert_eq!(doc.layers[0].content,original.layers[0].content);
        doc.layers[0].effects.items.push(photocraft_doc::Effect::default_drop_shadow());
        assert!(photocraft_compose::thumbnail_proxy(&doc,side).is_none(),"Keep unscaled effects on the exact compositor");
        doc.layers[0].effects.items.clear();
        doc.layers[0].vector_mask=Some(photocraft_doc::vector::VectorMask::new(photocraft_doc::vector::Path::new(vec![photocraft_doc::vector::Subpath::default()])));
        doc.layers[0].vector_mask.as_mut().unwrap().path.subpaths[0].knots.push(photocraft_doc::vector::Knot::corner(12.0,8.0));
        assert!(photocraft_compose::thumbnail_proxy(&doc,side).is_none(),"Keep vector mask geometry on the exact compositor");
    }
    #[test]
    fn fractional_band_reduction_preserves_premultiplied_hdr() {
        let bounds=Rect::new(0,0,3,2);
        let row=[[4.0,0.0,0.0,0.25],[0.0,2.0,0.0,0.5],[0.0,0.0,8.0,1.0]];
        let mut output=Buffer::transparent(Rect::new(0,0,2,1));
        reduce_band(&mut output,bounds,Rect::new(0,0,3,1),&row);
        reduce_band(&mut output,bounds,Rect::new(0,1,3,2),&row);
        let expected=[[2.0_f64,1.0,0.0,1.0/3.0],[0.0,0.4,6.4,5.0/6.0]];
        for (pixel,want) in output.px.iter_mut().zip(expected) {
            for index in 0..3 { pixel[index]/=pixel[3]; }
            for index in 0..4 { assert!((f64::from(pixel[index])-want[index]).abs()<1e-6,"{pixel:?} vs {want:?}"); }
        }
    }
    #[test]
    fn partial_bands_preserve_fractional_coverage_at_negative_origins() {
        let bounds=Rect::new(-7,-5,2,2);let mut output=Buffer::transparent(Rect::new(0,0,4,3));
        for top in (-5..2).step_by(2) { for left in (-7..2).step_by(2) {
            let band=Rect::new(left,top,(left+2).min(2),(top+2).min(2));
            let pixels=(band.y0..band.y1).flat_map(|y|(band.x0..band.x1).map(move|x|if x>=-3&&y>=-2 {[2.0,-0.5,8.0,0.5]}else{[0.0;4]})).collect::<Vec<_>>();
            reduce_band(&mut output,bounds,band,&pixels);
        }}
        for y in 0..3 {for x in 0..4 {
            let left=-7.0+x as f64*9.0/4.0;let top=-5.0+y as f64*7.0/3.0;
            let overlap=(left+9.0/4.0-left.max(-3.0)).max(0.0)*(top+7.0/3.0-top.max(-2.0)).max(0.0)/(9.0/4.0*7.0/3.0);
            for (actual,full) in output.px[y*4+x].iter().zip([1.0,-0.25,4.0,0.5]) {assert!((f64::from(*actual)-full*overlap).abs()<1e-6,"Preserve fractional signed HDR/alpha coverage at {x},{y}");}
        }}
        assert_eq!(reduced_span(0,64,0,4000,2000),0..32);
        assert_eq!(reduced_span(-100,-50,0,4000,2000),0..0);
    }
    #[test]
    fn full_size_bands_keep_float_bits() {
        let mut output=Buffer::transparent(Rect::new(0,0,1,2));
        let pixels=[[70000.125,-0.1234567,0.5001001,0.99999994]];
        for y in 0..2 { reduce_band(&mut output,Rect::new(0,0,1,2),Rect::new(0,y,1,y+1),&pixels); }
        for pixel in &output.px { assert_eq!(pixel.map(f32::to_bits),pixels[0].map(f32::to_bits)); }
    }
    #[test]
    fn unsupported_nesting_falls_back_without_initializing_a_device() {
        let mut doc=document();
        let mut layer=doc.layers.remove(0);
        for _ in 0..35 { layer=Layer::group("Nested",vec![layer]); }
        doc.layers.push(layer);
        let mut renderer=Renderer::default();
        let (buffer,info)=renderer.composite(&doc,64,"auto").expect("Keep unsupported GPU documents available through the CPU");
        assert_eq!(info["backend"],"cpu");assert_eq!(info["initializations"],0);
        assert!(info["fallback"].as_str().expect("Report the fallback").contains("layer nesting"));
        assert_eq!(buffer.px[0],[0.0,0.0,0.0,1.0]);
    }
    #[test]
    fn actual_auto_gpu_matches_float64_and_reuses_one_context() {
        let mut renderer=Renderer::default();
        let mut doc=document();
        let base=[0.1234567_f32,0.5001001,0.7654321,1.0];
        let bounds=doc.bounds();doc.layers[0].surface_mut().expect("Keep the background raster").fill_rect(bounds,&base);
        let source=[0.2345679_f32,0.654321,0.3456789,0.5];
        let mut layer=Layer::raster("Precision overlay",doc.pixel_format());
        layer.surface_mut().expect("Keep the source raster").fill_rect(doc.bounds(),&source);
        layer.opacity=0.6;
        doc.layers.push(layer);
        let modes=[BlendMode::Normal,BlendMode::Multiply,BlendMode::Screen,BlendMode::Overlay,BlendMode::Darken,BlendMode::Lighten,BlendMode::Difference,BlendMode::Exclusion];
        for mode in modes {
            doc.layers[1].blend=mode;
            let (buffer,info)=renderer.composite(&doc,64,"auto").expect("Render the actual native backend");
            assert_eq!(info["backend"],"gpu","GPU qualification requires a real graphics API adapter; CPU fallback is not a passing GPU result: {info}");
            assert_eq!(info["precision"],"f32");assert_eq!(info["initializations"],1);
            eprintln!("GPU adapter qualification: {info}");
            let alpha=f64::from(source[3])*f64::from(doc.layers[1].opacity);
            for index in 0..3 {
                let b=f64::from(base[index]);let s=f64::from(source[index]);
                let blend=match mode {
                    BlendMode::Normal=>s,BlendMode::Multiply=>b*s,BlendMode::Screen=>b+s-b*s,
                    BlendMode::Overlay=>if b<=0.5 {2.0*b*s} else {1.0-2.0*(1.0-b)*(1.0-s)},
                    BlendMode::Darken=>b.min(s),BlendMode::Lighten=>b.max(s),BlendMode::Difference=>(b-s).abs(),
                    BlendMode::Exclusion=>b+s-2.0*b*s,_=>unreachable!()
                };
                let expected=b*(1.0-alpha)+blend*alpha;
                assert!((f64::from(buffer.px[0][index])-expected).abs()<2e-6,"{mode:?} channel {index}: {:?} vs {expected}",buffer.px[0]);
            }
        }
        let mut large=Document::new("GPU proxy ownership",Size::new(6001,4001),ColorMode::Rgb,SampleType::F32);
        let mut fill=Layer::new("Signed HDR fill",photocraft_doc::LayerContent::Fill(photocraft_doc::Fill::Solid(Color::rgb(2.0,-0.25,0.5))));
        fill.opacity=0.5;large.layers.push(fill);
        for side in [96,128,96] {
            let expected=photocraft_compose::thumbnail_buffer(&large,side);
            let (actual,info)=renderer.composite(&large,side,"auto").expect("Render the large preview on the actual GPU");
            assert_eq!(info["backend"],"gpu","A CPU fallback does not qualify GPU proxy rendering");
            assert!(info["proxyScale"].as_u64().unwrap()>1);
            assert_eq!(info["initializations"],1,"Reuse one device across proxy changes");
            assert_eq!(actual.rect,expected.rect);
            for (a,b) in actual.px.iter().zip(&expected.px) {for i in 0..4 {assert!((a[i]-b[i]).abs()<1e-5,"Preserve proxy HDR/alpha across cache scale changes: {a:?} vs {b:?}");}}
        }
        doc.layers[1].blend=BlendMode::Normal;
        let hdr=[70000.125_f32,-0.1234567,0.5001001,1.0];
        doc.layers[1].opacity=1.0;let bounds=doc.bounds();
        doc.layers[1].surface_mut().expect("Keep the source raster").fill_rect(bounds,&hdr);
        let (buffer,info)=renderer.composite(&doc,64,"auto").expect("Render HDR through the same GPU context");
        assert_eq!(info["backend"],"gpu");assert_eq!(info["initializations"],1);
        for index in 0..4 { assert!((buffer.px[0][index]-hdr[index]).abs()<1e-6,"Retain HDR source precision: {:?}",buffer.px[0]); }
        let mut mask=photocraft_doc::LayerMask::reveal_all();
        mask.surface=Surface::with_default(photocraft_color::PixelFormat { sample:SampleType::U16, ..photocraft_color::PixelFormat::GRAY8 },&[1.0]);
        mask.surface.fill_rect(bounds,&[32769.0/65535.0]);
        let coverage=f64::from(mask.surface.read_region(Rect::new(0,0,1,1))[0]);
        doc.layers[1].mask=Some(mask);
        let (masked,info)=renderer.composite(&doc,64,"auto").expect("Render high-depth mask coverage through the same GPU context");
        assert_eq!(info["backend"],"gpu");assert_eq!(info["initializations"],1);
        for index in 0..3 {
            let expected=f64::from(base[index])*(1.0-coverage)+f64::from(hdr[index])*coverage;
            let tolerance=if index==0 {0.003} else {2e-6};
            assert!((f64::from(masked.px[0][index])-expected).abs()<tolerance,"Retain U16 mask low bits: {:?} vs {expected}",masked.px[0]);
        }
    }

    fn mip_document(bounds:Rect)->Document{
        let mut doc=Document::new("GPU LOD source",Size::new(bounds.width(),bounds.height()),ColorMode::Rgb,SampleType::F32);
        let mut surface=Surface::new(photocraft_color::PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));
        let mut data=Vec::new();
        for y in 0..bounds.height(){for x in 0..bounds.width(){data.extend_from_slice(&[x.rem_euclid(17) as f32/8.0-0.25,y.rem_euclid(11) as f32/5.0,if(x+y)%2==0{8.0}else{0.125},((x+3*y)%7) as f32/6.0]);}}
        surface.write_region(bounds,&data);
        let layer=Layer::new("Neighbor tiles",photocraft_doc::LayerContent::Raster(surface));
        if bounds.x0!=0||bounds.y0!=0{let mut group=Layer::group("Negative source",vec![layer]);if let photocraft_doc::LayerContent::Group(g)=&mut group.content{let mut board=photocraft_doc::Artboard::new(bounds);board.background=photocraft_doc::ArtboardBackground::Transparent;g.artboard=Some(board);}doc.layers.push(group);}else{doc.layers.push(layer);}
        doc
    }
    fn mip_reference(doc:&Document,side:u32)->Buffer{
        let bounds=doc.bounds();let(w,h)=photocraft_compose::thumbnail_size(doc,side);let full=photocraft_compose::render(doc,bounds);
        let mut output=Buffer::transparent(Rect::new(0,0,w as i32,h as i32));reduce_band(&mut output,bounds,bounds,&full.px);
        for pixel in &mut output.px{if pixel[3]>0.0{for c in 0..3{pixel[c]/=pixel[3];}}}output
    }
    fn assert_mip_reference(actual:&Buffer,expected:&Buffer){
        assert_eq!(actual.rect,expected.rect);for(index,(a,b))in actual.px.iter().zip(&expected.px).enumerate(){for c in 0..4{assert!((a[c]-b[c]).abs()<8e-5,"Keep exact premultiplied GPU LOD area at pixel{index} channel{c}: {a:?} vs {b:?}");}}
    }
    #[test]
    fn actual_gpu_mip_snapshot_releases_obsolete_tiles_on_mutation_close_and_replacement(){
        let mut renderer=Renderer::default();
        let mut doc=mip_document(Rect::new(0,0,515,259));
        let tile=std::sync::Arc::downgrade(doc.layers[0].surface().unwrap().tiles().next().unwrap().1);
        let(_,info)=renderer.composite(&doc,63,"auto").unwrap();assert_eq!(info["backend"],"gpu","Require actual GPU ownership proof: {info}");
        assert_eq!(info["mipSnapshotCount"],1);assert_eq!(info["mipSnapshotTileReferences"],6);assert_eq!(info["mipSnapshotReferencedTileBytes"],6*256*256*16);
        renderer.synchronize_documents(&[&doc]);assert!(renderer.mips.as_ref().unwrap().resident_bytes()>0);
        doc.layers[0].surface_mut().unwrap().fill_rect(Rect::new(0,0,515,259),&[0.2,0.4,0.6,0.8]);
        assert!(tile.upgrade().is_some(),"The old snapshot holds the old tile until command reconciliation");
        renderer.synchronize_documents(&[&doc]);
        assert!(tile.upgrade().is_none(),"Release obsolete source tile pins before replying to the mutation");
        assert_eq!(renderer.mips.as_ref().unwrap().snapshot_id(),None);assert_eq!(renderer.mips.as_ref().unwrap().resident_bytes(),0);
        let tile=std::sync::Arc::downgrade(doc.layers[0].surface().unwrap().tiles().next().unwrap().1);
        let(_,info)=renderer.composite(&doc,63,"auto").unwrap();assert_eq!(info["backend"],"gpu");
        drop(doc);assert!(tile.upgrade().is_some());
        renderer.synchronize_documents(&[]);
        assert!(tile.upgrade().is_none(),"Normal doc.close releases compositor and mip snapshot source pins");
        assert_eq!(renderer.mips.as_ref().unwrap().snapshot_id(),None);assert_eq!(renderer.mips.as_ref().unwrap().resident_bytes(),0);
        let replacement=mip_document(Rect::new(0,0,258,129));
        let(_,info)=renderer.composite(&replacement,31,"auto").unwrap();assert_eq!(info["backend"],"gpu");assert_eq!(info["mipSnapshotCount"],1);
        renderer.synchronize_documents(&[]);
        assert_eq!(renderer.mips.as_ref().unwrap().snapshot_id(),None);
        if let State::Ready(_,comp)=&renderer.state{assert_eq!(comp.resident_bytes(),0);assert_eq!(comp.composite_cache_bytes(),0);}
    }
    #[test]
    fn actual_gpu_mips_preserve_area_seams_revision_eviction_and_device_loss(){
        let mut renderer=Renderer::default();let mut doc=mip_document(Rect::new(0,0,515,259));let original=doc.clone();let side=63;
        let(first,info)=renderer.composite(&doc,side,"auto").expect("Run the actual admitted GPU mip path");
        assert_eq!(info["backend"],"gpu","A CPU fallback does not verify GPU mip generation: {info}");
        assert_eq!(info["proxyScale"],1,"Raster minification must not use the CPU proxy");
        assert_eq!(info["compositedWidth"],515);assert!(info["mipLevelsGenerated"].as_u64().unwrap()>0);
        assert!(info["gpuLodSamples"].as_u64().unwrap()>0,"Read the actual shader's explicit-LOD counter");
        assert!(info["mipCacheBytes"].as_u64().unwrap()<=CACHE_BYTES);
        eprintln!("Actual GPU mip adapter and work: {info}");assert_mip_reference(&first,&mip_reference(&doc,side));assert_eq!(doc.layers,original.layers);
        let(warm,warm_info)=renderer.composite(&doc,side,"auto").expect("Reuse exact unchanged GPU mip chunks");
        assert_eq!(warm_info["backend"],"gpu");assert_eq!(warm_info["mipLevelsGenerated"],0);assert!(warm_info["mipCacheHits"].as_u64().unwrap()>0);assert!(warm_info["gpuLodSamples"].as_u64().unwrap()>0);assert_mip_reference(&warm,&first);
        doc.layers[0].surface_mut().expect("Keep the original raster").fill_rect(Rect::new(255,255,258,258),&[3.25,-0.5,7.5,0.35]);
        let(changed,changed_info)=renderer.composite(&doc,side,"auto").expect("Invalidate source and neighboring tile seams");
        assert_eq!(changed_info["backend"],"gpu");assert!(changed_info["mipInvalidations"].as_u64().unwrap()>0);assert!(changed_info["mipLevelsGenerated"].as_u64().unwrap()>0);assert_mip_reference(&changed,&mip_reference(&doc,side));assert_ne!(first.px,changed.px);
        renderer.mips.as_mut().expect("Keep the same device's sampler").set_budget(2<<20);
        let(evicted,evicted_info)=renderer.composite(&doc,side,"auto").expect("Evict bounded mip textures and still sample correctly");assert_eq!(evicted_info["backend"],"gpu");assert!(evicted_info["mipEvictions"].as_u64().unwrap()>0);assert!(evicted_info["mipCacheBytes"].as_u64().unwrap()<=2<<20);assert_mip_reference(&evicted,&mip_reference(&doc,side));
        let negative=mip_document(Rect::new(-7,-5,508,254));let(negative_out,negative_info)=renderer.composite(&negative,side,"auto").expect("Keep global fractional coverage at negative origins");assert_eq!(negative_info["backend"],"gpu");assert_mip_reference(&negative_out,&mip_reference(&negative,side));
        if let State::Ready(context,_)=&renderer.state{context.device().destroy();let _=context.health().poll(context.device());}
        let(fallback,fallback_info)=renderer.composite(&negative,side,"auto").expect("Keep CPU fallback after owned device destruction");assert_eq!(fallback_info["backend"],"cpu");assert!(fallback_info["fallback"].as_str().unwrap().contains("lost"));assert_eq!(renderer.mips.as_ref().unwrap().resident_bytes(),0);
        assert_eq!(fallback.px,photocraft_compose::thumbnail_buffer(&negative,side).px);
        renderer.composite(&negative,side,"cpu").expect("Explicit CPU choice releases all GPU resources");assert!(renderer.mips.is_none());
    }

}
