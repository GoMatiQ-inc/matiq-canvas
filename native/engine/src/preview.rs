use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, Format, Image};
use photocraft_color::{ColorMode, SampleType};
use photocraft_cms::Builtin;
use serde_json::{Value, json};

/// Display conversion is performed on float samples before the PNG quantizes them.
/// The first qualified image path uses sRGB; unsupported profiles fail rather than mislabel pixels.
pub fn render(engine: &Headless, params: &Value, renderer: &mut crate::gpu::Renderer) -> Result<Value, String> {
    let side = params.get("maxSide").and_then(Value::as_u64).unwrap_or(2048);
    if !(1..=4096).contains(&side) { return Err("Choose a native preview side from 1 to 4096 pixels.".into()); }
    let active = engine.session.active().ok_or("Open an image before rendering.")?;
    let doc = &active.doc;
    if doc.mode != ColorMode::Rgb { return Err("Convert the image to the qualified sRGB working space before previewing.".into()); }
    let srgb = Builtin::Srgb.profile().to_bytes();
    if doc.icc_profile.as_ref().is_some_and(|profile| profile.as_slice() != srgb.as_slice()) {
        return Err("Convert the image to sRGB before previewing; this profile path is not qualified.".into());
    }
    let mode = match params.get("mode") { Some(value) => value.as_str().ok_or("Choose Auto or CPU only in Canvas Rendering settings.")?, None => "cpu" };
    let (mut buffer, rendering) = renderer.composite(doc, side as u32, mode)?;
    if doc.depth == SampleType::F32 {
        for pixel in &mut buffer.px {
            for value in &mut pixel[..3] { *value = photocraft_color::convert::linear_to_srgb(value.max(0.0)); }
        }
    }
    let image = buffer.to_rgba8();
    let encoded = Image::from_u8(image.width, image.height, ChannelLayout::Rgba, image.pixels)
        .map_err(|error| error.to_string())?.with_icc(Some(srgb.to_vec()));
    let png = photocraft_codecs::encode(&encoded, Format::Png, &Default::default()).map_err(|error| error.to_string())?;
    Ok(json!({"mime":"image/png", "width":image.width,"height":image.height,"profile":"sRGB","rendering":rendering,"base64":base64::engine::general_purpose::STANDARD.encode(png)}))
}


pub fn layer_states(engine: &Headless) -> Result<Value, String> {
    let active = engine.session.active().ok_or("Open an image before inspecting layer locks.")?;
    Ok(json!(active.doc.walk().into_iter().map(|(_, _, layer)| {
        let effective = active.doc.effective_locks(layer.id);
        let bounds = photocraft_engine::transform_cmds::transform_bounds(&active.doc, layer);
        json!({"id":layer.id.0, "bounds":[bounds.x0,bounds.y0,bounds.x1,bounds.y1], "locked":layer.locks.all, "positionLocked":effective.all || effective.position, "pixelsLocked":effective.all || effective.pixels, "mask":layer.mask.as_ref().map(|mask| json!({"enabled":mask.enabled,"linked":mask.linked}))})
    }).collect::<Vec<_>>()))
}
