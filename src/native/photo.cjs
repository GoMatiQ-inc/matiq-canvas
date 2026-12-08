const {spawn} = require('node:child_process');
const fs = require('node:fs/promises');
const {renderPreview,displayPreview}=require('./preview-transport.cjs');
// Confirm an owned child's exit before releasing its files or accepting a canceled job.
async function stopOwnedProcess(child,exited,isClosed){
  const wait=async milliseconds=>{let timer;try{return await Promise.race([exited.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),milliseconds);})]);}finally{clearTimeout(timer);}};
  if(!isClosed()){
    child.kill();
    if(!await wait(250)){
      const pid=child.pid;if(!Number.isSafeInteger(pid)||pid<=0)throw Error('The owned native worker has no confirmed process identity. Keep Canvas open and retry cleanup.');
      try{process.kill(pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}
      if(!await wait(5000))throw Error('The canceled native worker has not stopped. Keep Canvas open and retry cleanup.');
    }
  }
  if(!await wait(5000))throw Error('The owned native worker exited but its streams have not closed. Keep its files and retry cleanup before starting another job.');
}
class PhotoEngine {
  constructor({binary, root, timeout = 120000, args, label = "photo", renderMode = "cpu"}) {
    this.renderMode=renderMode;this.renderInfo=null;
    this.label=label; this.binary=binary; this.root=root; this.timeout=timeout; this.args=args||['--data-root',root];
    this.cleanupPending=false;this.pending=new Map(); this.sequence=0; this.child=null; this.failure=null; this.diagnostics=''; this.starting=null;
  }
  async start() {
    if(this.failure)throw this.failure;
    if(this.starting)return this.starting;
    this.starting=(async()=>{
      await fs.access(this.binary,1).catch(error=>{throw Error('The native '+this.label+' engine is unavailable. Install the verified Canvas package for this target: '+error.message);});
      await fs.mkdir(this.root,{recursive:true,mode:0o700});
      if(this.failure)throw this.failure;
      const env={...process.env};delete env.PHOTOCRAFT_CONTROL_PORT;delete env.PHOTOCRAFT_CONTROL_TOKEN;
      const child=spawn(this.binary,this.args,{stdio:['pipe','pipe','pipe'],env,windowsHide:true});this.child=child;
      this.exited=new Promise(resolve=>child.once('close',resolve));
      let buffer='';child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        buffer+=chunk;
        if(Buffer.byteLength(buffer)>64*1024*1024){this.fail(Error('The native preview exceeded its transport limit. Keep the project open and recover at a smaller preview size.'));child.kill();return;}
        let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+1);
          try{const reply=JSON.parse(line),pending=this.pending.get(reply.id);if(!pending||typeof reply.ok!=='boolean')throw Error('Unexpected native response ID or status.');clearTimeout(pending.timer);this.pending.delete(reply.id);if(reply.ok){if(pending.method==='canvas.render')this.renderInfo=reply.result.rendering||null;if(pending.method==='canvas.recoverWorkspaceCleanup'&&reply.result?.clean===true)this.cleanupPending=false;pending.resolve(reply.result);}else{const error=Error(typeof reply.error==='string'?reply.error:reply.error?.message||JSON.stringify(reply.error));if(typeof reply.error?.code==='string')error.code=reply.error.code;if(reply.error?.code==='CANVAS_NATIVE_CLEANUP_PENDING'){error.code=reply.error.code;error.nativeCleanupFailed=true;this.cleanupPending=true;}pending.reject(error);}}
          catch(error){this.fail(Error('The native engine returned an invalid response. Keep the recovery project: '+error.message));child.kill();return;}
        }
      });
      child.stderr.on('data',bytes=>this.diagnostics=(this.diagnostics+bytes.toString()).slice(-8000));
      child.stdin.on('error',error=>this.fail(Error('Native engine input failed. Preserve the recovery project: '+error.message)));
      child.on('error',error=>this.fail(Error('The native '+this.label+' engine could not start: '+error.message)));
      child.once('exit',(code,signal)=>{this.closed=true;if(!this.stopping)this.fail(Error('The native engine exited ('+(signal||code)+'). Recover the last checkpoint before retrying an edit. '+this.diagnostics));});
    })();
    try{await this.starting;}catch(error){this.failure=error;throw error;}
  }
  fail(error){this.failure=error;for(const pending of this.pending.values()){clearTimeout(pending.timer);pending.reject(error);}this.pending.clear();}
  async request(method,params={}) {
    if(method==='canvas.render'&&displayPreview(params))return renderPreview(this,{mode:this.renderMode,...params});
    return this.requestRaw(method,params);
  }
  async requestRaw(method,params={}) {
    if([...this.pending.values()].some(entry=>entry.method==='canvas.recoverWorkspaceCleanup'&&entry.timedOut))throw Error('The owned native cleanup is still running. Preserve its worker and wait for its confirmed response before retrying.');
    if(method==='canvas.render')params={mode:this.renderMode,...params};
    const id=++this.sequence,line=JSON.stringify({id,method,params})+'\n';
    if(Buffer.byteLength(line)>1024*1024)throw Error('This native command exceeds one MiB. Split the stroke or use a local file import.');
    await this.start();if(this.failure)throw this.failure;
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{if(method==='canvas.recoverWorkspaceCleanup'&&this.cleanupPending){const entry=this.pending.get(id);if(entry){entry.timedOut=true;entry.reject(Object.assign(Error('Owned native save cleanup is still running. Preserve its live worker and wait for its confirmed response before retrying recovery.'),{code:'CANVAS_NATIVE_CLEANUP_PENDING',nativeCleanupFailed:true}));}return;}this.fail(Error('The native operation timed out. Recover the last checkpoint; do not repeat an unconfirmed edit.'));this.child.kill();},this.timeout);this.pending.set(id,{resolve,reject,timer,method});this.child.stdin.write(line,error=>{if(error)this.fail(Error('Native command delivery failed: '+error.message));});});
  }
  get busy(){return this.pending.size>0||!!this.previewLease;}
  // Only disposable job owners call abort; active Photo sessions retain normal save/close.
  async abort(error){
    if(this.cleanupPending)throw Error('Recover the owned native save cleanup before stopping this worker; retain its temporary files and open documents.');
    if(this.aborting)return this.aborting;
    this.stopping=true;this.fail(error);
    this.aborting=(async()=>{
      if(this.starting)try{await this.starting;}catch(startError){if(startError!==error)throw startError;}
      const child=this.child;if(!child)return;
      await stopOwnedProcess(child,this.exited,()=>this.closed);this.child=null;
    })();
    try{await this.aborting;}finally{this.aborting=null;}
  }
  async dispose(){
    if(this.cleanupPending)throw Error('Recover the owned native save cleanup before closing Canvas.');
    if(this.aborting)await this.aborting;
    if(!this.child)return;if(this.busy)throw Error('Wait for native processing before closing Canvas.');
    this.stopping=true;this.child.stdin.end();let timer;
    try{await Promise.race([this.exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The native engine has not stopped. Canvas must stay open; retry closing after recovery.')),5000);})]);}
    finally{clearTimeout(timer);}
    this.child=null;
  }
}
module.exports={PhotoEngine,stopOwnedProcess};
