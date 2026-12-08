//! Read-only Darwin process-birth identity for an already recorded stage owner.
//! PID absence is distinct from denied/unknown inspection; this never signals a process.
#[derive(Clone,Debug,PartialEq,Eq)]
pub struct ProcessBirth {
    pub pid:u32,
    pub start_seconds:u64,
    pub start_microseconds:u64,
    pub boot_id:String,
    /// Exact Windows FILETIME creation ticks; never reconstruct from rounded microseconds.
    pub creation_ticks:Option<u64>,
}
#[derive(Clone,Debug,PartialEq,Eq)]
pub enum ProcessStatus {
    Present(ProcessBirth),
    Absent { boot_id:String },
}
pub fn query(pid:u32)->Result<ProcessStatus,String>{
    if pid==0||pid>i32::MAX as u32{return Err("Inspect only a positive recorded process ID.".into());}
    #[cfg(target_os="macos")]
    {darwin::query(pid)}
    #[cfg(windows)]
    {windows::query(pid)}
    #[cfg(not(any(target_os="macos",windows)))]
    {Err("Qualify a precise process-birth bridge on this platform before source recovery.".into())}
}
#[cfg(any(target_os="macos",test))]
mod darwin {
    use super::{ProcessBirth,ProcessStatus};
    // Public SDK: sys/proc_info.h, PROC_PIDTBSDINFO (3), struct proc_bsdinfo.
    #[repr(C)]
    #[derive(Default)]
    struct BsdInfo {
        flags:u32,status:u32,exit_status:u32,pid:u32,parent:u32,
        uid:u32,gid:u32,real_uid:u32,real_gid:u32,saved_uid:u32,saved_gid:u32,reserved:u32,
        command:[i8;16],name:[i8;32],
        files:u32,process_group:u32,job_count:u32,device:u32,tty_group:u32,nice:i32,
        start_seconds:u64,start_microseconds:u64,
    }
    const SIZE:usize=136;
    const _:()=assert!(std::mem::size_of::<BsdInfo>()==SIZE);
    const _:()=assert!(std::mem::align_of::<BsdInfo>()==8);
    const _:()=assert!(std::mem::offset_of!(BsdInfo,pid)==12);
    const _:()=assert!(std::mem::offset_of!(BsdInfo,start_seconds)==120);
    const _:()=assert!(std::mem::offset_of!(BsdInfo,start_microseconds)==128);
    fn classify(bytes:i32,errno:i32)->Result<bool,String>{
        if bytes==SIZE as i32{return Ok(true);}
        if bytes==0&&errno==3{return Ok(false);} // Darwin ESRCH, verified against the SDK/native probe.
        if bytes==0&&matches!(errno,1|13){return Err("Process inspection was denied. Retain its source stage; do not infer exit.".into());}
        Err(format!("Precise process inspection is unknown ({bytes} bytes, OS error {errno}). Retain its stage."))
    }
    fn boot_text(bytes:&[u8])->Result<String,String>{
        let bytes=bytes.strip_suffix(&[0]).unwrap_or(bytes);
        if bytes.len()!=36||bytes.iter().enumerate().any(|(i,b)|if [8,13,18,23].contains(&i){*b!=b'-'}else{!b.is_ascii_hexdigit()}){return Err("Restore a complete boot-session UUID before process recovery.".into());}
        String::from_utf8(bytes.to_ascii_lowercase()).map_err(|_|"Restore an ASCII boot-session UUID.".into())
    }
    fn birth(info:BsdInfo,pid:u32,boot_id:String)->Result<ProcessStatus,String>{
        if info.pid!=pid||info.start_seconds==0||info.start_microseconds>=1_000_000{return Err("Retain the stage: the returned process birth or PID is incomplete.".into());}
        Ok(ProcessStatus::Present(ProcessBirth{pid,start_seconds:info.start_seconds,start_microseconds:info.start_microseconds,boot_id,creation_ticks:None}))
    }
    #[cfg(target_os="macos")]
    mod ffi {
        use std::ffi::{c_char,c_int,c_void};
        #[link(name="proc")]
        unsafe extern "C" {pub fn proc_pidinfo(pid:c_int,flavor:c_int,arg:u64,buffer:*mut c_void,size:c_int)->c_int;}
        #[link(name="System")]
        unsafe extern "C" {
            pub fn sysctlbyname(name:*const c_char,old:*mut c_void,size:*mut usize,new:*mut c_void,new_size:usize)->c_int;
            pub fn __error()->*mut c_int;
        }
    }
    #[cfg(target_os="macos")]
    pub(super) fn query(pid:u32)->Result<ProcessStatus,String>{
        let mut boot=[0u8;64];let mut length=boot.len();
        // Both calls write only bounded local buffers. No process mutation or file authority.
        let result=unsafe{ffi::sysctlbyname(c"kern.bootsessionuuid".as_ptr(),boot.as_mut_ptr().cast(),&mut length,std::ptr::null_mut(),0)};
        if result!=0{return Err(format!("Boot-session inspection is unavailable: {}. Retain the stage.",std::io::Error::last_os_error()));}
        let boot_id=boot_text(boot.get(..length).ok_or("Keep the boot-session response within its bounded buffer.")?)?;
        let mut info=BsdInfo::default();
        let (bytes,errno)=unsafe{*ffi::__error()=0;let bytes=ffi::proc_pidinfo(pid as i32,3,0,(&mut info as *mut BsdInfo).cast(),SIZE as i32);(bytes,*ffi::__error())};
        if !classify(bytes,errno)?{return Ok(ProcessStatus::Absent{boot_id});}
        birth(info,pid,boot_id)
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[cfg(target_os="macos")]
        #[test]fn actual_darwin_rust_bridge_returns_stable_current_process_birth(){
            let a=super::super::query(std::process::id()).unwrap();let b=super::super::query(std::process::id()).unwrap();assert_eq!(a,b);
            match a{super::super::ProcessStatus::Present(birth)=>{assert_eq!(birth.pid,std::process::id());assert!(birth.start_seconds>0);assert!(birth.creation_ticks.is_none());},_=>panic!("The actual live process must not be reported absent.")}
        }
        #[test]fn absent_is_not_denied_unknown_or_a_short_read(){
            assert_eq!(classify(136,0).unwrap(),true);assert_eq!(classify(0,3).unwrap(),false);
            for (bytes,errno) in [(0,0),(0,1),(0,13),(24,0),(135,0),(-1,3)]{assert!(classify(bytes,errno).is_err());}
        }
        #[test]fn boot_identity_is_complete_and_normalized_without_fallback(){
            assert_eq!(boot_text(b"A1234567-89AB-4CDE-8F01-234567890ABC\0").unwrap(),"a1234567-89ab-4cde-8f01-234567890abc");
            for text in [&b"pid-only"[..],&b"a1234567-89ab-4cde-8f01-234567890abz"[..],&b"a1234567_89ab-4cde-8f01-234567890abc"[..]]{assert!(boot_text(text).is_err());}
        }
        #[test]fn pid_and_microsecond_fields_must_match_the_recorded_process(){
            assert!(birth(BsdInfo{pid:7,start_seconds:12,start_microseconds:345_678,..Default::default()},7,"boot".into()).is_ok());
            assert!(birth(BsdInfo{pid:8,start_seconds:12,..Default::default()},7,"boot".into()).is_err());
            assert!(birth(BsdInfo{pid:7,start_microseconds:1_000_000,..Default::default()},7,"boot".into()).is_err());
        }
    }
}


// Windows boot GUID ABI: System Informer/phnt ntexapi.h,
// SYSTEM_BOOT_ENVIRONMENT_INFORMATION (class90). Resolve the optional NT
// reader dynamically and refuse unknown/short responses rather than infer exit.
#[cfg(any(windows,test))]
mod windows {
    #[repr(C)]
    #[derive(Default,Clone,Copy)]
    struct Guid { a:u32,b:u16,c:u16,d:[u8;8] }
    #[repr(C)]
    #[derive(Default)]
    struct BootEnvironment { id:Guid,firmware:u32,flags:u64 }
    const _:()=assert!(std::mem::size_of::<BootEnvironment>()==32);
    const _:()=assert!(std::mem::offset_of!(BootEnvironment,flags)==24);
    fn boot_text(value:&BootEnvironment,returned:u32)->Result<String,String>{
        if returned!=32||value.firmware>2||value.id.a==0&&value.id.b==0&&value.id.c==0&&value.id.d==[0;8] {
            return Err("Retain the stage: Windows returned no exact supported boot GUID witness.".into())
        }
        let g=value.id;
        Ok(format!("{:08x}-{:04x}-{:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",g.a,g.b,g.c,g.d[0],g.d[1],g.d[2],g.d[3],g.d[4],g.d[5],g.d[6],g.d[7]))
    }
    fn absent_open(error:i32)->Result<bool,String>{
        if error==87{return Ok(true)} // OpenProcess: nonexistent, already validated positive PID.
        Err(format!("Windows process inspection is denied or unknown (OS error {error}); retain its stage."))
    }
    fn creation_parts(ticks:u64)->Result<(u64,u64),String>{
        if ticks==0{return Err("Retain an exact nonzero Windows process creation FILETIME.".into())}
        Ok((ticks/10_000_000,(ticks%10_000_000)/10))
    }
    #[cfg(windows)]
    mod ffi {
        use std::{ffi::c_void,os::windows::io::RawHandle};
        #[repr(C)]#[derive(Default,Clone,Copy)]pub struct FileTime {pub low:u32,pub high:u32}
        #[link(name="kernel32")]
        unsafe extern "system" {
            pub fn GetModuleHandleW(name:*const u16)->RawHandle;
            pub fn GetProcAddress(module:RawHandle,name:*const u8)->*mut c_void;
            pub fn OpenProcess(access:u32,inherit:i32,pid:u32)->RawHandle;
            pub fn GetProcessTimes(process:RawHandle,creation:*mut FileTime,exit:*mut FileTime,kernel:*mut FileTime,user:*mut FileTime)->i32;
            pub fn WaitForSingleObject(handle:RawHandle,milliseconds:u32)->u32;
        }
    }
    #[cfg(windows)]
    pub(super) fn query(pid:u32)->Result<super::ProcessStatus,String>{
        use std::{ffi::c_void,io,os::windows::io::{AsRawHandle,FromRawHandle,OwnedHandle}};
        let name:Vec<u16>="ntdll.dll\0".encode_utf16().collect();
        let module=unsafe{ffi::GetModuleHandleW(name.as_ptr())};
        if module.is_null(){return Err(format!("Retain the stage: Windows NT reader is unavailable: {}",io::Error::last_os_error()))}
        let symbol=unsafe{ffi::GetProcAddress(module,b"NtQuerySystemInformation\0".as_ptr())};
        if symbol.is_null(){return Err("Retain the stage: Windows precise boot reader is unavailable.".into())}
        type Query=unsafe extern "system" fn(u32,*mut c_void,u32,*mut u32)->i32;
        let query:Query=unsafe{std::mem::transmute(symbol)};
        let mut boot=BootEnvironment::default();let mut returned=0;
        let status=unsafe{query(90,(&mut boot as *mut BootEnvironment).cast(),32,&mut returned)};
        if status<0{return Err(format!("Retain the stage: exact Windows boot inspection failed (NTSTATUS {status:#x})."))}
        let boot_id=boot_text(&boot,returned)?;
        // Query-only and wait rights; never terminate, mutate or elevate process access.
        let raw=unsafe{ffi::OpenProcess(0x1000|0x00100000,0,pid)};
        if raw.is_null(){
            if absent_open(io::Error::last_os_error().raw_os_error().unwrap_or(-1))?{
                return Ok(super::ProcessStatus::Absent{boot_id})
            }
            unreachable!()
        }
        // Successful OpenProcess returns one uniquely owned handle.
        let handle=unsafe{OwnedHandle::from_raw_handle(raw)};
        let mut creation=ffi::FileTime::default();let mut exit=creation;let mut kernel=creation;let mut user=creation;
        if unsafe{ffi::GetProcessTimes(handle.as_raw_handle(),&mut creation,&mut exit,&mut kernel,&mut user)}==0 {
            return Err(format!("Retain the stage: exact Windows process creation inspection failed: {}",io::Error::last_os_error()))
        }
        let ticks=u64::from(creation.low)|(u64::from(creation.high)<<32);
        let(seconds,micros)=creation_parts(ticks)?;
        match unsafe{ffi::WaitForSingleObject(handle.as_raw_handle(),0)}{
            0=>Ok(super::ProcessStatus::Absent{boot_id}), // Exact opened process object has exited.
            258=>Ok(super::ProcessStatus::Present(super::ProcessBirth{pid,start_seconds:seconds,start_microseconds:micros,boot_id,creation_ticks:Some(ticks)})),
            _=>Err(format!("Retain the stage: Windows process liveness is unknown: {}",io::Error::last_os_error())),
        }
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]fn unknown_or_denied_is_not_absent(){
            assert_eq!(absent_open(87).unwrap(),true);
            for code in [0,5,6,8,1168]{assert!(absent_open(code).is_err())}
        }
        #[test]fn boot_guid_and_size_are_exact(){
            let boot=BootEnvironment{id:Guid{a:0x12345678,b:0x1234,c:0x5678,d:[0x90,0xab,0xcd,0xef,0x01,0x23,0x45,0x67]},firmware:2,flags:0};
            assert_eq!(boot_text(&boot,32).unwrap(),"12345678-1234-5678-90ab-cdef01234567");
            assert!(boot_text(&boot,31).is_err());assert!(boot_text(&BootEnvironment::default(),32).is_err());
        }
        #[test]fn retained_filetime_keeps_submicrosecond_identity(){
            let a=133_000_000_001_234_561;let b=a+1;
            assert_eq!(creation_parts(a).unwrap(),creation_parts(b).unwrap());
            assert_ne!(a,b,"The response must retain exact ticks rather than compare these rounded fields.");
            assert!(creation_parts(0).is_err());
        }
        #[cfg(windows)]
        #[test]fn actual_current_process_has_stable_boot_and_exact_creation_ticks(){
            let a=query(std::process::id()).unwrap();let b=query(std::process::id()).unwrap();assert_eq!(a,b);
            match a{super::super::ProcessStatus::Present(birth)=>assert!(birth.creation_ticks.unwrap()>0),_=>panic!("Inspect the actual live current process, never infer it absent.")}
        }
    }
}
