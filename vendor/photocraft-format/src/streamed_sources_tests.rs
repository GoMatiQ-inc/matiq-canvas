
use std::{fs,io::{Cursor,Write},path::Path};
fn data(size:usize)->Vec<u8>{
 let mut seed=0x6d2b79f5u32;(0..size).map(|index|{seed^=seed<<13;seed^=seed>>17;seed^=seed<<5;if index%17==0{0}else{seed as u8}}).collect()
}
fn encode(bytes:&[u8],level:ruzstd::encoding::CompressionLevel)->Vec<u8>{
 let mut encoder=ruzstd::encoding::FrameCompressor::new(level);
 encoder.set_source(Cursor::new(bytes));encoder.set_drain(Vec::new());encoder.compress();encoder.take_drain().unwrap()
}

struct Reader<'a>{bytes:&'a[u8],at:usize,fail_at:Option<usize>,largest:usize}
impl std::io::Read for Reader<'_>{
 fn read(&mut self,out:&mut[u8])->std::io::Result<usize>{
  if self.fail_at.is_some_and(|limit|self.at>=limit){return Err(std::io::Error::other("Controlled retained-source read failure"));}
  let n=out.len().min(65536).min(self.bytes.len()-self.at).min(self.fail_at.map_or(usize::MAX,|limit|limit-self.at));
  out[..n].copy_from_slice(&self.bytes[self.at..self.at+n]);self.at+=n;self.largest=self.largest.max(n);Ok(n)
 }
}
#[derive(Default)]
struct Drain{bytes:Vec<u8>,fail_at:Option<usize>,largest:usize}
impl Write for Drain{
 fn write(&mut self,bytes:&[u8])->std::io::Result<usize>{
  if self.fail_at.is_some_and(|limit|self.bytes.len()>=limit){return Err(std::io::Error::other("Controlled owned-sink write failure"));}
  let n=bytes.len().min(self.fail_at.map_or(usize::MAX,|limit|limit-self.bytes.len()));self.bytes.extend_from_slice(&bytes[..n]);self.largest=self.largest.max(n);Ok(n)
 }
 fn flush(&mut self)->std::io::Result<()>{Ok(())}
}
#[test]fn fallible_streams_are_byte_exact_against_original_pinned_vectors(){
 let root=Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ruzstd-0.9.1");
 for (i,n)in[0,1,65535,65536,131071,131072,131073,262145,1048576].into_iter().enumerate(){
  let original=data(n);
  for(name,level)in[("raw",ruzstd::encoding::CompressionLevel::Uncompressed),("fast",ruzstd::encoding::CompressionLevel::Fastest)]{
   let expected=fs::read(Path::new(&root).join(format!("{i}-{name}.zst"))).unwrap();
   let mut encoder=ruzstd::encoding::FrameCompressor::new(level);
   encoder.set_source(Reader{bytes:&original,at:0,fail_at:None,largest:0});encoder.set_drain(Drain::default());
   encoder.try_compress().unwrap();
   let reader=encoder.take_source().unwrap();assert_eq!(reader.at,n);assert!(reader.largest<=65536);
   let drain=encoder.take_drain().unwrap();assert!(drain.largest<=256<<10);assert_eq!(drain.bytes,expected,"Preserve exact pinned frame bytes for source chunk boundaries");
   let mut decoded=Vec::new();std::io::Read::read_to_end(&mut ruzstd::decoding::StreamingDecoder::new(drain.bytes.as_slice()).unwrap(),&mut decoded).unwrap();assert_eq!(decoded,original);
  }
 }
}
#[test]fn fallible_source_and_sink_errors_return_without_panicking_and_reused_encoder_starts_fresh(){
 let original=data(262145);let expected=encode(&original,ruzstd::encoding::CompressionLevel::Fastest);
 let mut encoder=ruzstd::encoding::FrameCompressor::new(ruzstd::encoding::CompressionLevel::Fastest);
 for(source_fail,drain_fail)in[(Some(65536),None),(None,Some(1024))]{
  encoder.set_source(Reader{bytes:&original,at:0,fail_at:source_fail,largest:0});encoder.set_drain(Drain{fail_at:drain_fail,..Default::default()});
  let error=encoder.try_compress().unwrap_err();assert!(error.to_string().contains(if source_fail.is_some(){"retained-source"}else{"owned-sink"}));
  encoder.take_source();encoder.take_drain();
  encoder.set_source(Reader{bytes:&original,at:0,fail_at:None,largest:0});encoder.set_drain(Drain::default());
  encoder.try_compress().unwrap();encoder.take_source();let drain=encoder.take_drain().unwrap();assert_eq!(drain.bytes,expected);
 }
}

#[test]fn seek_streamed_zip_is_exact_to_legacy_headers_crc_entryorder_and_bytes(){
 let first=data(262145);let second=data(131073);
 let compressed=[encode(&first,ruzstd::encoding::CompressionLevel::Fastest),encode(&second,ruzstd::encoding::CompressionLevel::Fastest)];
 let mut legacy=crate::zip::ZipWriter::new();legacy.add("manifest.json",b"{}").unwrap();
 legacy.add("blobs/first.zst",&compressed[0]).unwrap();legacy.add("blobs/second.zst",&compressed[1]).unwrap();let expected=legacy.finish().unwrap();
 let mut output=Cursor::new(Vec::new());
 let mut zip=crate::zip::ZipStreamWriter::with_seek_names(&mut output,["manifest.json","blobs/first.zst","blobs/second.zst"]).unwrap();
 zip.add("manifest.json",b"{}").unwrap();
 for(name,bytes)in[("blobs/first.zst",&first),("blobs/second.zst",&second)]{
  zip.add_streamed(name,&mut|sink|{
   let mut encoder=ruzstd::encoding::FrameCompressor::new(ruzstd::encoding::CompressionLevel::Fastest);
   encoder.set_source(Reader{bytes,at:0,fail_at:None,largest:0});encoder.set_drain(sink);encoder.try_compress()
  }).unwrap();
 }
 zip.finish().unwrap();let actual=output.into_inner();assert_eq!(actual,expected);
 let parsed=crate::zip::ZipReader::new(&actual).unwrap();assert_eq!(parsed.read_by_name("blobs/first.zst",compressed[0].len()).unwrap(),compressed[0]);assert_eq!(parsed.read_by_name("blobs/second.zst",compressed[1].len()).unwrap(),compressed[1]);
 let mut no_seek=Vec::new();let mut zip=crate::zip::ZipStreamWriter::with_names(&mut no_seek,["entry"]).unwrap();
 assert!(zip.add_streamed("entry",&mut|sink|sink.write_all(b"refuse")).is_err());assert!(no_seek.is_empty());
}

#[test]fn streamed_zip_failure_through_actual_atomic_writer_keeps_previous_output_and_no_temp(){
 use std::panic::{catch_unwind,AssertUnwindSafe};
 let root=std::env::temp_dir().join(format!("pcraft-stream-blob-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
 fs::create_dir(&root).unwrap();let target=root.join("previous.pcraft");
 let result=catch_unwind(AssertUnwindSafe(||{
  fs::write(&target,b"previous saved bytes").unwrap();let original=data(262145);
  let error=crate::atomic_write_stream(&target,&mut|output|{
   let mut zip=crate::zip::ZipStreamWriter::with_seek_names(output,["blobs/source.zst"]).map_err(std::io::Error::other)?;
   zip.add_streamed("blobs/source.zst",&mut|sink|{
    let mut encoder=ruzstd::encoding::FrameCompressor::new(ruzstd::encoding::CompressionLevel::Fastest);
    encoder.set_source(Reader{bytes:&original,at:0,fail_at:Some(65536),largest:0});encoder.set_drain(sink);encoder.try_compress()
   }).map_err(std::io::Error::other)?;
   zip.finish().map_err(std::io::Error::other)
  }).unwrap_err();
  assert!(error.to_string().contains("retained-source"));assert_eq!(fs::read(&target).unwrap(),b"previous saved bytes");assert_eq!(fs::read_dir(&root).unwrap().count(),1);
 }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error);}
}

#[test]fn seek_patch_directory_and_callback_flush_faults_keep_actual_atomic_previous_output(){
 use std::io::{self,Seek,SeekFrom};
 struct Fault<'a>{inner:&'a mut dyn crate::atomic::WriteSeek,kind:&'static str,phase:u8,short:bool,fired:bool}
 impl Write for Fault<'_>{
  fn write(&mut self,bytes:&[u8])->io::Result<usize>{
   if self.kind=="patch"&&self.phase==1{
    if !self.short{self.short=true;return self.inner.write(&bytes[..bytes.len().min(7)])}
    self.fired=true;return Err(io::Error::other("Controlled patched-header short write"));
   }
   if self.kind=="directory"&&self.phase==2{
    self.fired=true;return Err(io::Error::other("Controlled final directory write"));
   }
   self.inner.write(bytes)
  }
  fn flush(&mut self)->io::Result<()>{
   if self.kind=="flush"{self.fired=true;return Err(io::Error::other("Controlled callback-owned sink flush"))}
   self.inner.flush()
  }
 }
 impl Seek for Fault<'_>{
  fn seek(&mut self,position:SeekFrom)->io::Result<u64>{
   if let SeekFrom::Start(at)=position{
    if at==0&&self.phase==0{
     if self.kind=="back"{self.fired=true;return Err(io::Error::other("Controlled header seek-back"))}
     self.phase=1;
    }else if self.phase==1{
     if self.kind=="forward"{self.fired=true;return Err(io::Error::other("Controlled payload seek-forward"))}
     self.phase=2;
    }
   }
   self.inner.seek(position)
  }
 }
 let root=std::env::temp_dir().join(format!("pcraft-seek-fault-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
 fs::create_dir(&root).unwrap();let target=root.join("previous.pcraft");
 let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
  for kind in ["back","patch","forward","directory","flush"]{
   fs::write(&target,b"previous exact bytes").unwrap();let mut fired=false;
   let failure=crate::atomic_write_stream(&target,&mut|output|{
    let mut fault=Fault{inner:output,kind,phase:0,short:false,fired:false};
    let attempt=(||{
     let mut zip=crate::zip::ZipStreamWriter::with_seek_names(&mut fault,["blob"]).map_err(io::Error::other)?;
     zip.add_streamed("blob",&mut|sink|sink.write_all(b"exact payload")).map_err(io::Error::other)?;
     zip.finish().map_err(io::Error::other)?;fault.flush()
    })();fired=fault.fired;attempt
   }).unwrap_err();
   assert!(fired,"Reach the intended {kind} fault, not an earlier refusal: {failure}");
   assert!(failure.to_string().contains("Controlled"),"{failure}");
   assert_eq!(fs::read(&target).unwrap(),b"previous exact bytes");
   assert_eq!(fs::read_dir(&root).unwrap().count(),1,"No owned partial temp may survive {kind}");
  }
 }));fs::remove_dir_all(&root).unwrap();assert!(!root.exists());if let Err(error)=result{std::panic::resume_unwind(error)}
}

#[test]fn sealed_positional_source_streams_exact_bytes_and_mutation_cannot_publish(){
 use std::sync::{Arc,Mutex,atomic::{AtomicUsize,Ordering}};
 struct Controlled{bytes:Mutex<Vec<u8>>,reads:AtomicUsize,largest:AtomicUsize}
 impl crate::zip::ReadAt for Controlled{
  fn len(&self)->usize{self.bytes.lock().unwrap().len()}
  fn read_at(&self,at:usize,out:&mut[u8])->std::io::Result<usize>{
   self.reads.fetch_add(1,Ordering::Relaxed);self.largest.fetch_max(out.len(),Ordering::Relaxed);
   let bytes=self.bytes.lock().unwrap();let available=bytes.get(at..).unwrap_or(&[]);let n=out.len().min(available.len()).min(997);
   out[..n].copy_from_slice(&available[..n]);Ok(n)
  }
 }
 let original=data(5<<20);
 let owner=Arc::new(Controlled{bytes:Mutex::new(original.clone()),reads:AtomicUsize::new(0),largest:AtomicUsize::new(0)});
 let sealed=crate::sealed_source::SealedSource::new(owner.clone()).unwrap();
 assert_eq!(sealed.len(),original.len());assert_eq!(sealed.hash(),blake3::hash(&original).to_hex().to_string());
 let mut output=Vec::new();sealed.encode_into(&mut output).unwrap();assert_eq!(output,encode(&original,ruzstd::encoding::CompressionLevel::Fastest));
 assert!(owner.largest.load(Ordering::Relaxed)<=65536);assert!(owner.reads.load(Ordering::Relaxed)>original.len()/65536);
 owner.bytes.lock().unwrap()[12345]^=1;
 let root=std::env::temp_dir().join(format!("pcraft-sealed-source-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
 fs::create_dir(&root).unwrap();let target=root.join("old.pcraft");
 let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
  fs::write(&target,b"previous checkpoint").unwrap();
  let failure=crate::atomic_write_stream(&target,&mut|out|{
   let mut zip=crate::zip::ZipStreamWriter::with_seek_names(out,["source"]).map_err(std::io::Error::other)?;
   zip.add_streamed("source",&mut|sink|sealed.encode_into(sink).map_err(std::io::Error::other)).map_err(std::io::Error::other)?;
   zip.finish().map_err(std::io::Error::other)
  }).unwrap_err();assert!(failure.to_string().contains("changed sealed"),"{failure}");
  assert_eq!(fs::read(&target).unwrap(),b"previous checkpoint");assert_eq!(fs::read_dir(&root).unwrap().count(),1);
 }));fs::remove_dir_all(&root).unwrap();if let Err(error)=result{std::panic::resume_unwind(error)}
 struct Oversized(AtomicUsize);
 impl crate::zip::ReadAt for Oversized{
  fn len(&self)->usize{(1<<30)+1}
  fn read_at(&self,_:usize,_:&mut[u8])->std::io::Result<usize>{self.0.fetch_add(1,Ordering::Relaxed);panic!("Refuse oversized source before any byte read")}
 }
 let oversized=Arc::new(Oversized(AtomicUsize::new(0)));
 assert!(crate::sealed_source::SealedSource::new(oversized.clone()).is_err());assert_eq!(oversized.0.load(Ordering::Relaxed),0);
}

#[test]fn streamed_blob_decoder_matches_byte_payloads_limits_and_preserves_sink_failures(){
 for n in [0,1,65535,65536,131073,1048576]{
  let raw=data(n);let encoded=encode(&raw,ruzstd::encoding::CompressionLevel::Fastest);
  let mut actual=Vec::new();assert_eq!(crate::decode_blob_stream(&mut encoded.as_slice(),n,"owned blob",&mut actual).unwrap(),n);assert_eq!(actual,raw);
  if n>0{
   let mut refused=Vec::new();assert!(crate::decode_blob_stream(&mut encoded.as_slice(),n-1,"owned blob",&mut refused).is_err());assert!(refused.len()<=n-1);
  }
  if n>1024{
   let mut denied=Drain{fail_at:Some(1024),..Default::default()};
   assert!(crate::decode_blob_stream(&mut encoded.as_slice(),n,"owned blob",&mut denied).unwrap_err().to_string().contains("owned-sink"));
   let mut truncated=&encoded[..encoded.len()-3];assert!(crate::decode_blob_stream(&mut truncated,n,"owned blob",&mut Vec::new()).is_err());
  }
 }
}

#[test]fn stream_source_default_refuses_before_any_allocating_fallback(){
 use crate::ByteSource;
 struct OnlyBytes;
 impl ByteSource for OnlyBytes{
  fn get(&self,_:&str,_:usize)->crate::Result<Vec<u8>>{panic!("Do not materialize bytes as a deferred-source fallback")}
 }
 let mut called=false;let failure=OnlyBytes.with_reader("blob",1<<30,&mut|_|{called=true;Ok(())}).unwrap_err();
 assert!(!called);assert!(matches!(failure,crate::FormatError::Unsupported(_)));
}
