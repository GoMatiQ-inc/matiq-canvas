// Synthetic transport fixture only; this does not implement or qualify image processing.
const readline=require('node:readline');
const input=readline.createInterface({input:process.stdin});
input.on('line',line=>{const request=JSON.parse(line);if(request.method==='hang')return;if(request.method==='invalid'){process.stdout.write('not-json\n');return;}if(request.method==='exit'){process.exit(4);return;}process.stdout.write(JSON.stringify({id:request.id,ok:request.method!=='error',...(request.method==='error'?{error:'Synthetic operation failed'}:{result:{pid:process.pid,params:request.params}})})+'\n');});
