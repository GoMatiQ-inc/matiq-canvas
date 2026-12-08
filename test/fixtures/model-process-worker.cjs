// Synthetic lifecycle probe; no model installation or image-quality claim.
const {parentPort,workerData}=require('node:worker_threads');
if(workerData.mode==='native'){require('node:fs').writeFileSync(workerData.entered,String(process.pid));require('node:crypto').pbkdf2Sync('synthetic','synthetic',1000000000,32,'sha256');}
else if(workerData.mode==='error')throw Error('Synthetic model failure remains visible.');
else if(workerData.mode!=='empty')parentPort.postMessage({pid:process.pid,bytes:Array.from(workerData.bytes||[]),root:workerData.root});
