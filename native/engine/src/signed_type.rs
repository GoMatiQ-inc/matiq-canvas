//! Signed float Type coverage must retain source values and source-over symmetry.
use photocraft_automation::Headless;
use photocraft_doc::{Document,Size,ColorMode,SampleType,LayerContent,Layer,PixelFormat};
use photocraft_geom::Rect;
use photocraft_raster::Surface;
use serde_json::json;

fn scene(sign:f32,background_alpha:f32,gradient:bool)->Headless {
    let mut engine=Headless::new();
    let mut doc=Document::new("Signed text",Size::new(160,60),ColorMode::Rgb,SampleType::F32);
    if background_alpha>0. {
        let mut surface=Surface::new(PixelFormat::RGBA32F);surface.fill_rect(Rect::new(0,0,160,60),&[sign*0.15,sign*0.3,sign*0.5,background_alpha]);
        doc.layers.push(Layer::new("Backdrop",LayerContent::Raster(surface)));
    }
    engine.session.add_document(doc,None);
    let result=engine.command_run("type.create",json!({"text":"Signed type","font":"Inter","size":24,"box":[0,0,160,60],"color":[sign*1.4,sign*0.2,sign*0.1,0.6],"underline":true})).unwrap();
    if gradient {
        let color=|r:f32,g:f32,b:f32|json!({"mode":"Rgb","c":[sign*r,sign*g,sign*b,0.],"alpha":1.});
        engine.command_run("type.setStyle",json!({"layer":result["layer"],"gradient":{"Gradient":{"stops":[[0.,color(1.4,0.2,0.1)],[1.,color(0.2,1.2,0.6)]],"angle":0.,"scale":1.,"style":"Linear","reverse":false,"opacity_stops":[],"midpoints":[],"offset":[0.,0.],"dither":false,"align":true}}})).unwrap();
    }
    engine
}

#[test]
fn signed_type_over_transparency_keeps_native_cache_color_and_alpha() {
    for gradient in [false,true] {
        let engine=scene(-1.,0.,gradient);let doc=&engine.session.active().unwrap().doc;
        let LayerContent::Text(text)=&doc.layers.last().unwrap().content else {panic!()};
        let area=Rect::new(0,0,160,60);let cached=text.cache.as_ref().unwrap().read_region(area);
        let composed=photocraft_compose::render(doc,area);
        let mut visible=0;
        for (cache,composite) in cached.chunks_exact(4).zip(&composed.px) {
            if cache[3]<=1e-5 {continue;}
            visible+=1;
            for channel in 0..4 {assert!((cache[channel]-composite[channel]).abs()<2e-5,"Retain signed Type channel {channel}: cache={cache:?}, composite={composite:?}, gradient={gradient}");}
        }
        assert!(visible>100);
    }
}

#[test]
fn signed_float_text_source_over_is_odd_symmetric_for_solid_and_gradient() {
    for alpha in [0.,0.4,1.] {for gradient in [false,true] {
        let positive=scene(1.,alpha,gradient);let negative=scene(-1.,alpha,gradient);
        let area=Rect::new(0,0,160,60);
        let a=photocraft_compose::render(&positive.session.active().unwrap().doc,area);
        let b=photocraft_compose::render(&negative.session.active().unwrap().doc,area);
        for (a,b)in a.px.iter().zip(&b.px) {
            assert_eq!(a[3],b[3]);
            for channel in 0..3 {assert!((a[channel]+b[channel]).abs()<2e-5,"Preserve signed source-over symmetry at backdrop alpha {alpha}, gradient={gradient}: positive={a:?}, negative={b:?}");}
        }
    }}
}

#[test]
fn integer_text_oracle_and_nonnegative_hdr_neighbors_are_unchanged() {
    use photocraft_compose::psblend;
    use photocraft_color::blend::BlendMode;
    for hdr in [false,true] {
        let pixel=psblend::with_hdr(hdr,||psblend::composite_gamma(BlendMode::Normal,[129./255.,129./255.,129./255.,1.],[0.,0.2,0.6,0.686],1.,psblend::TEXT_GAMMA));
        for (value,expected)in pixel[..3].iter().zip([57.,80.,146.]) {assert!((value*255.-expected).abs()<1.,"Retain the existing measured text-coverage neighbor: {pixel:?}");}
    }
    for mode in [BlendMode::Normal,BlendMode::Multiply] {
        for gamma in [1.,1.45,2.2] {for opacity in [0.1,0.7,1.] {
            let sample=||psblend::composite_gamma(mode,[0.2,1.1,0.7,0.6],[1.4,0.1,0.9,0.35],opacity,gamma);
            let integer=psblend::with_hdr(false,sample);let float=psblend::with_hdr(true,sample);
            assert_eq!(integer.map(f32::to_bits),float.map(f32::to_bits),"Nonnegative colors keep identical bits in HDR and integer curve paths");
        }}
    }
    let legacy=psblend::with_hdr(false,||psblend::composite_gamma(BlendMode::Normal,[0.;4],[-1.4,-0.2,-0.1,0.6],1.,psblend::TEXT_GAMMA));
    assert_eq!(legacy,[0.,0.,0.,0.6]);
}

#[test]
fn signed_text_gpu_shader_parses_and_validates_without_creating_a_device() {
    let source=include_str!("../../../vendor/photocraft-gpu/src/compose.wgsl");
    let module=wgpu::naga::front::wgsl::parse_str(source).unwrap_or_else(|error|panic!("{}",error.emit_to_string(source)));
    wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(),wgpu::naga::valid::Capabilities::all()).validate(&module).unwrap_or_else(|error|panic!("{}",error.emit_to_string(source)));
}
