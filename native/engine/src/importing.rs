use photocraft_automation::{AuthorizedWorkspace,Headless};
use serde_json::{Value,json};
use std::path::Path;

pub fn open(engine:&mut Headless,root:&Path,params:&Value)->Result<Value,String> {
    let name=params["path"].as_str().ok_or("Choose a retained local image before decoding.")?;
    let method=params.get("demosaic").map_or(Some("ahd"),Value::as_str).ok_or("Choose an explicit RAW demosaic method.")?;
    let demosaic=photocraft_io::raw::Demosaic::from_id(method).ok_or("Choose AHD, MHC or bilinear RAW decoding.")?;
    let raw={
        let workspace=AuthorizedWorkspace::new(Some(root),None).map_err(|error| error.to_string())?;
        let (bytes,_)=workspace.read_with_save_path(name).map_err(|error| error.to_string())?;
        photocraft_io::raw::is_raw(&bytes)
    };
    let options=photocraft_io::ImportOptions{demosaic,..Default::default()};
    let mut opened=engine.open_with_options(Path::new(name),&options).map_err(|error| error.to_string())?;
    if raw {
        let warnings=opened["warnings"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect::<Vec<_>>();
        let actual=photocraft_io::raw::developed_demosaic(&warnings);opened["rawDecode"]=json!({"demosaic":actual.unwrap_or(demosaic).id(),"stage":if actual.is_some() {"sensor"} else {"preview"}});
    }
    Ok(opened)
}
