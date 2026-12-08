//! Source-owned analytic overlap regions, retained as clipped PDF vectors.
use designcraft_compose::Cache;
use designcraft_doc::{Asset,AssetData,AssetId,ClippingKind,ClippingPath,Content,Document,Graphic,Item,ItemId,Shape,SpreadRef,build::NewDocument};
use designcraft_geom::{Affine,Rect,shapes};
use designcraft_pdf::{ExportReport,PdfOptions,Standard,analytic_gradient,export_pdf_with_report,opaque_rgb_page_group};
use std::sync::Arc;
use crate::linear_svg::OverlapPlan;
fn page(width:f64,height:f64,title:&str)->Document{
    let mut doc=Document::new(&NewDocument{title:title.into(),pages:1,facing_pages:false,..Default::default()});
    let spread=Arc::make_mut(&mut doc.spreads[0]);spread.pages[0].width=width;spread.pages[0].height=height;doc
}
fn asset(doc:&mut Document,bytes:Vec<u8>,mime:&str)->AssetId{
    let id=AssetId(doc.alloc());doc.assets.insert(id,Arc::new(Asset{id,name:"Owned vector print region".into(),mime:mime.into(),data:AssetData::embedded(bytes),..Default::default()}));id
}
fn place(doc:&mut Document,asset:AssetId,width:f64,height:f64,clip:Option<[f64;4]>)->Result<(),String>{
    let mut item=Item::new(ItemId(doc.alloc()),doc.default_layer(),Shape::Rectangle,shapes::rectangle(Rect::new(0.,0.,width,height)));
    let clip=clip.map(|[x,y,w,h]|Arc::new(ClippingPath::new(ClippingKind::UserModifiedPath,shapes::rectangle(Rect::new(x,y,x+w,y+h)))));
    item.content=Content::Graphic(Graphic{layer_options:None,asset,size:(width,height),xf:Affine::IDENTITY,clip,auto_fit:Default::default(),fit_align:4,crop:[0.;4],wrap:Default::default(),fill:Default::default()});
    doc.insert_item(SpreadRef::Doc(0),item,None).map_err(|e|e.to_string())?;Ok(())
}
fn checked(report:ExportReport)->Result<ExportReport,String>{
    if !report.warnings.is_empty(){return Err(format!("Native overlap print could not preserve every requested feature: {}",report.warnings.join("; ")));}
    if report.bytes.len()>40*1024*1024{return Err("Keep the complete vector-region PDF within forty MiB; preserve the source and choose SVG or PNG.".into());}
    Ok(report)
}
pub fn render(plan:OverlapPlan,width:f64,height:f64,title:&str,options:&PdfOptions)->Result<ExportReport,String>{
    if width>4096.||height>4096.||width*height*(plan.variants.len()+1) as f64>64_000_000.{return Err("Keep analytic vector passes within 4096 pixels per side and 64 MP cumulative work.".into());}
    let (w,h)=(width*0.75,height*0.75);let mut final_doc=page(w,h,title);let mut bytes_used=0;
    for (index,(svg,gradient)) in plan.variants.into_iter().enumerate(){
        let mut source=page(w,h,title);let source_asset=asset(&mut source,svg.into_bytes(),"image/svg+xml");place(&mut source,source_asset,w,h,None)?;
        let report=checked(export_pdf_with_report(&source,&Cache::new(),options).map_err(|e|e.to_string())?)?;
        let bytes=analytic_gradient(&report.bytes,&gradient).map_err(|e|e.to_string())?;bytes_used+=bytes.len();
        if bytes_used>40*1024*1024{return Err("Keep cumulative analytic region resources within forty MiB; choose SVG or PNG.".into());}
        let region_asset=asset(&mut final_doc,bytes,"application/pdf");
        if index==0{place(&mut final_doc,region_asset,w,h,None)?;}
        else{for (_,region) in plan.regions.iter().filter(|(variant,_)|*variant==index){place(&mut final_doc,region_asset,w,h,Some(region.map(|v|v*0.75)))?;}}
    }
    let mut report=checked(export_pdf_with_report(&final_doc,&Cache::new(),options).map_err(|e|e.to_string())?)?;
    if options.standard==Standard::PdfX4{report.bytes=opaque_rgb_page_group(&report.bytes).map_err(|e|e.to_string())?;}
    checked(report)
}
