// Private capability-owned Smart source prototype; no public admission change.
// Reuses the exact pinned PSD FileSource/ReadAt and existing I/O signature policy.
use std::{fs::File,io::Write};
use photocraft_psd::{FileSource,ReadAt};
use photocraft_io::FileIdentity;
const CHUNK:usize=64<<10;
const EXISTING_BLOB_LIMIT:u64=1<<30;
const SOURCE_FD_LIMIT:usize=64;
static SOURCE_FDS:std::sync::atomic::AtomicUsize=std::sync::atomic::AtomicUsize::new(0);
const SOURCE_BYTES_LIMIT:u64=2<<30;
static SOURCE_BYTES:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);
#[derive(Debug)]
pub struct SourceBytes(u64);
impl Drop for SourceBytes{
 fn drop(&mut self){let before=SOURCE_BYTES.fetch_sub(self.0,std::sync::atomic::Ordering::AcqRel);debug_assert!(before>=self.0)}
}
pub fn reserve_source_bytes(bytes:u64)->Result<SourceBytes,String>{
 SOURCE_BYTES.fetch_update(std::sync::atomic::Ordering::AcqRel,std::sync::atomic::Ordering::Acquire,|used|used.checked_add(bytes).filter(|n|*n<=SOURCE_BYTES_LIMIT))
  .map_err(|_|"Release prior retained Smart sources before exceeding the process-wide two-GiB anonymous-source allowance.".to_owned())?;
 Ok(SourceBytes(bytes))
}
pub fn remaining_source_bytes()->u64{SOURCE_BYTES_LIMIT.saturating_sub(SOURCE_BYTES.load(std::sync::atomic::Ordering::Acquire))}
#[derive(Debug)]
pub struct SourceSlot{_private:()}
impl Drop for SourceSlot{
 fn drop(&mut self){let before=SOURCE_FDS.fetch_sub(1,std::sync::atomic::Ordering::AcqRel);debug_assert!(before>0)}
}
pub fn reserve_source_slots(count:usize)->Result<Vec<SourceSlot>,String>{
 SOURCE_FDS.fetch_update(std::sync::atomic::Ordering::AcqRel,std::sync::atomic::Ordering::Acquire,|used|used.checked_add(count).filter(|total|*total<=SOURCE_FD_LIMIT))
  .map_err(|_|"Keep at most64 distinct retained Smart source descriptors; release the prior owner before opening more.".to_owned())?;
 Ok((0..count).map(|_|SourceSlot{_private:()}).collect())
}

#[derive(Debug)]
pub struct OwnedBlob {
 source:FileSource,
 observed:FileIdentity,
 length:u64,
 content_hash:[u8;32],
 // Drop the actual FileSource before releasing its byte and descriptor admission.
 _bytes:SourceBytes,
 slot:Option<SourceSlot>,
}
impl OwnedBlob {
 // The caller must transfer ONLY its sealed staging file after closing the writer
 // and unlinking that owned Unix entry. Never consume an original/user/store file.
 pub fn from_owned_sealed_file(file:File)->Result<Self,String>{
  let slot=reserve_source_slots(1)?.pop().unwrap();Self::from_owned_sealed_file_with_slot(file,slot)
 }
 pub fn from_owned_sealed_file_with_slot(file:File,slot:SourceSlot)->Result<Self,String>{
  let mut result=Self::open_sealed(file)?;result.slot=Some(slot);Ok(result)
 }
 fn open_sealed(file:File)->Result<Self,String>{
  let m=file.metadata().map_err(|e|e.to_string())?;
  if !m.is_file()||m.len()>EXISTING_BLOB_LIMIT{return Err("Keep the existing regular-file one-GiB Smart blob admission.".into());}
  #[cfg(unix)]{
   use std::os::unix::fs::MetadataExt;
   if m.nlink()!=0{return Err("Seal only the owned anonymous Smart staging file before retaining its descriptor.".into());}
  }
  #[cfg(windows)]{
   let stat=photocraft_raster::owned_windows::stat(&file).map_err(|e|e.to_string())?;
   if stat.links!=0||stat.attributes&0x410!=0{return Err("Retain only the exact plain anonymous owned Windows Smart source.".into())}
  }
  let bytes=reserve_source_bytes(m.len())?;
  let observed=FileIdentity::of_handle(&file).map_err(|e|e.to_string())?;
  let source=FileSource::new(file).map_err(|e|e.to_string())?;
  let mut result=Self{source,observed,length:m.len(),content_hash:[0;32],_bytes:bytes,slot:None};
  let mut hasher=blake3::Hasher::new();let mut bytes=[0;CHUNK];let mut at=0;
  while at<result.length {
   let n=usize::try_from((result.length-at).min(CHUNK as u64)).unwrap();
   result.read_exact_at(at,&mut bytes[..n])?;hasher.update(&bytes[..n]);at+=n as u64;
  }
  result.content_hash=*hasher.finalize().as_bytes();Ok(result)
 }
 pub fn read_exact_at(&self,offset:u64,bytes:&mut[u8])->Result<(),String>{
  if offset.checked_add(bytes.len() as u64).is_none_or(|end|end>self.length){return Err("Read a complete bounded range inside the retained Smart blob.".into());}
  if FileIdentity::of_handle(self.source.file()).map_err(|e|e.to_string())?!=self.observed{return Err("Preserve the retained Smart source: its opened descriptor changed.".into());}
  for (index,part) in bytes.chunks_mut(CHUNK).enumerate(){
   self.source.read_at(offset+(index*CHUNK) as u64,part).map_err(|e|e.to_string())?;
  }
  if FileIdentity::of_handle(self.source.file()).map_err(|e|e.to_string())?!=self.observed{return Err("Preserve the retained Smart source: it changed during decoding.".into());}
  Ok(())
 }
 // The caller supplies an existing capability-owned/atomic format sink.
 // No path, reopen, implicit link, unlink or publication authority is introduced.
 pub fn copy_to(&self,out:&mut dyn Write)->Result<(),String>{
  let mut hasher=blake3::Hasher::new();let mut bytes=[0;CHUNK];let mut at=0;
  while at<self.length{
   let n=usize::try_from((self.length-at).min(CHUNK as u64)).unwrap();
   self.read_exact_at(at,&mut bytes[..n])?;hasher.update(&bytes[..n]);
   out.write_all(&bytes[..n]).map_err(|e|e.to_string())?;at+=n as u64;
  }
  if hasher.finalize().as_bytes()!=&self.content_hash{return Err("Refuse changed Smart blob bytes before publishing their checkpoint.".into());}
  Ok(())
 }
}
// Follow-on: implement the pinned ReadAt adapter using the same read_exact_at.
// The document must own Arc<OwnedBlob>; format writer borrows it only while saving.
// Native zstd/CRC byte parity, session undo/history clone and decoder tests remain required.

impl photocraft_psd::ReadAt for OwnedBlob {
 fn len(&self)->u64{self.length}
 fn read_at(&self,offset:u64,bytes:&mut[u8])->photocraft_psd::Result<()>{
  self.read_exact_at(offset,bytes).map_err(photocraft_psd::PsdError::Read)
 }
}
impl photocraft_format::zip::ReadAt for OwnedBlob {
 fn len(&self)->usize{self.length as usize}
 fn read_at(&self,offset:usize,bytes:&mut[u8])->std::io::Result<usize>{
  self.read_exact_at(offset as u64,bytes).map_err(std::io::Error::other)?;Ok(bytes.len())
 }
}
