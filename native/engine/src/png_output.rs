//! Full-size display PNG output; only bounded bands cross the compositor/encoder boundary.
use photocraft_automation::Headless;
use photocraft_codecs::{ChannelLayout, EncodeOptions, Image, PngRows};
use photocraft_color::ColorMode;
use serde_json::{Value, json};
use std::{io, path::Path, time::{Duration, Instant}};

pub fn save(engine: &Headless, _root: &Path, params: &Value) -> Result<Value, String> {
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
    let deadline = Instant::now() + Duration::from_secs(110);
    engine.write_render_stream(Path::new(path), &mut |writer| {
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

#[cfg(all(test,unix))]
mod persistent_output_tests{
 use super::*;
 use photocraft_automation::AuthorizedWorkspace;
 use std::{fs,os::unix::fs::PermissionsExt,panic::{catch_unwind,AssertUnwindSafe},sync::Arc};
 #[test]
 fn rendered_stream_keeps_actual_failed_temp_cleanup_in_the_open_engine(){
  let root=std::env::temp_dir().join(format!("canvas-render-stream-owner-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir(&root).unwrap();
  let outcome=catch_unwind(AssertUnwindSafe(||{
   let mut engine=Headless::with_workspace(AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap());
   engine.session.add_document(photocraft_doc::Document::new("Preserve main",photocraft_doc::Size::new(7,5),ColorMode::Rgb,photocraft_color::SampleType::U8),None);
   let original=engine.session.active().unwrap().doc.clone();
   let error=engine.write_render_stream(&root.join("preview.png"),&mut|writer|{
    use std::io::Write;
    writer.write_all(b"Partial owned output")?;
    fs::set_permissions(&root,fs::Permissions::from_mode(0o500))?;
    Err(io::Error::other("Synthetic encoder failure after opening its exact output"))
   }).unwrap_err();
   assert!(engine.workspace_cleanup_pending(),"Run this actual unlink-fault proof as an unprivileged user; retain cleanup in the persistent workspace: {error}");
   assert!(engine.retry_workspace_cleanup().is_err());
   assert!(!root.join("preview.png").exists());assert_eq!(fs::read_dir(&root).unwrap().count(),1);
   fs::set_permissions(&root,fs::Permissions::from_mode(0o700)).unwrap();
   engine.retry_workspace_cleanup().unwrap();assert!(!engine.workspace_cleanup_pending());assert!(fs::read_dir(&root).unwrap().next().is_none());
   assert!(Arc::ptr_eq(&original,&engine.session.active().unwrap().doc));
   assert!(engine.write_render_stream(&root.parent().unwrap().join("outside-render.png"),&mut|writer|writer.write_all(b"deny")).is_err());
  }));
  fs::set_permissions(&root,fs::Permissions::from_mode(0o700)).unwrap();fs::remove_dir_all(&root).unwrap();assert!(!root.exists());
  if let Err(error)=outcome{std::panic::resume_unwind(error);}
 }
}
