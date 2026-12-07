//! Recovery of one capability-owned output. No path is reopened with ambient authority.
use super::{AuthorizedWorkspace,request_path,written_kind,holds_image,rename_in,remove_file_in,file_error};
use cap_std::fs::{Dir,OpenOptions};
use photocraft_format::atomic::{self,StreamWriter,RenameRetry};
use photocraft_io::FileIdentity;
use std::{fs::File,io,path::{Path,PathBuf},sync::{Arc,TryLockError}};
use crate::AutomationError;

pub(super) enum PendingWrite {
    Temp { path:PathBuf, parent:Arc<Dir>, file:Option<File>, identity:Option<FileIdentity>, removed:bool },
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
    if !same_temporary(identity,&metadata)?{
        return Err(io::Error::other("Keep the changed native temporary; its exact regular-file ownership no longer matches"));
    }
    Ok(())
}

fn recover(io:&dyn OutputHooks,pending:&mut Option<PendingWrite>)->io::Result<()>{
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
    let temp_leaf=temp.file_name().ok_or_else(||AutomationError::BadRequest("Retain the exact native temporary name.".into()))?;
    let file=parent.open_with(temp_leaf,&options).map_err(|error|file_error("write",path,error))?.into_std();
    *pending=Some(PendingWrite::Temp{path:temp.clone(),parent:parent.clone(),file:Some(file),identity:None,removed:false});
    let written=if let Some(PendingWrite::Temp{file:Some(file),..})=pending.as_mut(){
        let encoded=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||write(file)))
            .unwrap_or_else(|_|Err(io::Error::other("Native output encoding panicked; preserve the previous file and recover the owned output")));
        encoded.and_then(|()|{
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
