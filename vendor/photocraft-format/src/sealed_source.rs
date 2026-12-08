//! Private experimental source descriptor. It never opens or publishes a filesystem path.
use std::{io::{self,Read,Write},sync::Arc};
use crate::{FormatError,zip::ReadAt};
const CHUNK:usize=64<<10;
const LIMIT:usize=1<<30;
pub struct SealedSource{
 source:Arc<dyn ReadAt+Send+Sync>,
 length:usize,
 hash:blake3::Hash,
}
struct SourceRead<'a>{owner:&'a SealedSource,at:usize,hash:blake3::Hasher}
impl Read for SourceRead<'_>{
 fn read(&mut self,out:&mut[u8])->io::Result<usize>{
  if self.owner.source.len()!=self.owner.length{return Err(io::Error::other("Preserve the sealed source length until its encoded checkpoint is durable."))}
  let n=out.len().min(CHUNK).min(self.owner.length-self.at);
  if n==0{return Ok(0)}
  let mut done=0;
  while done<n{
   let count=self.owner.source.read_at(self.at+done,&mut out[done..n])?;
   if count==0||count>n-done{return Err(io::Error::other("Read the entire checked sealed source; do not publish a truncated source."))}
   done+=count;
  }
  self.hash.update(&out[..n]);self.at+=n;Ok(n)
 }
}
impl SealedSource{
 pub fn new(source:Arc<dyn ReadAt+Send+Sync>)->Result<Self,FormatError>{
  let length=source.len();if length>LIMIT{return Err(FormatError::LimitExceeded("Keep the existing one-GiB Smart blob limit before hashing or compression.".into()))}
  let mut owner=Self{source,length,hash:blake3::hash(&[])};
  let mut reader=SourceRead{owner:&owner,at:0,hash:blake3::Hasher::new()};
  let mut bytes=[0;CHUNK];while reader.read(&mut bytes)?!=0{}
  owner.hash=reader.hash.finalize();Ok(owner)
 }
 pub fn new_checked(source:Arc<dyn ReadAt+Send+Sync>,expected_hash:&str)->Result<Self,FormatError>{
  let sealed=Self::new(source)?;
  if sealed.hash()!=expected_hash{return Err(FormatError::corrupt("Refuse a sealed Smart source that does not match its declared blob hash"))}
  Ok(sealed)
 }
 pub fn len(&self)->usize{self.length}
 pub fn hash(&self)->String{self.hash.to_hex().to_string()}
 pub fn encode_into(&self,out:&mut dyn Write)->Result<(),FormatError>{
  let _scratch=photocraft_raster::memory::try_reserve_operation(4<<20).map_err(FormatError::LimitExceeded)?;
  let mut encoder=ruzstd::encoding::FrameCompressor::new(ruzstd::encoding::CompressionLevel::Fastest);
  encoder.set_source(SourceRead{owner:self,at:0,hash:blake3::Hasher::new()});encoder.set_drain(out);
  encoder.try_compress()?;let reader=encoder.take_source().ok_or_else(||FormatError::corrupt("Keep the owned Smart source until compression finishes"))?;
  if reader.at!=self.length||reader.hash.finalize()!=self.hash{return Err(FormatError::corrupt("Refuse changed sealed Smart source bytes before checkpoint publication"))}
  Ok(())
 }
}

impl std::fmt::Debug for SealedSource{
 fn fmt(&self,f:&mut std::fmt::Formatter<'_>)->std::fmt::Result{f.debug_struct("SealedSource").field("length",&self.length).field("hash",&self.hash).finish()}
}
impl photocraft_doc::RetainedSmartBytes for SealedSource{
 fn len(&self)->usize{self.length}
 fn hash(&self)->String{self.hash()}
 fn read_at(&self,offset:usize,output:&mut[u8])->io::Result<usize>{self.source.read_at(offset,output)}
}
pub struct RetainedReadAt(pub Arc<dyn photocraft_doc::RetainedSmartBytes>);
impl ReadAt for RetainedReadAt{
 fn len(&self)->usize{self.0.len()}
 fn read_at(&self,offset:usize,out:&mut[u8])->io::Result<usize>{self.0.read_at(offset,out)}
}
impl SealedSource{
 pub fn from_retained(source:Arc<dyn photocraft_doc::RetainedSmartBytes>)->Result<Self,FormatError>{
  let length=source.len();if length>LIMIT{return Err(FormatError::LimitExceeded("Keep the existing one-GiB retained Smart source limit.".into()))}
  let hash=blake3::Hash::from_hex(source.hash()).map_err(|_|FormatError::corrupt("Keep a verified content hash for the retained Smart source"))?;
  Ok(Self{source:Arc::new(RetainedReadAt(source)),length,hash})
 }
}
pub fn retained_bytes(source:Arc<dyn photocraft_doc::RetainedSmartBytes>,max:usize)->Result<Vec<u8>,FormatError>{
 let owner=SealedSource::from_retained(source)?;
 if owner.length>max{return Err(FormatError::LimitExceeded("Use the owned stream writer instead of materializing a large retained Smart source.".into()))}
 let _working=photocraft_raster::memory::try_reserve_operation(owner.length as u64).map_err(FormatError::LimitExceeded)?;
 let mut data=Vec::new();data.try_reserve_exact(owner.length).map_err(|_|FormatError::LimitExceeded("Reserve the bounded retained source bytes before compatibility export.".into()))?;data.resize(owner.length,0);
 let mut reader=SourceRead{owner:&owner,at:0,hash:blake3::Hasher::new()};reader.read_exact(&mut data)?;
 if reader.hash.finalize()!=owner.hash{return Err(FormatError::corrupt("Refuse changed retained source bytes before compatibility export"))}
 Ok(data)
}

impl crate::zip::ReadAt for SealedSource{
 fn len(&self)->usize{self.length}
 fn read_at(&self,offset:usize,out:&mut[u8])->io::Result<usize>{self.source.read_at(offset,out)}
}
