//! Private eager COW reconstruction with file-backed encoded Smart sources.
use std::{cell::Cell,collections::{HashMap,HashSet},io::{self,Read,Write},sync::Arc};
use photocraft_doc::{Document,GeneratedSmartSource};
use photocraft_format::{ByteSource,LoadOptions,Manifest,FormatError,sealed_source::SealedSource,manifest::{LayerM,ContentM,SmartSourceM},zip::{ReadAt,ZipReader}};
pub trait RawSpool{
 fn spool(&mut self,hash:&str,max:usize,write:&mut dyn FnMut(&mut dyn Write)->io::Result<()>)->Result<Arc<SealedSource>,String>;
}
pub struct ZipInput<'a>{zip:ZipReader<'a>}
impl<'a> ZipInput<'a>{pub fn new(source:&'a dyn ReadAt)->Result<Self,String>{Ok(Self{zip:ZipReader::from_read_at(source).map_err(|e|e.to_string())?})}}
impl ByteSource for ZipInput<'_>{
 fn get(&self,path:&str,max:usize)->photocraft_format::Result<Vec<u8>>{self.zip.read_by_name(path,max)}
 fn with_reader(&self,path:&str,max:usize,consumer:&mut dyn FnMut(&mut dyn Read)->io::Result<()>)->photocraft_format::Result<()>{self.zip.visit_by_name(path,max,consumer)}
}
#[derive(Clone)]
struct SourceRef{hash:String,depth:usize}
fn references(manifest:&Manifest)->Result<(Vec<SourceRef>,usize),String>{
 let mut references=Vec::new();let mut depth=0;let mut layers:Vec<(&LayerM,usize)>=manifest.document.layers.iter().map(|l|(l,1)).collect();
 while let Some((layer,at))=layers.pop(){
  if at>128{return Err("Keep retained native layer nesting within128levels.".into())}depth=depth.max(at);
  match &layer.content{
   ContentM::Group{children,..}=>layers.extend(children.iter().map(|l|(l,at+1))),
   ContentM::Smart{source:SmartSourceM::Embedded{file_name,blob},..} if std::path::Path::new(file_name).extension().is_some_and(|e|e.eq_ignore_ascii_case(photocraft_format::EXTENSION))=>{
    if blob.len()!=64||blob.bytes().any(|b|!b.is_ascii_hexdigit()||b.is_ascii_uppercase()){return Err("Keep a valid immutable native source content hash.".into())}
    references.push(SourceRef{hash:blob.clone(),depth:at});
   }
   _=>{},
  }
 }
 Ok((references,depth))
}
struct Metadata<'a>{source:&'a dyn ByteSource,left:usize,read:Cell<usize>}
impl ByteSource for Metadata<'_>{
 fn get(&self,path:&str,max:usize)->photocraft_format::Result<Vec<u8>>{
  if path!="manifest.json"{return Err(FormatError::Unsupported("Read only the native manifest during deferred-source discovery.".into()))}
  let data=self.source.get(path,max.min(self.left))?;self.read.set(data.len());Ok(data)
 }
}
fn manifest(source:&dyn ByteSource,opts:&LoadOptions,left:&mut usize)->Result<Manifest,String>{
 let limited=Metadata{source,left:*left,read:Cell::new(0)};let mut options=*opts;options.max_manifest_bytes=options.max_manifest_bytes.min(*left);
 let parsed=photocraft_format::read_manifest_from_source(&limited,&options).map_err(|e|e.to_string())?;
 *left=left.checked_sub(limited.read.get()).ok_or("Keep aggregate source metadata within16MiB")?;
 photocraft_format::admit_canvas_size(parsed.document.size,opts).map_err(|e|e.to_string())?;Ok(parsed)
}
struct Node{hash:String,raw:Arc<SealedSource>,manifest:Manifest,refs:Vec<SourceRef>,local_depth:usize}
enum Parent<'a>{Root(&'a dyn ByteSource),Stored(Arc<SealedSource>)}
struct Task<'a>{hash:String,parent:Parent<'a>}
fn spool_one(source:&dyn ByteSource,hash:&str,max:usize,spool:&mut dyn RawSpool)->Result<Arc<SealedSource>,String>{
 let path=format!("blobs/{hash}.zst");
 let raw=spool.spool(hash,max,&mut|out|{
  source.with_reader(&path,max.saturating_add(max/8).saturating_add(4096),&mut|input|{
   photocraft_format::decode_blob_stream(input,max,"retained native Smart source",out).map_err(io::Error::other)?;Ok(())
  }).map_err(io::Error::other)
 })?;
 if raw.len()>max||raw.hash()!=hash{return Err("Refuse an oversized or hash-mismatched retained native source before publication.".into())}
 Ok(raw)
}
pub struct Loaded{pub document:Document,pub sources:usize,pub source_bytes:u64,pub decoded_bytes:u64,pub untiled_bytes:usize}
pub fn load(source:&dyn ByteSource,opts:&LoadOptions,spool:&mut dyn RawSpool)->Result<Loaded,String>{
 const SOURCE_BYTES:u64=2<<30;
 let mut metadata_left=16<<20;let root=manifest(source,opts,&mut metadata_left)?;
 let(root_refs,root_depth)=references(&root)?;
 let mut tasks:Vec<_>=root_refs.iter().map(|r|Task{hash:r.hash.clone(),parent:Parent::Root(source)}).collect();
 let mut seen=HashSet::new();let mut nodes=Vec::new();let mut source_bytes=0u64;
 while let Some(task)=tasks.pop(){
  if !seen.insert(task.hash.clone()){continue}
  if seen.len()>64{return Err("Keep at most64 distinct retained native sources before opening more descriptors.".into())}
  let max=opts.max_blob_bytes.min(usize::try_from(SOURCE_BYTES.saturating_sub(source_bytes)).unwrap_or(usize::MAX)).min(usize::try_from(opts.max_total_bytes.saturating_sub(source_bytes)).unwrap_or(usize::MAX));
  let raw=match task.parent{
   Parent::Root(source)=>spool_one(source,&task.hash,max,spool)?,
   Parent::Stored(parent)=>spool_one(&ZipInput::new(parent.as_ref())?,&task.hash,max,spool)?,
  };
  source_bytes=source_bytes.checked_add(raw.len()as u64).filter(|n|*n<=SOURCE_BYTES&&*n<=opts.max_total_bytes).ok_or("Keep aggregate retained source bytes inside the admitted allowance")?;
  let parsed=manifest(&ZipInput::new(raw.as_ref())?,opts,&mut metadata_left)?;
  let(refs,local_depth)=references(&parsed)?;
  tasks.extend(refs.iter().map(|r|Task{hash:r.hash.clone(),parent:Parent::Stored(raw.clone())}));
  nodes.push(Node{hash:task.hash,raw,manifest:parsed,refs,local_depth});
 }
 // Resolve dependencies without nested document-load recursion, then enforce combined layer/source depth.
 let count=nodes.len();let mut order=Vec::new();let mut depths=HashMap::new();let mut remaining=nodes;
 while !remaining.is_empty(){
  let Some(index)=remaining.iter().position(|n|n.refs.iter().all(|r|depths.contains_key(&r.hash)))else{return Err("Refuse a cyclic retained native source graph before pixel reconstruction.".into())};
  let node=remaining.remove(index);
  let depth=node.refs.iter().map(|r|r.depth+depths[&r.hash]).max().unwrap_or(0).max(node.local_depth);
  if depth>128{return Err("Keep combined native layer and Smart source nesting within128levels.".into())}
  depths.insert(node.hash.clone(),depth);order.push(node);
 }
 if root_refs.iter().map(|r|r.depth+depths[&r.hash]).max().unwrap_or(0).max(root_depth)>128{return Err("Keep combined native layer and Smart source nesting within128levels.".into())}
 let mut documents=HashMap::new();let mut total=source_bytes;let mut untiled=0usize;
 let untiled_limit=usize::try_from(photocraft_raster::memory::refresh().transient_bytes).unwrap_or(usize::MAX);
 for node in order{
  let input=ZipInput::new(node.raw.as_ref())?;let mut options=*opts;options.max_total_bytes=options.max_total_bytes.saturating_sub(total);
  let(doc,bytes,plain)=photocraft_format::load_manifest_retained(&input,&options,&node.manifest,&documents,untiled_limit.saturating_sub(untiled)).map_err(|e|e.to_string())?;
  total=total.checked_add(bytes).filter(|n|*n<=opts.max_total_bytes).ok_or("Keep decoded source tiles inside the admitted total")?;untiled=untiled.checked_add(plain).filter(|n|*n<=untiled_limit).ok_or("Keep decoded plain metadata inside the finite untiled allowance")?;
  documents.insert(node.hash,Arc::new(GeneratedSmartSource::from_retained(doc,node.raw)));
 }
 let mut options=*opts;options.max_total_bytes=options.max_total_bytes.saturating_sub(total);
 let(document,bytes,plain)=photocraft_format::load_manifest_retained(source,&options,&root,&documents,untiled_limit.saturating_sub(untiled)).map_err(|e|e.to_string())?;
 total=total.checked_add(bytes).filter(|n|*n<=opts.max_total_bytes).ok_or("Keep the complete source graph inside its admitted decoded-byte total")?;
 untiled=untiled.checked_add(plain).filter(|n|*n<=untiled_limit).ok_or("Keep complete source metadata inside the finite untiled allowance")?;
 Ok(Loaded{document,sources:count,source_bytes,decoded_bytes:total,untiled_bytes:untiled})
}

struct StageSpool<'a>{
 workspace:&'a photocraft_automation::AuthorizedWorkspace,
 directory:std::path::PathBuf,
 files:Vec<photocraft_automation::SourceStageIdentity>,
 next:usize,
}
impl RawSpool for StageSpool<'_>{
 fn spool(&mut self,hash:&str,max:usize,write:&mut dyn FnMut(&mut dyn Write)->io::Result<()>)->Result<Arc<SealedSource>,String>{
  let max=max.min(usize::try_from(photocraft_engine::source_blob::remaining_source_bytes()).unwrap_or(usize::MAX));
  if max==0{return Err("Release the prior anonymous source owner before expanding another retained document.".into())}
  let witness=*self.files.get(self.next).ok_or("Keep at most64 retained native source slots")?;
  let slot=photocraft_engine::source_blob::reserve_source_slots(1)?.pop().ok_or("Reserve the retained descriptor before opening its source slot")?;
  let path=self.directory.join(format!("slot-{:03}.pcraft",self.next));self.next+=1;
  let file=self.workspace.seal_precreated_source_stream(path.to_str().ok_or("Use a UTF-8 source slot path")?,max as u64,witness,&mut|output|write(output)).map_err(|e|e.to_string())?;
  let owned=Arc::new(photocraft_engine::source_blob::OwnedBlob::from_owned_sealed_file_with_slot(file,slot)?);
  Ok(Arc::new(SealedSource::new_checked(owned,hash).map_err(|e|e.to_string())?))
 }
}
fn session_matches(engine:&photocraft_automation::Headless,value:&serde_json::Value)->Result<(),String>{
 let expected=value.as_object().filter(|o|o.len()==2&&o.contains_key("documents")&&o.contains_key("activeIdentity")).ok_or("Provide the exact pre-open native session witness")?;
 let rows=expected["documents"].as_array().ok_or("Provide the exact ordered document instance list")?;
 let actual=engine.session.documents();
 if rows.len()!=actual.len()||rows.iter().zip(actual).any(|(v,s)|v.as_str()!=Some(s.instance_id.to_string().as_str())){return Err("Refuse deferred open after the native session instances changed.".into())}
 let active=engine.session.active_index().map(|i|actual[i].instance_id.to_string());
 if expected["activeIdentity"]!=active.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null){return Err("Refuse deferred open after active document ownership changed.".into())}Ok(())
}
pub fn request(engine:&mut photocraft_automation::Headless,root:&std::path::Path,p:&serde_json::Value)->Result<serde_json::Value,String>{
 use photocraft_automation::{AutomationError,SourceStageIdentity};
 if p.as_object().is_none_or(|o|o.len()!=5||o.keys().any(|k|!["path","identity","session","stageDirectory","slots"].contains(&k.as_str()))){return Err("Provide only the checked source, exact session and owned deferred-slot witnesses.".into())}
 session_matches(engine,&p["session"])?;
 let path=p["path"].as_str().ok_or("Provide the retained native source path")?;
 let expected=&p["identity"];
 if expected.as_object().is_none_or(|o|o.len()!=6)||expected["version"]!=1||["dev","ino","size","mtimeNs","ctimeNs"].iter().any(|k|expected[k].as_str().is_none()){return Err("Provide the complete version1 source FD identity.".into())}
 #[cfg(windows)]let configured=root;
 let root=root.canonicalize().map_err(|e|e.to_string())?;
 #[cfg(windows)]let spelling=configured;
 #[cfg(not(windows))]let spelling=&root;
 let directory=p["stageDirectory"].as_str().ok_or("Provide the canonical owned source stage")?;
 let stage=std::path::Path::new(directory);
 let relative=stage.strip_prefix(spelling).map_err(|_|"Keep deferred staging inside the original capability root")?;
 let parts=relative.components().map(|p|p.as_os_str().to_str()).collect::<Vec<_>>();
 if parts.len()!=2||parts[0]!=Some("source-stages"){return Err("Use root/source-stages/<owned UUIDv4> for deferred open.".into())}
 let uuid=parts[1].ok_or("Use a UTF-8 stage UUID")?;let bytes=uuid.as_bytes();
 if bytes.len()!=36||bytes[14]!=b'4'||!matches!(bytes[19],b'8'|b'9'|b'a'|b'b')||bytes.iter().enumerate().any(|(i,b)|if[8,13,18,23].contains(&i){*b!=b'-'}else{!b.is_ascii_hexdigit()||b.is_ascii_uppercase()})||spelling.join("source-stages").join(uuid).to_str()!=Some(directory){return Err("Use an exact canonical lowercase UUIDv4 stage namespace.".into())}
 let rows=p["slots"].as_array().filter(|a|a.len()==64).ok_or("Precreate all64 exact empty retained-source slots")?;
 let mut files=Vec::with_capacity(64);
 for(index,row)in rows.iter().enumerate(){
  if row.as_object().is_none_or(|o|o.len()!=7||o.keys().any(|k|!["slot","name","dev","ino","mtimeNs","ctimeNs","size"].contains(&k.as_str()))){return Err("Keep the exact typed retained-slot witness fields.".into())}
  if row["slot"].as_u64()!=Some(index as u64)||row["name"].as_str()!=Some(format!("slot-{index:03}.pcraft").as_str())||row["size"].as_u64()!=Some(0){return Err("Keep contiguous exact empty retained-source slot identities.".into())}
  let unsigned=|key:&str|row[key].as_str().and_then(|s|s.parse::<u64>().ok()).filter(|n|row[key].as_str()==Some(n.to_string().as_str())).ok_or_else(||format!("Provide canonical decimal {key} metadata"));
  let signed=|key:&str|row[key].as_str().and_then(|s|s.parse::<i128>().ok()).filter(|n|row[key].as_str()==Some(n.to_string().as_str())).ok_or_else(||format!("Provide canonical decimal {key} metadata"));
  files.push(SourceStageIdentity{dev:unsigned("dev")?,ino:unsigned("ino")?,mtime_ns:signed("mtimeNs")?,ctime_ns:signed("ctimeNs")?});
 }
 let workspace=engine.source_workspace().map_err(|e|e.to_string())?;
 let mut spool=StageSpool{workspace:&workspace,directory:stage.to_owned(),files,next:0};
 let mut diagnostics=None;
 let mut reply=engine.open_native_with_loader(std::path::Path::new(path),|file,_|{
  if crate::retained_source::identity(file)?!=*expected{return Err(AutomationError::BadRequest("The retained source identity changed before deferred decoding.".into()))}Ok(())
 },&mut|file|{
  let checked=photocraft_format::zip::FileReadAt::new(file).map_err(|e|AutomationError::Io(e.to_string()))?;
  let input=ZipInput::new(&checked).map_err(AutomationError::Io)?;
  let options=LoadOptions{max_canvas_side:12_000,max_canvas_pixels:24_000_000,..Default::default()};
  let loaded=load(&input,&options,&mut spool).map_err(AutomationError::Io)?;
  diagnostics=Some((loaded.sources,loaded.source_bytes));Ok(loaded.document)
 }).map_err(|e|e.to_string())?;
 let(count,bytes)=diagnostics.ok_or("Keep completed deferred-source diagnostics before replying")?;
 reply["deferredSources"]=serde_json::json!(count);reply["deferredSourceBytes"]=serde_json::json!(bytes.to_string());Ok(reply)
}
#[cfg(test)]
mod tests{
 use super::*;
 use photocraft_doc::{ColorMode,SampleType,Size,Layer};
 use std::{fs,io::Cursor,path::PathBuf};
 struct Bytes<'a>(&'a[u8]);
 impl ReadAt for Bytes<'_>{
  fn len(&self)->usize{self.0.len()}
  fn read_at(&self,offset:usize,output:&mut[u8])->io::Result<usize>{
   let source=self.0.get(offset..).ok_or_else(||io::Error::other("Keep positional reads inside the fixture"))?;
   let n=source.len().min(output.len());output[..n].copy_from_slice(&source[..n]);Ok(n)
  }
 }
 struct Spool{workspace:photocraft_automation::AuthorizedWorkspace,root:PathBuf,next:usize}
 impl RawSpool for Spool{
  fn spool(&mut self,hash:&str,max:usize,write:&mut dyn FnMut(&mut dyn Write)->io::Result<()>)->Result<Arc<SealedSource>,String>{
   let slot=photocraft_engine::source_blob::reserve_source_slots(1)?.pop().unwrap();
   let path=self.root.join(format!("source-{}.pcraft",self.next));self.next+=1;
   let file=self.workspace.seal_source_stream(path.to_str().unwrap(),max as u64,&mut|output|write(output)).map_err(|e|e.to_string())?;
   let blob=Arc::new(photocraft_engine::source_blob::OwnedBlob::from_owned_sealed_file_with_slot(file,slot)?);
   Ok(Arc::new(SealedSource::new_checked(blob,hash).map_err(|e|e.to_string())?))
  }
 }
 fn fixture(depth:SampleType)->Document{
  let mut doc=Document::new("Retained source roundtrip",Size::new(35,27),ColorMode::Rgb,depth);
  let mut layer=Layer::raster("Sparse original",doc.pixel_format());
  layer.surface_mut().unwrap().fill_rect(photocraft_geom::Rect::new(-3,2,29,19),&[0.23,0.67,0.91,0.43]);doc.layers.push(layer);
  let mut session=photocraft_engine::Session::new();session.add_document(doc,None);
  session.execute("layer.smartObjects.convertToSmartObject",serde_json::json!({})).unwrap();
  (*session.active().unwrap().doc).clone()
 }
 #[test]fn retained_loader_is_pixel_and_portable_exact_at_all_depths_and_releases_last_source(){
  for depth in[SampleType::U8,SampleType::U16,SampleType::F32]{
   let root=std::env::temp_dir().join(format!("canvas-retained-loader-{}-{:?}-{}",std::process::id(),depth,std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();
   let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
    let original=fixture(depth);let bytes=photocraft_format::save_to_bytes(&original,&Default::default()).unwrap();
    let mut spool=Spool{workspace:photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap(),root:root.clone(),next:0};
    let adapter=Bytes(&bytes);let input=ZipInput::new(&adapter).unwrap();let loaded=load(&input,&Default::default(),&mut spool).unwrap();
    assert_eq!(loaded.sources,1);assert!(loaded.source_bytes>0&&loaded.decoded_bytes>0);assert!(loaded.untiled_bytes<1<<20);
    assert_eq!(photocraft_compose::render(&loaded.document,original.bounds()).px,photocraft_compose::render(&original,original.bounds()).px);
    let mut output=Cursor::new(Vec::new());photocraft_format::PcraftWriter::new().save_zip_stream(&loaded.document,&Default::default(),&mut output).unwrap();assert_eq!(output.into_inner(),bytes);
    assert_eq!(fs::read_dir(&root).unwrap().count(),0,"All source descriptors must already be anonymous after sealing");
    let photocraft_doc::LayerContent::Smart(smart)=&loaded.document.layers[0].content else{panic!()};
    let photocraft_doc::SmartSource::Generated{source,..}=&smart.source else{panic!()};
    assert!(source.retained().is_some());let weak=Arc::downgrade(source);
    drop(loaded);assert!(weak.upgrade().is_none(),"Drop the decoded source and its original FD on last document release");
   }));
   fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
  }
 }
 #[test]fn retained_loader_refuses_source_budget_before_adoption_and_cleans_owned_slot(){
  let root=std::env::temp_dir().join(format!("canvas-retained-limit-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));fs::create_dir(&root).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let bytes=photocraft_format::save_to_bytes(&fixture(SampleType::F32),&Default::default()).unwrap();
   let mut spool=Spool{workspace:photocraft_automation::AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap(),root:root.clone(),next:0};
   let mut options=photocraft_format::LoadOptions::default();options.max_blob_bytes=1;
   let error=match load(&ZipInput::new(&Bytes(&bytes)).unwrap(),&options,&mut spool){Err(e)=>e,Ok(_)=>panic!("Reject oversized source")};
   assert!(!error.is_empty());assert_eq!(fs::read_dir(&root).unwrap().count(),0);assert!(!spool.workspace.cleanup_pending());
  }));
  fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
}
#[cfg(test)]
mod byte_owner_tests{
 use super::*;
 #[test]fn process_wide_source_bytes_refuse_before_hashing_and_return_only_after_last_arc(){
  use photocraft_engine::source_blob::{remaining_source_bytes,reserve_source_bytes,OwnedBlob};
  let root=std::env::temp_dir().join(format!("canvas-source-byte-owner-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));std::fs::create_dir(&root).unwrap();
  let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
   let before=remaining_source_bytes();assert!(before>16);
   let hold=reserve_source_bytes(before).unwrap();assert_eq!(remaining_source_bytes(),0);assert!(reserve_source_bytes(1).is_err());
   let path=root.join("own-source");std::fs::write(&path,[3u8;16]).unwrap();let file=std::fs::File::open(&path).unwrap();std::fs::remove_file(&path).unwrap();
   let error=OwnedBlob::from_owned_sealed_file(file).unwrap_err();assert!(error.contains("two-GiB"));drop(hold);assert_eq!(remaining_source_bytes(),before);
   std::fs::write(&path,[3u8;16]).unwrap();let file=std::fs::File::open(&path).unwrap();std::fs::remove_file(&path).unwrap();
   let blob=Arc::new(OwnedBlob::from_owned_sealed_file(file).unwrap());assert_eq!(remaining_source_bytes(),before-16);let clone=blob.clone();drop(blob);assert_eq!(remaining_source_bytes(),before-16);drop(clone);assert_eq!(remaining_source_bytes(),before);
  }));std::fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 }
}
