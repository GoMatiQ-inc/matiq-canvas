//! Recovery of one capability-owned output. No path is reopened with ambient authority.
use super::{AuthorizedWorkspace,request_path,written_kind,holds_image,rename_in,remove_file_in,file_error};
use cap_std::fs::{Dir,OpenOptions};
use photocraft_format::atomic::{self,StreamWriter,RenameRetry};
use photocraft_io::FileIdentity;
use std::{fs::File,io,path::{Path,PathBuf},sync::{Arc,TryLockError}};
use crate::AutomationError;

pub(super) enum PendingWrite {
    Temp { path:PathBuf, parent:Arc<Dir>, file:Option<File>, identity:Option<FileIdentity>, removed:bool, held:Vec<Dir> },
    Publication { parent:Arc<Dir> },
}

/// Rust-only phase notifications for testing owned output failures. They grant no paths;
/// actual namespace operations remain inside the capability implementation.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum OutputStage { SyncFile, Rename, AfterRename, Remove, OpenDirectory, SyncDirectory }
pub trait OutputHooks {
    fn stage(&self,_stage:OutputStage)->io::Result<()>{Ok(())}
    fn close(&self,file:&mut Option<File>)->io::Result<()>{drop(file.take());Ok(())}
}
pub(super) struct RealWrite;
impl OutputHooks for RealWrite {}

fn open_directory(parent:&Dir)->io::Result<File>{
    #[cfg(not(windows))]
    {parent.open(".").map(|file|file.into_std())}
    #[cfg(windows)]
    {
        use cap_std::fs::OpenOptionsExt;
        let mut options=OpenOptions::new();
        options.access_mode(0x0002).custom_flags(0x02000000);
        parent.open_with(".",&options).map(|file|file.into_std())
    }
}

fn sync_parent(io:&dyn OutputHooks,parent:&Dir)->io::Result<()>{
    let opened=io.stage(OutputStage::OpenDirectory).and_then(|()|open_directory(parent));
    match opened{
        Ok(file)=>atomic::dir_synced(io.stage(OutputStage::SyncDirectory).and_then(|()|atomic::sync_file(&file))),
        Err(error)=>Err(error),
    }
}

fn close_owned(io:&dyn OutputHooks,state:&mut PendingWrite)->io::Result<()>{
    if let PendingWrite::Temp{file,identity,..}=state{
        if let Some(opened)=file.as_ref(){
            let current=FileIdentity::of_handle(opened)?;
            if identity.as_ref().is_some_and(|expected|expected!=&current){return Err(io::Error::other("Keep the changed owned output descriptor; its recorded identity no longer matches"));}
            if identity.is_none(){*identity=Some(current);}
        }
        io.close(file)?;
        if file.is_some(){return Err(io::Error::other("Keep the native output until its exact descriptor is confirmed closed"));}
    }
    Ok(())
}

fn same_temporary(expected:&FileIdentity,metadata:&cap_std::fs::Metadata)->io::Result<bool>{
    if !metadata.is_file()||metadata.file_type().is_symlink(){return Ok(false);}
    let same=expected.len==metadata.len()&&expected.modified==metadata.modified()?.into_std();
    #[cfg(unix)]
    {
        use cap_std::fs::MetadataExt;
        Ok(same&&expected.dev==metadata.dev()&&expected.ino==metadata.ino()&&expected.ctime_secs==metadata.ctime()&&expected.ctime_nanos==metadata.ctime_nsec())
    }
    #[cfg(not(unix))]
    {Ok(same)}
}

fn confirm_temporary(dir:&Dir,path:&Path,identity:Option<&FileIdentity>)->io::Result<()>{
    let metadata=dir.symlink_metadata(path)?;
    let identity=identity.ok_or_else(||io::Error::other("Keep the native temporary until its exact ownership is known"))?;
    #[cfg(windows)]let exact={
        use cap_std::fs::OpenOptionsExt;
        let mut options=OpenOptions::new();options.read(true).custom_flags(0x00200000);
        let held=dir.open_with(path,&options)?.into_std();
        FileIdentity::of_handle(&held)?==*identity
    };
    #[cfg(not(windows))]let exact=same_temporary(identity,&metadata)?;
    if !exact{
        return Err(io::Error::other("Keep the changed native temporary; its exact regular-file ownership no longer matches"));
    }
    Ok(())
}

fn recover(io:&dyn OutputHooks,pending:&mut Option<PendingWrite>)->io::Result<()>{
    #[cfg(windows)]{return recover_windows(io,pending);}
    #[cfg(not(windows))]{
    let Some(state)=pending.as_mut() else{return Ok(())};
    close_owned(io,state)?;
    match state {
        PendingWrite::Temp{path,parent,identity,removed,..}=>{
            let leaf=path.file_name().ok_or_else(||io::Error::other("Retain the exact native temporary name"))?;
            if !*removed{
                match parent.symlink_metadata(leaf){
                    Err(error) if error.kind()==io::ErrorKind::NotFound=>{},
                    Err(error)=>return Err(error),
                    Ok(_)=>{
                        confirm_temporary(parent,Path::new(leaf),identity.as_ref())?;
                        io.stage(OutputStage::Remove)?;
                        confirm_temporary(parent,Path::new(leaf),identity.as_ref())?;
                        remove_file_in(parent,Path::new(leaf))?;
                    }
                }
                *removed=true;
            }
            sync_parent(io,parent)?;
        }
        PendingWrite::Publication{parent}=>sync_parent(io,parent)?,
    }
    *pending=None;
    Ok(())

    }
}

#[cfg(windows)]
fn recover_windows(io:&dyn OutputHooks,pending:&mut Option<PendingWrite>)->io::Result<()>{
    let Some(state)=pending.as_mut()else{return Ok(())};
    match state{
        PendingWrite::Publication{parent}=>sync_parent(io,parent)?,
        PendingWrite::Temp{path,parent,file,identity,removed,..}=>{
            if !*removed{
                let leaf=path.file_name().ok_or_else(||io::Error::other("Retain the exact owned Windows temporary name."))?;
                if file.is_none(){
                    use cap_std::fs::OpenOptionsExt;
                    let mut options=OpenOptions::new();options.access_mode(0x80010000).share_mode(7).custom_flags(0x00200000);
                    let opened=parent.open_with(leaf,&options)?.into_std();
                    if identity.as_ref()!=Some(&FileIdentity::of_handle(&opened)?){return Err(io::Error::other("Preserve the replaced Windows temporary; never remove an unowned file."))}
                    *file=Some(opened);
                }
                let opened=file.as_ref().unwrap();
                let current=FileIdentity::of_handle(opened)?;
                if identity.as_ref().is_some_and(|expected|expected!=&current){return Err(io::Error::other("Retain the changed owned Windows descriptor before cleanup."))}
                *identity=Some(current);
                // A missing/moved namespace is unknown while the exact descriptor is
                // still held. Restore it; never infer unlink or remove a foreign leaf.
                confirm_temporary(parent,Path::new(leaf),identity.as_ref())?;
                io.stage(OutputStage::Remove)?;
                photocraft_raster::owned_windows::unlink_on_close(opened)?;
                *removed=true;*identity=None;
            }
        }
    }
    close_owned(io,state)?;
    if let PendingWrite::Temp{parent,..}=state{sync_parent(io,parent)?;}
    *pending=None;Ok(())
}

fn cleanup_error(path:&str,error:io::Error)->AutomationError{
    AutomationError::Io(format!("Native output cleanup needs recovery for `{path}`: {error}. Keep Canvas open and retry owned output recovery before releasing its files."))
}

pub(super) fn retry(workspace:&AuthorizedWorkspace)->Result<(),AutomationError>{
    let mut state=match workspace.pending_write.try_lock(){
        Ok(state)=>state,
        Err(TryLockError::Poisoned(state))=>state.into_inner(),
        Err(TryLockError::WouldBlock)=>return Err(AutomationError::Io("Wait for the active owned native output before retrying cleanup.".into())),
    };
    recover(&RealWrite,&mut state).map_err(|error|cleanup_error("retained native output",error))?;
    workspace.pending_write.clear_poison();
    Ok(())
}

pub(super) fn write(workspace:&AuthorizedWorkspace,path:&str,write:&mut StreamWriter<'_>)->Result<(),AutomationError>{
    write_with(workspace,path,write,&RealWrite)
}

pub(super) fn write_with(workspace:&AuthorizedWorkspace,path:&str,write:&mut StreamWriter<'_>,io:&dyn OutputHooks)->Result<(),AutomationError>{
    let relative=request_path(path,workspace.write.as_ref())?;
    let root=workspace.write.as_ref().ok_or_else(||AutomationError::BadRequest("automation filesystem access is not granted: write authority is absent".into()))?;
    let mut pending=match workspace.pending_write.try_lock(){
        Ok(state)=>state,
        Err(TryLockError::Poisoned(state))=>state.into_inner(),
        Err(TryLockError::WouldBlock)=>return Err(AutomationError::Io("Wait for the active owned native output before writing another file.".into())),
    };
    recover(io,&mut pending).map_err(|error|cleanup_error(path,error))?;
    workspace.pending_write.clear_poison();
    photocraft_raster::spill::owned_health().map_err(AutomationError::Io)?;
    let leaf=relative.file_name().map(|n|n.to_string_lossy().into_owned()).unwrap_or_default();
    let exists=root.dir.symlink_metadata(&relative).is_ok();
    if exists&&root.dir.metadata(&relative).is_ok_and(|m|!m.is_file()){
        return Err(AutomationError::BadRequest(format!("automation write refused: `{path}` already exists and is not a regular file")));
    }
    if exists&&!written_kind(&leaf)&&!holds_image(&root.dir,&relative){
        return Err(AutomationError::BadRequest(format!("automation write refused: `{path}` already exists and is not an image or document file PhotoCraft writes; save to a new name")));
    }
    let parent=relative.parent().filter(|p|!p.as_os_str().is_empty()).unwrap_or(Path::new(".")).to_owned();
    let parent=Arc::new(root.dir.open_dir(&parent).map_err(|error|file_error("open output parent",path,error))?);
    let temp=relative.parent().unwrap_or(Path::new("")).join(atomic::temp_name(&leaf));
    let mut options=OpenOptions::new();options.write(true).create_new(true);
        #[cfg(windows)]{use cap_std::fs::OpenOptionsExt;options.access_mode(0x40010080).share_mode(7);}
    let temp_leaf=temp.file_name().ok_or_else(||AutomationError::BadRequest("Retain the exact native temporary name.".into()))?;
    let file=parent.open_with(temp_leaf,&options).map_err(|error|file_error("write",path,error))?.into_std();
    *pending=Some(PendingWrite::Temp{path:temp.clone(),parent:parent.clone(),file:Some(file),identity:None,removed:false,held:Vec::new()});
    let written=if let Some(PendingWrite::Temp{file:Some(file),..})=pending.as_mut(){
        let encoded=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||write(file)))
            .unwrap_or_else(|_|Err(io::Error::other("Native output encoding panicked; preserve the previous file and recover the owned output")));
        encoded.and_then(|()|{
            photocraft_raster::spill::owned_health().map_err(io::Error::other)?;
            #[cfg(unix)]
            if let Ok(old)=root.dir.open(&relative){
                use std::os::fd::AsFd;
                let old=old.into_std();
                let _=atomic::meta::copy_xattrs(old.as_fd(),file.as_fd());
                let _=atomic::meta::copy_created_file(&old,file);
            }
            io.stage(OutputStage::SyncFile)?;
            atomic::sync_file(file)
        })
    }else{Err(io::Error::other("Retain the owned native output descriptor before writing"))};
    if let Err(error)=written{
        return match recover(io,&mut pending){
            Ok(())=>Err(file_error("write",path,error)),
            Err(cleanup)=>Err(cleanup_error(path,io::Error::other(format!("write failed: {error}; recovery failed: {cleanup}")))),
        };
    }
    if let Some(state)=pending.as_mut(){close_owned(io,state).map_err(|error|cleanup_error(path,error))?;}
    let renamed=io.stage(OutputStage::Rename).and_then(|()|{
        if let Some(PendingWrite::Temp{identity,..})=pending.as_ref(){confirm_temporary(&root.dir,&temp,identity.as_ref())?;}
        atomic::retry_rename(RenameRetry::platform(),||rename_in(root,&temp,&relative))
    });
    if let Err(error)=renamed{
        return match recover(io,&mut pending){
            Ok(())=>Err(file_error("confirm native publication; the requested target may have changed",path,error)),
            Err(cleanup)=>Err(cleanup_error(path,io::Error::other(format!("publication failed: {error}; recovery failed: {cleanup}")))),
        };
    }
    *pending=Some(PendingWrite::Publication{parent});
    io.stage(OutputStage::AfterRename).map_err(|error|cleanup_error(path,error))?;
    recover(io,&mut pending).map_err(|error|AutomationError::Io(format!("Native output `{path}` was written, but its directory publication is unconfirmed: {error}. Keep the document open and retry owned output recovery; do not replay the rename.")))?;
    Ok(())
}


#[cfg(any(unix,windows))]
#[derive(Clone,Copy,Debug)]
pub struct SourceStageIdentity{pub dev:u64,pub ino:u64,pub mtime_ns:i128,pub ctime_ns:i128}
#[cfg(any(unix,windows))]
pub(super) fn seal_with(workspace:&AuthorizedWorkspace,path:&str,max_bytes:u64,write:&mut StreamWriter<'_>,io:&dyn OutputHooks)->Result<File,AutomationError>{
    seal_inner(workspace,path,max_bytes,None,write,io)
}
#[cfg(any(unix,windows))]
pub(super) fn seal_precreated(workspace:&AuthorizedWorkspace,path:&str,max_bytes:u64,expected:SourceStageIdentity,write:&mut StreamWriter<'_>,io:&dyn OutputHooks)->Result<File,AutomationError>{
    seal_inner(workspace,path,max_bytes,Some(expected),write,io)
}
#[cfg(any(unix,windows))]
fn open_source_stage(root:&super::RootCapability,path:&str,relative:&Path,expected:Option<SourceStageIdentity>,read:bool)->Result<(Arc<Dir>,File,Vec<Dir>),AutomationError>{
    #[cfg(unix)]use cap_std::fs::MetadataExt;
    #[cfg(unix)]use std::os::unix::fs::MetadataExt as StdMetadataExt;
    #[cfg(unix)]let mut parent=root.dir.clone();
    #[cfg(unix)]
    for component in relative.parent().unwrap_or(Path::new("")).components(){
        let leaf=Path::new(component.as_os_str());
        let observed=parent.symlink_metadata(leaf).map_err(|e|file_error("inspect source-stage parent",path,e))?;
        if !observed.is_dir()||observed.file_type().is_symlink(){return Err(AutomationError::BadRequest("Use only existing plain owned source-stage directories.".into()))}
        let next=Arc::new(parent.open_dir(leaf).map_err(|e|file_error("open source-stage parent",path,e))?);
        let opened=next.dir_metadata().map_err(|e|file_error("bind source-stage parent",path,e))?;
        let current=parent.symlink_metadata(leaf).map_err(|e|file_error("confirm source-stage parent",path,e))?;
        if current.file_type().is_symlink()||!current.is_dir()||observed.dev()!=opened.dev()||observed.ino()!=opened.ino()||current.dev()!=opened.dev()||current.ino()!=opened.ino(){
            return Err(AutomationError::BadRequest("Keep the exact source-stage directory identity stable before creation.".into()))
        }
        parent=next;
    }
    #[cfg(windows)]let held=super::pinned_directory_chain(root,relative.parent().unwrap_or(Path::new(""))).map_err(|e|file_error("pin source-stage ancestors",path,e))?;
    #[cfg(windows)]let parent=match held.last(){Some(dir)=>Arc::new(dir.try_clone().map_err(|e|file_error("retain source-stage parent",path,e))?),None=>root.dir.clone()};
    #[cfg(unix)]let held=Vec::new();
    let leaf=relative.file_name().ok_or_else(||AutomationError::BadRequest("Provide one owned stage filename.".into()))?;
    if expected.is_some(){
        let metadata=parent.symlink_metadata(leaf).map_err(|e|file_error("inspect precreated source stage",path,e))?;
        if !metadata.is_file()||metadata.file_type().is_symlink(){return Err(AutomationError::BadRequest("Preserve an unidentified or symlinked source-stage leaf.".into()))}
    }
    let mut options=OpenOptions::new();options.write(true).read(read);
    #[cfg(windows)]{use cap_std::fs::OpenOptionsExt;options.access_mode(0xc0010000).share_mode(7).custom_flags(0x00200000);}
    if expected.is_none(){options.create_new(true);}
    let file=parent.open_with(leaf,&options).map_err(|e|file_error("open exact source stage; preserve any existing entry",path,e))?.into_std();
    if let Some(expected)=expected{
        let metadata=file.metadata().map_err(|e|file_error("bind precreated source stage",path,e))?;
        #[cfg(unix)]let exact=metadata.nlink()==1&&metadata.dev()==expected.dev&&metadata.ino()==expected.ino
            &&metadata.mtime()as i128*1_000_000_000+metadata.mtime_nsec()as i128==expected.mtime_ns
            &&metadata.ctime()as i128*1_000_000_000+metadata.ctime_nsec()as i128==expected.ctime_ns;
        #[cfg(windows)]let exact={let stat=photocraft_raster::owned_windows::stat(&file).map_err(|e|file_error("inspect exact Windows source witness",path,e))?;
            stat.links==1&&stat.dev==expected.dev&&stat.ino==expected.ino&&stat.mtime_ns==expected.mtime_ns&&stat.ctime_ns==expected.ctime_ns&&stat.attributes&0x400==0&&!stat.delete_pending};
        if !metadata.is_file()||metadata.len()!=0||!exact{
            return Err(AutomationError::BadRequest("Keep the exact empty single-link source-stage witness; no file was written.".into()))
        }
        let identity=FileIdentity::of_handle(&file).map_err(|e|file_error("bind source-stage descriptor",path,e))?;
        confirm_temporary(&parent,Path::new(leaf),Some(&identity)).map_err(|e|file_error("confirm precreated source-stage leaf",path,e))?;
    }
    Ok((parent,file,held))
}

#[cfg(any(unix,windows))]
fn seal_inner(workspace:&AuthorizedWorkspace,path:&str,max_bytes:u64,expected:Option<SourceStageIdentity>,write:&mut StreamWriter<'_>,io:&dyn OutputHooks)->Result<File,AutomationError>{
    use std::io::{Seek,SeekFrom,Write};
    #[cfg(unix)]use std::os::unix::fs::MetadataExt as StdMetadataExt;
    photocraft_raster::spill::owned_health().map_err(AutomationError::Io)?;
    if max_bytes>1<<30{return Err(AutomationError::BadRequest("Keep the existing one-GiB Smart source seal limit.".into()))}
    let relative=request_path(path,workspace.write.as_ref())?;
    let root=workspace.write.as_ref().ok_or_else(||AutomationError::BadRequest("Grant the existing write root before sealing a source.".into()))?;
    if !workspace.read.iter().any(|read|Arc::ptr_eq(&read.dir,&root.dir)){
        return Err(AutomationError::BadRequest("Seal a source only through the same held read and write root.".into()))
    }
    let mut pending=match workspace.pending_write.try_lock(){
        Ok(p)=>p,Err(TryLockError::Poisoned(p))=>p.into_inner(),
        Err(TryLockError::WouldBlock)=>return Err(AutomationError::Io("Finish the current owned native output before sealing a source.".into()))
    };
    recover(io,&mut pending).map_err(|e|cleanup_error(path,e))?;
    let (parent,file,held)=open_source_stage(root,path,&relative,expected,false)?;
    let leaf=relative.file_name().expect("The source-stage filename was validated before opening");
    *pending=Some(PendingWrite::Temp{path:relative.clone(),parent:parent.clone(),file:Some(file),identity:None,removed:false,held});
    struct Bounded<'a>{file:&'a mut File,limit:u64}
    impl Write for Bounded<'_>{
        fn write(&mut self,b:&[u8])->io::Result<usize>{
            if self.file.stream_position()?.checked_add(b.len()as u64).is_none_or(|end|end>self.limit){return Err(io::Error::other("Keep the sealed source within its existing encoded-byte limit."))}
            self.file.write(b)
        }
        fn flush(&mut self)->io::Result<()>{self.file.flush()}
    }
    impl Seek for Bounded<'_>{
        fn seek(&mut self,to:SeekFrom)->io::Result<u64>{
            let at=match to{
                SeekFrom::Start(n)=>Some(n),
                SeekFrom::Current(n)=>self.file.stream_position()?.checked_add_signed(n),
                SeekFrom::End(n)=>self.file.metadata()?.len().checked_add_signed(n),
            }.filter(|at|*at<=self.limit).ok_or_else(||io::Error::other("Seek only inside the admitted sealed source range."))?;
            self.file.seek(SeekFrom::Start(at))
        }
    }
    let attempt=(||->io::Result<File>{
        let Some(PendingWrite::Temp{file:Some(file),..})=pending.as_mut() else{return Err(io::Error::other("Retain the created source-stage writer"))};
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(||write(&mut Bounded{file,limit:max_bytes})))
            .unwrap_or_else(|_|Err(io::Error::other("Recover the owned source stage after encoder panic")))?;
        io.stage(OutputStage::SyncFile)?;atomic::sync_file(file)?;
        #[cfg(windows)]{
            let reader=photocraft_raster::owned_windows::reopen(file,false)?;
            let Some(PendingWrite::Temp{file:Some(file),identity,removed,..})=pending.as_mut()else{unreachable!()};
            io.stage(OutputStage::Remove)?;
            photocraft_raster::owned_windows::unlink_on_close(file)?;
            *removed=true;*identity=None;
            close_owned(io,pending.as_mut().unwrap())?;
            if photocraft_raster::owned_windows::stat(&reader)?.links!=0{return Err(io::Error::other("Retain the Windows sealed reader until its exact POSIX link removal is confirmed."))}
            recover(io,&mut pending)?;
            return Ok(reader)
        }
        #[cfg(unix)]{
        close_owned(io,pending.as_mut().unwrap())?;
        let Some(PendingWrite::Temp{identity,..})=pending.as_ref() else{unreachable!()};
        confirm_temporary(&parent,Path::new(leaf),identity.as_ref())?;
        let reader=parent.open(leaf)?.into_std();
        let observed=FileIdentity::of_handle(&reader)?;
        if identity.as_ref()!=Some(&observed)||reader.metadata()?.nlink()!=1{
            return Err(io::Error::other("Keep the exact single-link read-only source descriptor before removing its owned stage"))
        }
        recover(io,&mut pending)?;
        if reader.metadata()?.nlink()!=0{return Err(io::Error::other("Retain only the anonymous sealed source descriptor"))}
        Ok(reader)
        }
    })();
    match attempt{
        Ok(reader)=>Ok(reader),
        Err(error)=>match recover(io,&mut pending){
            Ok(())=>Err(file_error("seal owned source",path,error)),
            Err(cleanup)=>Err(cleanup_error(path,io::Error::other(format!("sealing failed: {error}; owned recovery failed: {cleanup}")))),
        }
    }
}


#[cfg(any(unix,windows))]
pub(super) fn configure_scratch(workspace:&AuthorizedWorkspace,path:&str,expected:SourceStageIdentity,dir:&Path,budget:usize,cap:u64,startup:Option<&photocraft_raster::spill::StartupWitness>,io:&dyn OutputHooks)->Result<(),AutomationError>{
    #[cfg(unix)]use std::os::unix::fs::MetadataExt;
    let relative=request_path(path,workspace.write.as_ref())?;
    let root=workspace.write.as_ref().ok_or_else(||AutomationError::BadRequest("Use the existing write capability before configuring owned scratch.".into()))?;
    if !workspace.read.iter().any(|read|Arc::ptr_eq(&read.dir,&root.dir)){return Err(AutomationError::BadRequest("Configure scratch through the same held read and write root.".into()))}
    let mut pending=match workspace.pending_write.try_lock(){Ok(p)=>p,Err(TryLockError::Poisoned(p))=>p.into_inner(),Err(TryLockError::WouldBlock)=>return Err(AutomationError::Io("Recover the current owned native output before configuring scratch.".into()))};
    recover(io,&mut pending).map_err(|e|cleanup_error(path,e))?;
    let(parent,file,held)=open_source_stage(root,path,&relative,Some(expected),true)?;
    let leaf=relative.file_name().expect("The scratch filename was validated before opening");
    *pending=Some(PendingWrite::Temp{path:relative.clone(),parent:parent.clone(),file:Some(file),identity:None,removed:false,held});
    let attempt=(||->io::Result<()>{
        let Some(PendingWrite::Temp{file:Some(file),identity,..})=pending.as_mut()else{unreachable!()};
        *identity=Some(FileIdentity::of_handle(file)?);
        confirm_temporary(&parent,Path::new(leaf),identity.as_ref())?;
        io.stage(OutputStage::Remove)?;
        confirm_temporary(&parent,Path::new(leaf),identity.as_ref())?;
        #[cfg(windows)]{
            let Some(PendingWrite::Temp{file:Some(file),identity,removed,..})=pending.as_mut()else{unreachable!()};
            let runtime=photocraft_raster::owned_windows::reopen(file,true)?;
            photocraft_raster::owned_windows::unlink_on_close(file)?;
            *removed=true;*identity=None;
            close_owned(io,pending.as_mut().unwrap())?;
            if photocraft_raster::owned_windows::stat(&runtime)?.links!=0{return Err(io::Error::other("Retain the Windows scratch owner until exact POSIX unlink is confirmed."))}
            sync_parent(io,&parent)?;
            let mut owned=Some(runtime);
            photocraft_raster::spill::configure_precreated_with_startup(&mut owned,dir,budget,cap,startup).map_err(io::Error::other)?;
            return Ok(())
        }
        #[cfg(unix)]{
        remove_file_in(&parent,Path::new(leaf))?;
        let Some(PendingWrite::Temp{file:Some(file),identity,removed,..})=pending.as_mut()else{unreachable!()};
        *removed=true;
        // This change-time transition is caused only by our confirmed unlink of the exact file.
        let after=FileIdentity::of_handle(file)?;
        if file.metadata()?.nlink()!=0||after.len!=0{return Err(io::Error::other("Preserve the changed scratch descriptor before installing its runtime"))}
        *identity=Some(after);
        sync_parent(io,&parent)?;
        let Some(PendingWrite::Temp{file,..})=pending.as_mut()else{unreachable!()};
        // The Raster handoff takes this File only after all fallible validation succeeds.
        photocraft_raster::spill::configure_precreated_with_startup(file,dir,budget,cap,startup).map_err(io::Error::other)?;
        Ok(())
        }
    })();
    match attempt{
        Ok(())=>{*pending=None;Ok(())},
        Err(error)=>match recover(io,&mut pending){Ok(())=>Err(file_error("configure owned scratch",path,error)),Err(cleanup)=>Err(cleanup_error(path,io::Error::other(format!("scratch setup failed: {error}; owned recovery failed: {cleanup}"))))},
    }
}

#[cfg(all(test,windows))]
mod windows_stage_tests{
 use super::*;
 use std::{fs,io::Read,sync::{atomic::{AtomicBool,Ordering},Mutex},time::{SystemTime,UNIX_EPOCH}};
 struct HoldClose{hold:AtomicBool}
 impl OutputHooks for HoldClose{
  fn close(&self,file:&mut Option<File>)->io::Result<()>{
   if self.hold.load(Ordering::SeqCst)&&file.is_some(){return Err(io::Error::other("Controlled real Windows source descriptor close denial"))}
   drop(file.take());Ok(())
  }
 }
 fn fixture()->(std::path::PathBuf,AuthorizedWorkspace,std::path::PathBuf){
  let root=std::env::temp_dir().join(format!("canvas-windows-stage-{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
  let dir=root.join("source-stages").join("12345678-1234-4567-89ab-123456789abc");fs::create_dir_all(&dir).unwrap();
  let workspace=AuthorizedWorkspace::new(Some(&root),Some(&root)).unwrap();(root,workspace,dir)
 }
 fn witness(path:&Path)->SourceStageIdentity{
  let f=File::open(path).unwrap();let s=photocraft_raster::owned_windows::stat(&f).unwrap();
  SourceStageIdentity{dev:s.dev,ino:s.ino,mtime_ns:s.mtime_ns,ctime_ns:s.ctime_ns}
 }
 #[test]fn windows_seal_keeps_exact_reader_when_original_namespace_is_reused(){
  let(root,workspace,dir)=fixture();let path=dir.join("source.pcraft");fs::write(&path,[]).unwrap();
  let expected=witness(&path);let payload=vec![0x5a;65537];
  let mut reader=seal_precreated(&workspace,path.to_str().unwrap(),1<<20,expected,&mut|out|std::io::Write::write_all(out,&payload),&RealWrite).unwrap();
  assert_eq!(photocraft_raster::owned_windows::stat(&reader).unwrap().links,0);assert!(!path.exists());
  fs::write(&path,b"foreign replacement").unwrap();let mut actual=Vec::new();reader.read_to_end(&mut actual).unwrap();assert_eq!(actual,payload);
  drop(reader);assert_eq!(fs::read(&path).unwrap(),b"foreign replacement");drop(workspace);fs::remove_dir_all(&root).unwrap();
 }
 #[test]fn windows_actual_close_denial_keeps_exact_source_until_retry_without_rewrite(){
  let(root,workspace,dir)=fixture();let path=dir.join("source.pcraft");fs::write(&path,[]).unwrap();
  let expected=witness(&path);let hooks=HoldClose{hold:AtomicBool::new(true)};let calls=Mutex::new(0);
  let result=seal_precreated(&workspace,path.to_str().unwrap(),1<<20,expected,&mut|out|{*calls.lock().unwrap()+=1;std::io::Write::write_all(out,b"retained exact source")},&hooks);
  assert!(result.is_err());assert!(workspace.cleanup_pending());
  {let state=workspace.pending_write.lock().unwrap();let Some(PendingWrite::Temp{file:Some(file),..})=state.as_ref()else{panic!("Retain the actual original Windows descriptor.")};assert_eq!(photocraft_raster::owned_windows::stat(file).unwrap().len,21);}
  assert!(recover(&hooks,&mut workspace.pending_write.lock().unwrap()).is_err());assert_eq!(*calls.lock().unwrap(),1);
  hooks.hold.store(false,Ordering::SeqCst);recover(&hooks,&mut workspace.pending_write.lock().unwrap()).unwrap();assert!(!workspace.cleanup_pending());assert!(!path.exists());assert_eq!(*calls.lock().unwrap(),1);
  drop(workspace);fs::remove_dir_all(&root).unwrap();
 }
}


#[cfg(windows)]
pub(super) fn sync_source_directories(workspace:&AuthorizedWorkspace,path:&str,identities:[(u64,u64);3])->Result<(),AutomationError>{
    let relative=request_path(path,workspace.write.as_ref())?;
    let root=workspace.write.as_ref().ok_or_else(||AutomationError::BadRequest("Use the existing owned root before syncing stage directories.".into()))?;
    if !workspace.read.iter().any(|read|Arc::ptr_eq(&read.dir,&root.dir)){return Err(AutomationError::BadRequest("Flush source stages only through the same existing read and write root.".into()))}
    let pending=workspace.pending_write.try_lock().map_err(|_|AutomationError::Io("Wait for the owned native output before syncing its stage directories.".into()))?;
    if pending.is_some(){return Err(AutomationError::Io("Recover the exact retained native output before syncing another stage.".into()))}
    let chain=super::pinned_directory_chain(root,&relative).map_err(|e|file_error("pin exact stage directories",path,e))?;
    if chain.len()!=2||relative.components().next().is_none_or(|part|part.as_os_str()!="source-stages"){return Err(AutomationError::BadRequest("Flush only the original root/source-stages/UUID directory chain.".into()))}
    let dirs=[root.dir.as_ref(),&chain[0],&chain[1]];
    let mut held=Vec::with_capacity(3);
    for (dir,(dev,ino)) in dirs.into_iter().zip(identities){
        let file=open_directory(dir).map_err(|e|file_error("open exact stage directory for sync",path,e))?;
        let stat=photocraft_raster::owned_windows::stat(&file).map_err(|e|file_error("bind exact stage directory",path,e))?;
        if stat.dev!=dev||stat.ino!=ino||stat.attributes&0x410!=0x10{return Err(AutomationError::BadRequest("Preserve the original plain stage directories before syncing their journal.".into()))}
        held.push(file);
    }
    // Child then parent then root persist the journal leaf and newly created namespace.
    for file in held.iter().rev(){atomic::dir_synced(atomic::sync_file(file)).map_err(|e|file_error("sync exact stage directory",path,e))?;}
    Ok(())
}
