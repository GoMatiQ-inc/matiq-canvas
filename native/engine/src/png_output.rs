//! Full-size display PNG output; only bounded bands cross the compositor/encoder boundary.
use photocraft_automation::{AuthorizedWorkspace, Headless};
use photocraft_codecs::{ChannelLayout, EncodeOptions, Image, PngRows};
use photocraft_color::ColorMode;
use serde_json::{Value, json};
use std::{io, path::Path, time::{Duration, Instant}};

pub fn save(engine: &Headless, root: &Path, params: &Value) -> Result<Value, String> {
    if !params.is_object() || params.as_object().unwrap().keys().any(|key| key != "path") {
        return Err("Choose only the owned temporary PNG output path.".into());
    }
    let path = params["path"].as_str().filter(|p| !p.is_empty()).ok_or("Choose the owned temporary PNG output path.")?;
    let active = engine.session.active().ok_or("Open the retained checkpoint before PNG export.")?;
    let doc = &active.doc;
    let bounds = doc.bounds();
    let (width, height) = (bounds.width(), bounds.height());
    if width == 0 || height == 0 || width > 12_000 || height > 12_000 || u64::from(width) * u64::from(height) > 24_000_000 {
        return Err("Export a display PNG within 24 megapixels and 12000 pixels per side.".into());
    }
    if doc.mode != ColorMode::Rgb { return Err("Convert the image to an RGB working space before PNG export.".into()); }
    crate::lens_depth::validate(engine)?;
    let display = crate::preview::DisplayRgb::new(doc)?;
    let workspace = AuthorizedWorkspace::new(Some(root), Some(root)).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(110);
    workspace.write_stream(path, &mut |writer| {
        let run = || -> Result<(), String> {
            let first = Image::from_u8(width, 1, ChannelLayout::Rgba, vec![0; width as usize * 4])
                .map_err(|e| e.to_string())?.with_icc(Some(photocraft_cms::Builtin::Srgb.profile().to_bytes().to_vec()));
            let mut png = PngRows::new(writer, &first, height, &EncodeOptions::default()).map_err(|e| e.to_string())?;
            // Pinned bands retain prepared patterns/masks; one tile row is at most 256 rows.
            photocraft_compose::render_bands(doc, bounds, 1, |mut band| -> Result<(), String> {
                if Instant::now() >= deadline { return Err("PNG export exceeded its bounded runtime. Preserve the checkpoint and retry a smaller output.".into()); }
                if band.rect.width() != width || band.rect.height() > 256 || band.px.len() > 12_000 * 256 {
                    return Err("PNG compositing exceeded its bounded tile-row allocation. Preserve the checkpoint.".into());
                }
                display.apply(&mut band);
                let rgba = band.to_rgba8();
                let image = Image::from_u8(rgba.width, rgba.height, ChannelLayout::Rgba, rgba.pixels).map_err(|e| e.to_string())?;
                png.push(&image).map_err(|e| e.to_string())
            })?;
            png.finish().map_err(|e| e.to_string())
        };
        run().map_err(io::Error::other)
    }).map_err(|e| e.to_string())?;
    Ok(json!({"width":width,"height":height,"profile":"sRGB","depth":8,"warnings":[]}))
}
