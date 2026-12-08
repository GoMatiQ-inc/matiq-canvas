mod print;
mod linear_svg;
mod overlap;
use serde_json::{Value,json};
use std::{env,io::{self,BufRead,Read,Write},path::Path};
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=env::args_os().skip(1).collect();
 if args.len()!=2 || args[0]!="--data-root"{return Err("Start the bundled Canvas print worker with --data-root.".into());}
 let root=Path::new(&args[1]);let mut input=io::stdin().lock();let mut output=io::stdout().lock();
 loop{
  let mut bytes=Vec::new();let length=(&mut input).take(1024*1024+1).read_until(b'\n',&mut bytes)?;
  if length==0{return Ok(());}
  if length>1024*1024{return Err("The print command exceeds one MiB.".into());}
  let request:Value=serde_json::from_slice(&bytes)?;
  let result=match request["method"].as_str(){
   Some("methods")=>Ok(json!({"methods":["canvas.print"]})),
   Some("canvas.print")=>print::render(root,&request["params"]),
   _=>Err("Choose a supported local print method.".into())
  };
  let response=match result{Ok(result)=>json!({"id":request["id"],"ok":true,"result":result}),Err(error)=>json!({"id":request["id"],"ok":false,"error":error})};
  serde_json::to_writer(&mut output,&response)?;output.write_all(b"\n")?;output.flush()?;
 }
}
