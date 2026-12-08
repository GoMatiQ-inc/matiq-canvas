//! Exact Windows owned-file primitives; only already-held handles grant file authority.
//! ABI definitions follow Win32 FileBasic/Standard/Id info and ReOpenFile.
//! Unsupported filesystems/APIs fail closed; no path-based deletion fallback.
use std::io;
#[derive(Clone,Debug,PartialEq,Eq)]
pub struct Stat {
 pub dev:u64,pub ino:u64,pub volume:u64,pub id:[u8;16],pub len:u64,
 pub mtime_ns:i128,pub ctime_ns:i128,pub links:u32,pub attributes:u32,pub delete_pending:bool,
}
#[repr(C)]#[derive(Default,Clone,Copy,Debug,PartialEq,Eq)]
struct FileTime{low:u32,high:u32}
#[repr(C)]#[derive(Default)]
struct ByHandle{attributes:u32,creation:FileTime,access:FileTime,write:FileTime,volume:u32,size_high:u32,size_low:u32,links:u32,index_high:u32,index_low:u32}
#[repr(C)]#[derive(Default,Clone,Copy,PartialEq,Eq)]
struct Basic{creation:i64,access:i64,write:i64,change:i64,attributes:u32}
#[repr(C)]#[derive(Default)]
struct Standard{allocation:i64,end:i64,links:u32,delete_pending:u8,directory:u8}
#[repr(C)]#[derive(Default)]
struct FileId{volume:u64,id:[u8;16]}
const _:()=assert!(std::mem::size_of::<ByHandle>()==52);
const _:()=assert!(std::mem::size_of::<Basic>()==40);
const _:()=assert!(std::mem::size_of::<Standard>()==24);
const _:()=assert!(std::mem::size_of::<FileId>()==24);
fn unix_ns(ticks:i64)->i128{(i128::from(ticks)-116_444_736_000_000_000)*100}
#[cfg(windows)]
mod ffi{
 use std::{ffi::c_void,os::windows::io::RawHandle};
 #[link(name="kernel32")]
 unsafe extern "system"{
  pub fn GetFileInformationByHandle(file:RawHandle,info:*mut super::ByHandle)->i32;
  pub fn GetFileInformationByHandleEx(file:RawHandle,class:u32,info:*mut c_void,size:u32)->i32;
  pub fn SetFileInformationByHandle(file:RawHandle,class:u32,info:*const c_void,size:u32)->i32;
  pub fn ReOpenFile(file:RawHandle,access:u32,share:u32,flags:u32)->RawHandle;
 }
}
#[cfg(windows)]
pub fn stat(file:&std::fs::File)->io::Result<Stat>{
 use std::os::windows::io::AsRawHandle;
 let handle=file.as_raw_handle();
 let get=|class,size,ptr|if unsafe{ffi::GetFileInformationByHandleEx(handle,class,ptr,size)}==0{Err(io::Error::last_os_error())}else{Ok(())};
 let mut before=Basic::default();get(0,40,(&mut before as *mut Basic).cast())?;
 let mut old=ByHandle::default();if unsafe{ffi::GetFileInformationByHandle(handle,&mut old)}==0{return Err(io::Error::last_os_error())}
 let mut standard=Standard::default();get(1,24,(&mut standard as *mut Standard).cast())?;
 let mut id=FileId::default();get(18,24,(&mut id as *mut FileId).cast())?;
 let mut after=Basic::default();get(0,40,(&mut after as *mut Basic).cast())?;
 let len=u64::from(old.size_low)|(u64::from(old.size_high)<<32);
 if before!=after||standard.end<0||standard.end as u64!=len||standard.links!=old.links||id.id==[0;16]{
  return Err(io::Error::other("Retain the owned Windows file: its complete handle identity changed during inspection."))
 }
 Ok(Stat{dev:u64::from(old.volume),ino:u64::from(old.index_low)|(u64::from(old.index_high)<<32),volume:id.volume,id:id.id,len,mtime_ns:unix_ns(after.write),ctime_ns:unix_ns(after.change),links:standard.links,attributes:after.attributes,delete_pending:standard.delete_pending!=0})
}
#[cfg(windows)]
pub fn reopen(file:&std::fs::File,write:bool)->io::Result<std::fs::File>{
 use std::os::windows::io::{AsRawHandle,FromRawHandle,RawHandle};
 let access=if write{0xc0000000}else{0x80000000}; // Explicit synchronous generic read(/write), never append.
 let handle=unsafe{ffi::ReOpenFile(file.as_raw_handle(),access,7,0)};
 if handle == -1isize as RawHandle{return Err(io::Error::last_os_error())}
 Ok(unsafe{std::fs::File::from_raw_handle(handle)})
}
#[cfg(windows)]
pub fn unlink_on_close(file:&std::fs::File)->io::Result<()>{
 use std::os::windows::io::AsRawHandle;
 let flags=3u32; // FILE_DISPOSITION_DELETE | FILE_DISPOSITION_POSIX_SEMANTICS.
 if unsafe{ffi::SetFileInformationByHandle(file.as_raw_handle(),21,(&flags as *const u32).cast(),4)}==0{return Err(io::Error::last_os_error())}
 Ok(())
}

// The full-size query reads the already held synchronous file's own volume,
// including the caller's quota availability; a renamed namespace cannot redirect it.
// Windows SDK: NtQueryVolumeInformationFile, FileFsFullSizeInformation (7).
#[repr(C)]#[derive(Default)]
struct FullSize{total:i64,available:i64,actual:i64,sectors:u32,bytes:u32}
const _:()=assert!(std::mem::size_of::<FullSize>()==32);
fn full_size(value:&FullSize)->io::Result<(u64,u64)>{
 if value.total<=0||value.available<0||value.available>value.total||value.sectors==0||value.bytes==0{return Err(io::Error::other("Confirm exact positive owned scratch volume counters."))}
 let unit=u64::from(value.sectors).checked_mul(u64::from(value.bytes)).ok_or_else(||io::Error::other("Retain bounded owned scratch allocation units."))?;
 let total=(value.total as u64).checked_mul(unit).ok_or_else(||io::Error::other("Retain bounded owned scratch volume bytes."))?;
 let available=(value.available as u64).checked_mul(unit).ok_or_else(||io::Error::other("Retain bounded owned scratch availability."))?;
 Ok((available,total))
}
#[cfg(windows)]
pub fn volume_space(file:&std::fs::File)->io::Result<(u64,u64)>{
 use std::{ffi::c_void,os::windows::io::{AsRawHandle,RawHandle}};
 #[repr(C)]#[derive(Default)]struct IoStatus{status:usize,information:usize}
 #[link(name="ntdll")]
 unsafe extern "system"{fn NtQueryVolumeInformationFile(file:RawHandle,status:*mut IoStatus,info:*mut c_void,length:u32,class:u32)->i32;}
 let mut status=IoStatus::default();let mut size=FullSize::default();
 let result=unsafe{NtQueryVolumeInformationFile(file.as_raw_handle(),&mut status,(&mut size as *mut FullSize).cast(),32,7)};
 if result!=0||status.status!=0||status.information!=32{return Err(io::Error::other(format!("Retain owned scratch: exact handle-volume query failed ({result:#x}, {} bytes).",status.information)))}
 full_size(&size)
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn windows_filetime_keeps_signed_epoch_and_full_100ns_precision(){
  assert_eq!(unix_ns(116_444_736_000_000_000),0);assert_eq!(unix_ns(116_444_736_000_000_001),100);assert_eq!(unix_ns(116_444_735_999_999_999),-100);
 }
 #[test]fn scratch_space_uses_checked_exact_caller_volume_bytes(){
  let v=FullSize{total:200,available:50,actual:100,sectors:8,bytes:512};
  assert_eq!(full_size(&v).unwrap(),(204800,819200));
  for v in [FullSize::default(),FullSize{total:1,available:2,sectors:1,bytes:1,..Default::default()},FullSize{total:i64::MAX,available:1,sectors:u32::MAX,bytes:u32::MAX,..Default::default()}]{assert!(full_size(&v).is_err())}
 }
}
