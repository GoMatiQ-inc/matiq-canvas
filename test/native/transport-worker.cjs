// Synthetic transport fixture only; this does not implement or qualify image processing.
const readline=require('node:readline');
const input=readline.createInterface({input:process.stdin});
const fs=require('node:fs'),path=require('node:path');let held,refuseCleanup=false,cleanupDelay=0;
const temporary=()=>path.join(process.argv[2],'owned-native-save.tmp');
function cleanupReply(request){
 if(refuseCleanup)return {id:request.id,ok:false,error:{code:'CANVAS_NATIVE_CLEANUP_PENDING',message:'Synthetic owned native cleanup is still held.'}};
 if(held!==undefined){fs.closeSync(held);held=undefined;fs.unlinkSync(temporary());}
 return {id:request.id,ok:true,result:{clean:true}};
}

input.on('line',line=>{const request=JSON.parse(line);if(request.method==='cleanupPending'){held=fs.openSync(temporary(),'wx');fs.writeSync(held,'Synthetic owned output');process.stdout.write(JSON.stringify({id:request.id,ok:false,error:{code:'CANVAS_NATIVE_CLEANUP_PENDING',message:'Synthetic owned save cleanup needs recovery.'}})+'\n');return;}if(request.method==='canvas.recoverWorkspaceCleanup'){if(cleanupDelay){setTimeout(()=>process.stdout.write(JSON.stringify(cleanupReply(request))+'\n'),cleanupDelay);cleanupDelay=0;}else process.stdout.write(JSON.stringify(cleanupReply(request))+'\n');return;}if(request.method==='delayCleanup')cleanupDelay=request.params.milliseconds;if(request.method==='refuseCleanup'){refuseCleanup=true;}if(request.method==='allowCleanup'){refuseCleanup=false;}if(request.method==='codeText'){process.stdout.write(JSON.stringify({id:request.id,ok:false,error:'User text CANVAS_NATIVE_CLEANUP_PENDING'})+'\n');return;}if(request.method==='otherCode'){process.stdout.write(JSON.stringify({id:request.id,ok:false,error:{code:'OTHER',message:'Other operation error',nativeCleanupFailed:true}})+'\n');return;}if(request.method==='hang')return;if(request.method==='invalid'){process.stdout.write('not-json\n');return;}if(request.method==='exit'){process.exit(4);return;}process.stdout.write(JSON.stringify({id:request.id,ok:request.method!=='error',...(request.method==='error'?{error:'Synthetic operation failed'}:{result:{pid:process.pid,params:request.params}})})+'\n');});
