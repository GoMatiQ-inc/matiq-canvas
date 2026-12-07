const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{warpStyles,transformParams}=require('../../src/photo-transform.mjs'),{warpFrame,pointWarp}=require('../../src/photo-path-warp.mjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set the exact native Warp control-capture candidate.');
test('Pinned native preset/custom controls certify and invert without changing documents',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-warp-controls-')),engine=new PhotoEngine({binary,root});let admitted=0,refused=0;
 try{
  const before=await engine.request('session.list');
  for(const style of warpStyles){
   const operation=transformParams({settings:{transform:'warp',warpStyle:style,bend:20,puppetExpansion:2}},[0,0,200,100]),{command,...params}=operation;
   const record=await engine.request('canvas.pathWarp',{params,frame:[0,0,200,100]});assert.equal(record.version,1);assert(record.warp.mesh.points.length>=16);const original=structuredClone(record);let frame;
   try{frame=warpFrame(record);}catch(error){assert.match(error.message,/folds|certif|degenerate/);refused++;console.log('Native Warp inverse admission',JSON.stringify({style,admitted:false,reason:error.message}));continue;}
   admitted++;for(const p of [{x:0,y:0},{x:200,y:100},{x:40,y:60},{x:125,y:25}]){const world=pointWarp(frame,p),local=pointWarp(frame,world,true);assert(Math.hypot(local.x-p.x,local.y-p.y)<1e-5,style+' exact native controls retain the unique source point.');}
   assert.deepEqual(record,original);console.log('Native Warp inverse admission',JSON.stringify({style,admitted:true}));
  }
  assert(admitted>=10,'Connect a substantive matrix of actual pinned Warp fields.');assert(refused>0,'Keep collapsed/uncertified fields visibly refused.');assert.deepEqual(await engine.request('session.list'),before);
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
