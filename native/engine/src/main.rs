//! Canvas-owned stdio entry point over the attributed PhotoCraft headless engine.
//! No GUI, TCP listener, MCP service or ambient filesystem authority is started.
mod contour;
mod lens_depth;
mod design_paint;
mod design_shadow;
mod design_hits;
mod glyph_paints;
mod design_filters;
mod inpainting;
mod preview;
mod color_profiles;
mod gpu;
mod channels;
mod fonts;
mod patterns;
mod history;
mod retouch;
mod saved_paths;
mod painting;
mod puppet_psd;
mod importing;
mod tiff_paths;
mod models;
use photocraft_automation::{AuthorizedWorkspace, Headless, budgets, rpc, security};
use serde_json::{Value, json};
use std::{env, io::{self, Write}, path::Path, sync::Mutex};

fn main() -> Result<(), Box<dyn std::error::Error>> {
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
    let mut renderer = gpu::Renderer::default();
    let mut input = io::stdin().lock(); let mut output = io::stdout().lock(); let mut line = String::new();
    loop {
        match security::read_bounded_line(&mut input, &mut line)? {
            security::LineRead::Eof => return Ok(()),
            security::LineRead::TooLong => return Err("A native command exceeded the bounded input limit.".into()),
            security::LineRead::Line if line.trim().is_empty() => continue,
            security::LineRead::Line => {},
        }
        let request: Option<Value> = serde_json::from_str(&line).ok();
        let response = if request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.lensDepth") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.contourCurve") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.rawCurve") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designLinearText") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.rgbWorkingProfile") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.rgbSwatches") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.convertRgbProfile") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.preserveTiffPaths") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.mergeGlyphPaints") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designImageFilters") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designPathInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designFlowPath") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designGlyphFills") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designGlyphStrokes") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designStroke") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designStrokeContours") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designPattern") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designTextOutlines") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designTextInfo") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designHitRegions") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designClipMask") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designShadow") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designClip") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.designGradient") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.inpaintInput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.inpaintOutput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.modelInput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.modelOutput") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.openImage") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.preparePuppetPsd") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.restorePuppetPsd") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.paintTarget") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.alphaPreview") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.render") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.registerFont") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.layerStates") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.pattern") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.historySource") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.retouchStroke") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.savedPaths") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.syncSavedPaths") || request.as_ref().and_then(|r| r["method"].as_str()) == Some("canvas.clippingMetadata") {
            let request = request.as_ref().ok_or("Missing native request.")?;
            let result = engine.lock().map_err(|_| "Native document lock failed; recover the checkpoint.")
                .map_err(str::to_string).and_then(|mut engine| if request["method"] == "canvas.designLinearText" { fonts::linear_design_text(&mut engine, &request["params"]) } else if request["method"] == "canvas.rawCurve" { contour::raw_sample(&request["params"]) } else if request["method"] == "canvas.lensDepth" { lens_depth::capture(&engine,&request["params"]) } else if request["method"] == "canvas.contourCurve" { contour::sample(&request["params"]) } else if request["method"] == "canvas.rgbWorkingProfile" { color_profiles::working_profile(&engine) } else if request["method"] == "canvas.rgbSwatches" { color_profiles::swatches(&engine,&request["params"]) } else if request["method"] == "canvas.convertRgbProfile" { color_profiles::convert(&mut engine,&request["params"]) } else if request["method"] == "canvas.preserveTiffPaths" { tiff_paths::preserve(&engine,root,&request["params"]) } else if request["method"] == "canvas.mergeGlyphPaints" { glyph_paints::merge(&mut engine,&request["params"]) } else if request["method"] == "canvas.designImageFilters" { design_filters::apply(&mut engine,&request["params"]) } else if request["method"] == "canvas.designPathInfo" { fonts::path_info(&engine,&request["params"]) } else if request["method"] == "canvas.designFlowPath" { fonts::flow_path(&mut engine,&request["params"]) } else if request["method"] == "canvas.designGlyphFills" { fonts::glyph_paths(&mut engine,&request["params"],true) } else if request["method"] == "canvas.designGlyphStrokes" { fonts::glyph_paths(&mut engine,&request["params"],false) } else if request["method"] == "canvas.designStrokeContours" { glyph_paints::stroke_contours(&engine,&request["params"]) } else if request["method"] == "canvas.designStroke" { design_paint::stroke_outline(&mut engine,&request["params"]) } else if request["method"] == "canvas.designPattern" { design_paint::pattern(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.designTextOutlines" { fonts::svg_outlines(&engine,&request["params"]) } else if request["method"] == "canvas.designTextInfo" { fonts::design_info(&engine,&request["params"]) } else if request["method"] == "canvas.designHitRegions" { design_hits::regions(&engine,&request["params"]) } else if request["method"] == "canvas.designShadow" { design_shadow::sample(&engine,&request["params"]) } else if request["method"] == "canvas.designClipMask" { design_paint::clip_mask(&engine,&request["params"]) } else if request["method"] == "canvas.designClip" { design_paint::clip(&mut engine,&request["params"]) } else if request["method"] == "canvas.designGradient" { design_paint::gradient(&mut engine,&request["params"]) } else if request["method"] == "canvas.inpaintInput" { inpainting::input(&engine,root,&request["params"]) } else if request["method"] == "canvas.inpaintOutput" { inpainting::output(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.modelInput" { models::input(&engine,root,&request["params"]) } else if request["method"] == "canvas.modelOutput" { models::output(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.openImage" { importing::open(&mut engine,root,&request["params"]) } else if request["method"] == "canvas.preparePuppetPsd" { puppet_psd::prepare(&mut engine) } else if request["method"] == "canvas.restorePuppetPsd" { puppet_psd::restore(&mut engine) } else if request["method"] == "canvas.paintTarget" { painting::target(&mut engine, &request["params"]) } else if request["method"] == "canvas.clippingMetadata" { saved_paths::clipping_metadata(&mut engine, &request["params"]) } else if request["method"] == "canvas.savedPaths" { saved_paths::snapshot(&engine, &request["params"]) } else if request["method"] == "canvas.syncSavedPaths" { saved_paths::synchronize(&mut engine, &request["params"]) } else if request["method"] == "canvas.alphaPreview" { channels::preview(&engine, &request["params"]) } else if request["method"] == "canvas.retouchStroke" { retouch::paint(&mut engine, root, &request["params"]) } else if request["method"] == "canvas.historySource" { history::bind(&mut engine, root, &request["params"]) } else if request["method"] == "canvas.pattern" { patterns::prepare(&mut engine, &request["params"]) } else if request["method"] == "canvas.registerFont" { fonts::register(root, &request["params"]) } else if request["method"] == "canvas.layerStates" { preview::layer_states(&engine) } else { preview::render(&engine, &request["params"], &mut renderer) });
            match result { Ok(result) => json!({"id":request["id"],"ok":true,"result":result}), Err(error) => json!({"id":request["id"],"ok":false,"error":error}) }
        } else { rpc::respond(&engine, &line) };
        budgets::write_reply(&mut output, &response)?; output.flush()?;
    }
}
