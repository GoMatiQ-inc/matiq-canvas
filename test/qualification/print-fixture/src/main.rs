use designcraft_doc::{Document,Fill,Item,ItemId,ParaFormat,Shape,SpreadRef,build::NewDocument};
use designcraft_geom::{Rect,shapes};
use designcraft_compose::Cache;
use designcraft_pdf::{PdfOptions,Standard,export_pdf_with_report};
fn main()->Result<(),Box<dyn std::error::Error>>{
 let output=std::env::args_os().nth(1).ok_or("Supply an output PDF path for this development-only qualification fixture.")?;
 let mut document=Document::new(&NewDocument{title:"Canvas native print qualification".into(),width:300.0,height:300.0,facing_pages:false,bleed:[8.5;4],..Default::default()});
 let layer=document.default_layer();
 let mut rect=Item::new(ItemId(document.alloc()),layer,Shape::Rectangle,shapes::rectangle(Rect::new(20.0,20.0,250.0,200.0)));
 rect.fill=Fill::swatch("C=100 M=0 Y=0 K=0");rect.opacity=0.5;
 document.insert_item(SpreadRef::Doc(0),rect,None)?;
 document.add_text_frame(SpreadRef::Doc(0),Rect::new(25.0,220.0,280.0,290.0),layer,"Canvas native text — café",ParaFormat::default())?;
 let options=PdfOptions{standard:Standard::PdfX4,bleed:true,compress:false,created:Some(1796083200),..Default::default()};
 let result=export_pdf_with_report(&document,&Cache::new(),&options)?;
 if !result.warnings.is_empty(){return Err(format!("Native PDF warnings require review: {:?}",result.warnings).into());}
 std::fs::write(output,&result.bytes)?;println!("Native vector/text PDF candidate: {} bytes.",result.bytes.len());Ok(())
}
