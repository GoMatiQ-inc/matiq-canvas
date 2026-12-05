use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, Format, Image};
use serde_json::{Value, json};

/// Alpha coverage is a scalar, so preview it without image-profile or gamma conversion.
pub fn preview(engine: &Headless, params: &Value) -> Result<Value, String> {
    let index = params.get("channel").and_then(Value::as_u64).and_then(|i| usize::try_from(i).ok())
        .ok_or("Choose a retained alpha channel index.")?;
    let active = engine.session.active().ok_or("Open a photo before viewing its alpha channels.")?;
    let doc = &active.doc;
    let channel = doc.channels.get(index).ok_or("Choose an existing alpha channel.")?;
    let bounds = doc.bounds();
    let width = bounds.width();
    let height = bounds.height();
    if width == 0 || height == 0 || width > 4096 || height > 4096 || u64::from(width) * u64::from(height) > 16_000_000 {
        return Err("Use alpha previews up to 4096 pixels per side and 16 megapixels.".into());
    }
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let mut coverage = pixels.clone();
    for y in 0..height { for x in 0..width {
        let value = channel.surface.sample_channel(bounds.x0 + x as i32, bounds.y0 + y as i32, 0);
        if !value.is_finite() { return Err("Restore finite alpha coverage before previewing this channel.".into()); }
        let byte = (value.clamp(0.0, 1.0) * 255.0).round() as u8;
        let i = ((y * width + x) * 4) as usize;
        pixels[i..i + 4].copy_from_slice(&[byte, byte, byte, 255]);
        coverage[i..i + 4].copy_from_slice(&[255, 255, 255, byte]);
    }}
    let encode = |data| -> Result<String, String> {
        let image = Image::from_u8(width, height, ChannelLayout::Rgba, data).map_err(|e| e.to_string())?;
        let bytes = photocraft_codecs::encode(&image, Format::Png, &Default::default()).map_err(|e| e.to_string())?;
        Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
    };
    Ok(json!({"width":width,"height":height,"mime":"image/png","base64":encode(pixels)?,
        "coverage":format!("data:image/png;base64,{}", encode(coverage)?)}))
}
