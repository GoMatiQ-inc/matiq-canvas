//! Canvas-owned stdio entry point over the attributed PhotoCraft headless engine.
//! No GUI, TCP listener, MCP service or ambient filesystem authority is started.
mod owned_scratch;
mod owned_placement;
#[cfg(test)]
mod gradient_geometry;
#[cfg(test)]
mod signed_type;
mod type_paint;
mod contour;
mod smart_objects;
mod lens_depth;
mod source_cache;
mod owned_documents;
mod design_paint;
mod design_shadow;
mod design_hits;
mod glyph_paints;
mod design_filters;
mod image_field;
mod inpainting;
mod preview;
mod preview_transport;
mod png_output;
mod raster_output;
mod retained_source;
mod brush_assets;
mod color_profiles;
mod gpu;
mod channels;
mod coverage;
mod fonts;
mod patterns;
mod pattern_catalog;
mod history;
mod retouch;
mod saved_paths;
mod painting;
mod puppet_psd;
mod importing;
mod import_admission;
mod tiff_paths;
mod models;
use photocraft_automation::{AuthorizedWorkspace, Headless, budgets, rpc, security};
use serde_json::{Value, json};
use std::{env, io::{self, Write}, path::Path, sync::Mutex};

#[cfg(test)] mod generated_source_tests;
#[cfg(any(unix,windows))]
mod generated_sources;
mod process_birth;
#[cfg(any(unix,windows))]
mod retained_load;
#[cfg(not(any(unix,windows)))]
mod retained_load{
 pub fn request(_engine:&mut photocraft_automation::Headless,_root:&std::path::Path,_params:&serde_json::Value)->Result<serde_json::Value,String>{
  Err("Use the existing checked cold-open path until this platform has qualified deferred source ownership.".into())
 }
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    photocraft_engine::malloc_tuning::apply();
    let mut args = env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new("--data-root")) {
        return Err("Start the Canvas engine with its explicit --data-root directory.".into());
    }
    let root = args.next().ok_or("The Canvas engine needs a local data directory.")?;
    if args.next().is_some() {
        return Err("The Canvas engine accepts only --data-root; network listeners are unavailable.".into());
    }
    let root = Path::new(&root);
    let workspace = AuthorizedWorkspace::new(Some(root), Some(root))?;
    let engine = Mutex::new(Headless::with_workspace(workspace));
    owned_scratch::record_startup()?;
    let mut renderer = gpu::Renderer::default();
    let mut source_cache = source_cache::SourceCache::default();
    let mut display_preview = preview_transport::PreviewTransport::default();
    let mut input = io::stdin().lock(); let mut output = io::stdout().lock(); let mut line = String::new();
    loop {
        match security::read_bounded_line(&mut input, &mut line)? {
            security::LineRead::Eof => return Ok(()),
            security::LineRead::TooLong => return Err("A native command exceeded the bounded input limit.".into()),
            security::LineRead::Line if line.trim().is_empty() => continue,
            security::LineRead::Line => {},
        }
        let request: Option<Value> = serde_json::from_str(&line).ok();
        if let Some(request)=request.as_ref(){owned_scratch::note_request(request);}
        let scratch_error=request.as_ref().and_then(|r|owned_scratch::guard(r).err());
        let mut response = if let Some(error)=scratch_error{json!({"id":request.as_ref().map(|r|r["id"].clone()),"ok":false,"error":error})}else if request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.closeOwnedDocument") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.activateOwnedDocument") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.sourceCache") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.processBirth") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.planGeneratedSources") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.prepareGeneratedSources") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.beginPreview") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.previewChunk") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.finishPreview") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.recoverWorkspaceCleanup") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.sampleColor") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.smartObjectAction") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.lensDepth") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.createLensDepth") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.lensScopeInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.captureLensDepth") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.lensDepthInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.updateLensDepth") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.contourCurve") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.rawCurve") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.typeFaceCheck") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designLinearText") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.rgbWorkingProfile") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.rgbSwatches") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.convertRgbProfile") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.preserveTiffPaths") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.saveDisplayPng") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.saveRasterOutput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.saveImageField") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.openRetainedSource") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.openRetainedSourceDeferred") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.syncOwnedSourceStage") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.configureOwnedScratch") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.ownedScratchStatus") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.importBrushTip") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.mergeGlyphPaints") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designImageField") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designImageFilters") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designPathInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designFlowPath") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designGlyphFills") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designGlyphStrokes") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designStroke") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designStrokeContours") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designPattern") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designTextOutlines") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designTextInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designHitRegions") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designClipMask") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designShadow") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designClip") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designGradient") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.inpaintInput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.inpaintOutput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.modelInput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.modelOutput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.placeOwnedPhotoSource") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.openOwnedOriginal") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.openImage") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.smartWarpState") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.pathWarp") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.puppetMesh") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.preparePuppetPsd") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.restorePuppetPsd") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.paintTarget") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.coverageInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.coveragePreview") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.selectionSample") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.alphaPreview") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.alphaWarp") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.alphaPuppet") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.moveComponent") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.render") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.registerFont") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.freezePhotoSource") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.solidFillInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.patternFillInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.layerStates") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.retainPattern") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.patternFile") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.pattern") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.historySource") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.retouchStroke") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.savedPaths") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.syncSavedPaths") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.clippingMetadata") {
            let request = request.as_ref().ok_or("Missing native request.")?;
            let result = engine.lock().map_err(|_| "Native document lock failed; recover the checkpoint.")
                .map_err(str::to_string).and_then(|mut engine| if request["method"] == "canvas.recoverWorkspaceCleanup" {
                if request["params"].as_object().is_none_or(|params| !params.is_empty()) {
                    Err("Retry owned native cleanup with an empty parameter object.".into())
                } else {
                    engine.retry_workspace_cleanup().map(|()| json!({"clean":true})).map_err(|error|error.to_string())
                }
            } else if request["method"] == "canvas.closeOwnedDocument" { owned_documents::request(&mut engine,&request["params"],false) } else if request["method"] == "canvas.activateOwnedDocument" { owned_documents::request(&mut engine,&request["params"],true) } else if request["method"] == "canvas.beginPreview" { display_preview.begin(&engine,&request["params"],&mut renderer) } else if request["method"] == "canvas.previewChunk" { display_preview.chunk(&request["params"]) } else if request["method"] == "canvas.finishPreview" { display_preview.finish(&request["params"]) } else if request["method"] == "canvas.sourceCache" { source_cache.request(&mut engine, &request["params"]) } else if request["method"] == "canvas.processBirth" { process_birth_request(&request["params"]) } else if request["method"] == "canvas.planGeneratedSources" { generated_source_request(&mut engine,root,&request["params"],true) } else if request["method"] == "canvas.prepareGeneratedSources" { generated_source_request(&mut engine,root,&request["params"],false) } else if request["method"] == "canvas.sampleColor" { color_profiles::sample_color(&mut engine, &request["params"]) } else if request["method"] == "canvas.smartObjectAction" { smart_objects::action(&mut engine, &request["params"]) } else if request["method"] == "canvas.typeFaceCheck" { fonts::type_face_check(&engine, &request["params"]) } else if request["method"] == "canvas.designLinearText" { fonts::linear_design_text(&mut engine, &request["params"]) } else if request["method"] == "canvas.rawCurve" { contour::raw_sample(&request["params"]) } else if request["method"] == "canvas.lensDepth" { lens_depth::capture(&engine,&request["params"]) } else if request["method"] == "canvas.lensScopeInfo" { lens_depth::scope_info(&engine,&request["params"]) } else if request["method"] == "canvas.createLensDepth" { lens_depth::create(&mut engine,&request["params"]) } else if request["method"] == "canvas.captureLensDepth" { lens_depth::capture_artifact(&mut engine,&request["params"]) } else if request["method"] == "canvas.lensDepthInfo" { lens_depth::info(&engine) } else if request["method"] == "canvas.updateLensDepth" { lens_depth::update(&mut engine,&request["params"]) } else if request["method"] == "canvas.contourCurve" { contour::sample(&request["params"]) } else if request["method"] == "canvas.rgbWorkingProfile" { color_profiles::working_profile(&engine) } else if request["method"] == "canvas.rgbSwatches" { color_profiles::swatches(&engine,&request["params"]) } else if request["method"] == "canvas.convertRgbProfile" { color_profiles::convert(&mut engine,&request["params"]) } else if request["method"] == "canvas.importBrushTip" { brush_assets::import(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.openRetainedSource" { retained_source::open(&mut engine,&request["params"]) } else if request["method"] == "canvas.openRetainedSourceDeferred" { retained_load::request(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.syncOwnedSourceStage" { owned_scratch::sync_stage(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.configureOwnedScratch" { owned_scratch::configure(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.ownedScratchStatus" { owned_scratch::status(&request["params"]) } else if request["method"] == "canvas.saveImageField" { raster_output::save_field(&engine,&request["params"]) } else if request["method"] == "canvas.saveRasterOutput" { raster_output::save(&engine,&request["params"],&mut renderer) } else if request["method"] == "canvas.saveDisplayPng" { png_output::save(&engine,root,&request["params"]) } else if request["method"] == "canvas.preserveTiffPaths" { tiff_paths::preserve(&engine,root,&request["params"]) } else if request["method"] == "canvas.mergeGlyphPaints" { glyph_paints::merge(&mut engine,&request["params"]) } else if request["method"] == "canvas.designImageField" { image_field::sample(&engine,&request["params"]) } else if request["method"] == "canvas.designImageFilters" { design_filters::apply(&mut engine,&request["params"]) } else if request["method"] == "canvas.designPathInfo" { fonts::path_info(&engine,&request["params"]) } else if request["method"] == "canvas.designFlowPath" { fonts::flow_path(&mut engine,&request["params"]) } else if request["method"] == "canvas.designGlyphFills" { fonts::glyph_paths(&mut engine,&request["params"],true) } else if request["method"] == "canvas.designGlyphStrokes" { fonts::glyph_paths(&mut engine,&request["params"],false) } else if request["method"] == "canvas.designStrokeContours" { glyph_paints::stroke_contours(&engine,&request["params"]) } else if request["method"] == "canvas.designStroke" { design_paint::stroke_outline(&mut engine,&request["params"]) } else if request["method"] == "canvas.designPattern" { design_paint::pattern(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.designTextOutlines" { fonts::svg_outlines(&engine,&request["params"]) } else if request["method"] == "canvas.designTextInfo" { fonts::design_info(&engine,&request["params"]) } else if request["method"] == "canvas.designHitRegions" { design_hits::regions(&engine,&request["params"]) } else if request["method"] == "canvas.designShadow" { design_shadow::sample(&engine,&request["params"]) } else if request["method"] == "canvas.designClipMask" { design_paint::clip_mask(&engine,&request["params"]) } else if request["method"] == "canvas.designClip" { design_paint::clip(&mut engine,&request["params"]) } else if request["method"] == "canvas.designGradient" { design_paint::gradient(&mut engine,&request["params"]) } else if request["method"] == "canvas.inpaintInput" { inpainting::input(&engine,root,&request["params"]) } else if request["method"] == "canvas.inpaintOutput" { inpainting::output(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.modelInput" { models::input(&engine,root,&request["params"]) } else if request["method"] == "canvas.modelOutput" { models::output(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.placeOwnedPhotoSource" { owned_placement::place(&mut engine,&request["params"]) } else if request["method"] == "canvas.openOwnedOriginal" { importing::open_owned(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.openImage" { importing::open(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.smartWarpState" { puppet_psd::warp_state(&engine,&request["params"]) } else if request["method"] == "canvas.pathWarp" { puppet_psd::warp(&request["params"]) } else if request["method"] == "canvas.puppetMesh" { puppet_psd::mesh(&engine,&request["params"]) } else if request["method"] == "canvas.preparePuppetPsd" { puppet_psd::prepare(&mut engine) } else if request["method"] == "canvas.restorePuppetPsd" { puppet_psd::restore(&mut engine) } else if request["method"] == "canvas.paintTarget" { painting::target(&mut engine, &request["params"]) } else if request["method"] == "canvas.clippingMetadata" { saved_paths::clipping_metadata(&mut engine, &request["params"]) } else if request["method"] == "canvas.savedPaths" { saved_paths::snapshot(&engine, &request["params"]) } else if request["method"] == "canvas.syncSavedPaths" { saved_paths::synchronize(&mut engine, &request["params"]) } else if request["method"] == "canvas.moveComponent" { channels::move_component(&mut engine, &request["params"]) } else if request["method"] == "canvas.alphaPuppet" { channels::puppet(&mut engine, &request["params"]) } else if request["method"] == "canvas.alphaWarp" { channels::warp(&mut engine, &request["params"]) } else if request["method"] == "canvas.selectionSample" { coverage::selection_sample(&engine,&request["params"]) } else if request["method"] == "canvas.coveragePreview" { coverage::preview(&engine,&request["params"]) } else if request["method"] == "canvas.coverageInfo" { coverage::info(&engine) } else if request["method"] == "canvas.alphaPreview" { channels::preview(&engine, &request["params"]) } else if request["method"] == "canvas.retouchStroke" { retouch::paint(&mut engine, root, &request["params"]) } else if request["method"] == "canvas.historySource" { history::bind(&mut engine, root, &request["params"]) } else if request["method"] == "canvas.retainPattern" { patterns::retain(&mut engine, &request["params"]) } else if request["method"] == "canvas.patternFile" { pattern_catalog::read(root,&request["params"]) } else if request["method"] == "canvas.pattern" { patterns::prepare(&mut engine, &request["params"]) } else if request["method"] == "canvas.registerFont" { fonts::register(root, &request["params"]) } else if request["method"] == "canvas.freezePhotoSource" { preview::freeze_photo_source(&mut engine, &request["params"]) } else if request["method"] == "canvas.solidFillInfo" { preview::solid_fill_info(&engine, &request["params"]) } else if request["method"] == "canvas.patternFillInfo" { preview::pattern_fill_info(&engine, &request["params"]) } else if request["method"] == "canvas.layerStates" { preview::layer_states(&engine) } else { preview::render(&engine, &request["params"], &mut renderer) });
            match result { Ok(result) => json!({"id":request["id"],"ok":true,"result":result}), Err(error) => json!({"id":request["id"],"ok":false,"error":error}) }
        } else { rpc::respond(&engine, &line) };
        if response["ok"]==true&&let Some(error)=request.as_ref().and_then(|r|owned_scratch::guard(r).err()){
            response=json!({"id":request.as_ref().map(|r|r["id"].clone()),"ok":false,"error":error});
        }
        {
            let engine=engine.lock().map_err(|_|"Native document lock failed; release stale renderer resources by reopening Canvas.")?;
            if let Some(request)=request.as_ref(){owned_scratch::attach_failure(request,&mut response);}
            attach_cleanup_pending(&engine, &mut response);
            renderer.synchronize_documents(&engine.session.documents().iter().map(|state|state.doc.as_ref()).collect::<Vec<_>>());
        }
        budgets::write_reply(&mut output, &response)?; output.flush()?;
    }
}

#[cfg(test)]
mod deblur;

#[cfg(test)]
mod deblur_safety_tests{
 use super::deblur;
 use photocraft_color::{ColorMode,SampleType,PixelFormat};
 use photocraft_raster::{Surface,Interrupt};
 use photocraft_geom::Rect;
 use serde_json::json;
 fn params()->serde_json::Value{json!({"amount":100,"radius":1.8,"canvasDeblur":{"version":1,"model":"disk","iterations":4,"damping":0}})}
 #[test]fn deblur_settings_reject_unknown_versions_fields_and_noninteger_iterations(){
  assert!(deblur::validate(&json!({"amount":150,"radius":2,"reduceNoise":10})).is_ok(),"Keep legacy Gaussian parameters unchanged.");
  for value in [json!({"version":2}),json!({"version":1,"model":"disk","iterations":2.5,"damping":0}),json!({"version":1,"model":"disk","iterations":4,"damping":0,"unknown":true})]{let mut p=params();p["canvasDeblur"]=value;assert!(deblur::validate(&p).is_err());}
 }
 #[test]fn deblur_preserves_scalar_alpha_signed_source_and_hdr_constant(){
  let area=Rect::new(0,0,8,8);let mut source=Surface::new(PixelFormat::RGBA32F);source.fill_rect(area,&[2.,0.5,0.25,0.4]);let before=source.read_region(area);
  let out=deblur::apply(&source,&params(),None,&Interrupt::NONE).unwrap();for(a,b)in before.iter().zip(out.read_region(area)){assert!((*a-b).abs()<1e-4,"Retain positive HDR and constant scalar-alpha color.");}
  source.fill_rect(Rect::new(0,0,1,1),&[-0.1,0.5,0.25,1.]);let signed=source.read_region(area);assert!(deblur::apply(&source,&params(),None,&Interrupt::NONE).is_err());assert_eq!(source.read_region(area),signed);
  let mut noise=params();noise["reduceNoise"]=json!(10);assert!(deblur::validate(&noise).unwrap_err().contains("Reduce noise"));noise["reduceNoise"]=json!(0);assert!(deblur::validate(&noise).is_ok());
  let mut u8=Surface::new(PixelFormat::RGBA8);u8.fill_rect(area,&[0.5,0.25,0.125,1.]);assert!(deblur::apply(&u8,&params(),None,&Interrupt::NONE).unwrap_err().contains("32-bit float"));
 }
 #[test]fn deblur_selection_and_cancel_never_modify_the_input_surface(){
  let area=Rect::new(0,0,8,8);let mut source=Surface::new(PixelFormat::RGBA32F);source.fill_rect(area,&[0.1,0.2,0.3,0.5]);source.fill_rect(Rect::new(3,3,6,6),&[0.8,0.6,0.4,0.5]);let before=source.read_region(area);
  let mut mask=Surface::new(PixelFormat::new(ColorMode::Grayscale,SampleType::F32,false));mask.fill_rect(Rect::new(4,0,8,8),&[1.]);
  let out=deblur::apply(&source,&params(),Some(&mask),&Interrupt::NONE).unwrap().read_region(area);let mut changed=false;for y in 0..8{for x in 0..8{let i=(y*8+x)*4;assert_eq!(out[i+3],before[i+3]);if x<4{assert_eq!(&out[i..i+4],&before[i..i+4]);}else if (out[i]-before[i]).abs()>1e-4{changed=true;}}}assert!(changed);
  let mut damped=params();damped["canvasDeblur"]["damping"]=json!(100);let unchanged=deblur::apply(&source,&damped,None,&Interrupt::NONE).unwrap().read_region(area);assert_eq!(unchanged,before,"Full iteration damping is an exact identity.");
  let cancel=||true;assert!(deblur::apply(&source,&params(),None,&Interrupt::cancel_only(&cancel)).unwrap_err().contains("canceled"));assert_eq!(source.read_region(area),before);
 }
}

fn attach_cleanup_pending(engine: &Headless, response: &mut Value) {
    if engine.workspace_cleanup_pending() {
        let failed_batch = response["result"]["results"].as_array().is_some_and(|steps| steps.iter().any(|step| step["ok"] == false));
        if response["ok"] == false || failed_batch {
            let message = if failed_batch {
                "Native batch output cleanup needs recovery. Earlier steps may have completed; recover the owned output before releasing files.".to_owned()
            } else {
                response["error"].as_str().or_else(||response["error"]["message"].as_str()).map(str::to_owned).unwrap_or_else(|| response["error"].to_string())
            };
            response["ok"] = json!(false);
            response["error"] = json!({"code":"CANVAS_NATIVE_CLEANUP_PENDING","message":message});
        }
    }
}

fn generated_source_request(engine:&mut Headless,root:&Path,p:&Value,plan:bool)->Result<Value,String>{
 #[cfg(any(unix,windows))]{if plan{generated_sources::plan_request(engine,p)}else{generated_sources::request(engine,root,p)}}
 #[cfg(not(any(unix,windows)))]{let _=(engine,root,p,plan);Err("Deferred Smart source sealing is not yet qualified on this platform; preserve the existing byte-backed route.".into())}
}

fn process_birth_request(p:&Value)->Result<Value,String>{
 if p.as_object().is_none_or(|o|o.len()!=1||!o.contains_key("pid")){return Err("Inspect only the positive PID recorded for an owned source-stage process.".into())}
 let pid=p["pid"].as_u64().and_then(|n|u32::try_from(n).ok()).ok_or("Provide the recorded bounded process ID")?;
 match process_birth::query(pid)?{
  process_birth::ProcessStatus::Present(birth)=>{let mut value=json!({"status":"present","pid":birth.pid,"startSeconds":birth.start_seconds.to_string(),"startMicroseconds":birth.start_microseconds.to_string(),"bootId":birth.boot_id});if let Some(ticks)=birth.creation_ticks{value["creationTicks"]=json!(ticks.to_string());}Ok(value)},
  process_birth::ProcessStatus::Absent{boot_id}=>Ok(json!({"status":"absent","pid":pid,"bootId":boot_id})),
 }
}
