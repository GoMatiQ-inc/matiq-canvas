//! Read-only, exact-pixel image fields from export-owned frozen linear RGB sources.
use base64::Engine as _;
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, EncodeOptions, Image, PngRows};
use photocraft_color::{ColorMode, SampleType};
use serde_json::{Value, json};
use std::{io::{self, Write}, time::{Duration, Instant}};

const MAX_BYTES: usize = 24 * 1024 * 1024;
struct BoundedPng { bytes: Vec<u8>, limit: usize }
impl Write for BoundedPng {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.limit.saturating_sub(self.bytes.len()) {
            return Err(io::Error::other("Keep sampled image fields within the remaining encoded PNG budget; split the page or choose PNG."));
        }
        self.bytes.extend_from_slice(bytes); Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}

pub(crate) fn encoded(engine: &Headless, params: &Value) -> Result<(Value,Vec<u8>), String> {
    if !params.is_object() || params.as_object().unwrap().keys().any(|key| key != "maxBytes") {
        return Err("Request only the remaining PNG byte budget for the current frozen image source.".into());
    }
    let limit = params.get("maxBytes").map(|v| v.as_u64().filter(|n| *n > 0 && *n <= MAX_BYTES as u64).map(|n| n as usize).ok_or("Keep the image-field PNG byte budget between one byte and 24 MiB."))
        .transpose()?.unwrap_or(MAX_BYTES);
    let doc = &engine.session.active().ok_or("Open the owned frozen image source before sampling.")?.doc;
    let bounds = doc.bounds();
    let (width, height) = (bounds.width(), bounds.height());
    if bounds.x0 != 0 || bounds.y0 != 0 || width != doc.size.width || height != doc.size.height ||
        width == 0 || height == 0 || width > 4096 || height > 4096 || u64::from(width) * u64::from(height) > 16_000_000 {
        return Err("Sample a canonical full image source within 4096 pixels per side and 16 MP; preserve the original and choose PNG for other frames.".into());
    }
    let srgb = photocraft_cms::Builtin::Srgb.profile().to_bytes();
    if doc.mode != ColorMode::Rgb || doc.depth != SampleType::F32 || doc.icc_profile.as_ref().is_none_or(|p| p.as_slice() != srgb.as_slice()) {
        return Err("Freeze the owned image source as explicit linear float sRGB before sampling.".into());
    }
    crate::lens_depth::validate(engine)?;
    let display = crate::preview::DisplayRgb::new(doc)?;
    let mut output = BoundedPng { bytes: Vec::new(), limit };
    let first = Image::from_u8(width, 1, ChannelLayout::Rgba, vec![0; width as usize * 4])
        .map_err(|e| e.to_string())?.with_icc(Some(srgb.to_vec()));
    let mut png = PngRows::new(&mut output, &first, height, &EncodeOptions::default()).map_err(|e| e.to_string())?;
    let (mut min, mut max) = ([1f32; 4], [0f32; 4]);
    let deadline = Instant::now() + Duration::from_secs(110);
    photocraft_compose::render_bands(doc, bounds, 1, |mut band| -> Result<(), String> {
        if Instant::now() >= deadline { return Err("Image-field sampling exceeded its bounded runtime; preserve the source and choose PNG.".into()); }
        if band.rect.width() != width || band.rect.height() > 256 || band.px.len() > 4096 * 256 {
            return Err("Image-field sampling exceeded its bounded tile-row allocation.".into());
        }
        for pixel in &band.px { for c in 0..4 {
            let value = pixel[c];
            if !value.is_finite() || !(0.0..=1.0).contains(&value) {
                return Err("Keep HDR, negative or nonfinite image samples in native PNG; normalized SVG fields must preserve their original range before encoding.".into());
            }
            min[c] = min[c].min(value); max[c] = max[c].max(value);
        }}
        display.apply(&mut band);
        let rgba = band.to_rgba8();
        let image = Image::from_u8(rgba.width, rgba.height, ChannelLayout::Rgba, rgba.pixels).map_err(|e| e.to_string())?;
        png.push(&image).map_err(|e| e.to_string())
    })?;
    png.finish().map_err(|e| e.to_string())?;
    Ok((json!({"x":0,"y":0,"width":width,"height":height,"mime":"image/png","profile":"sRGB","normalized":true,
        "normalizedRange":{"min":min,"max":max}}),output.bytes))
}

pub fn sample(engine:&Headless,params:&Value)->Result<Value,String>{
 let (mut metadata,bytes)=encoded(engine,params)?;metadata["base64"]=json!(base64::engine::general_purpose::STANDARD.encode(bytes));Ok(metadata)
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{Document, Layer, LayerContent, PixelFormat, Size};
    use photocraft_geom::Rect;
    use photocraft_raster::Surface;
    fn engine(pixel: [f32;4]) -> Headless {
        let mut engine = Headless::new();
        let mut doc = Document::new("Owned field", Size::new(2,2), ColorMode::Rgb, SampleType::F32);
        doc.icc_profile = Some(photocraft_cms::Builtin::Srgb.profile().to_bytes());
        let mut surface = Surface::new(PixelFormat::new(ColorMode::Rgb,SampleType::F32,true));
        surface.fill_rect(Rect::new(0,0,2,2), &pixel);
        doc.layers.push(Layer::new("Field",LayerContent::Raster(surface)));
        engine.session.add_document(doc,None); engine
    }
    #[test]
    fn normalized_field_is_read_only_and_reports_original_linear_range() {
        let engine = engine([0.25,0.5,0.75,0.5]);
        let before = engine.session.active().unwrap().doc.clone();
        let out = sample(&engine,&json!({})).unwrap();
        assert_eq!(out["normalizedRange"]["min"], json!([0.25,0.5,0.75,0.5]));
        assert_eq!(out["normalizedRange"]["max"], json!([0.25,0.5,0.75,0.5]));
        assert_eq!(out["width"],2); assert_eq!(out["height"],2);
        assert_eq!(engine.session.active().unwrap().doc.layers[0].id, before.layers[0].id);
        assert_eq!(engine.session.active().unwrap().doc.layers.len(), before.layers.len());
    }
    #[test]
    fn rejects_hdr_negative_and_nonfinite_before_display_clamping() {
        for value in [1.01,-0.01,f32::NAN,f32::INFINITY] {
            assert!(sample(&engine([value,0.5,0.75,1.]),&json!({})).is_err(),"Preserve out-of-range source {value}");
        }
    }
    #[test]
    fn bounded_png_writer_and_request_refuse_overflow() {
        let engine=engine([0.2,0.4,0.6,1.]);
        assert!(sample(&engine,&json!({"maxBytes":1})).is_err());
        assert!(sample(&engine,&json!({"maxBytes":0})).is_err());
        assert!(sample(&engine,&json!({"path":"/tmp/not-authorized"})).is_err());
    }
}
