const {execFileSync}=require('node:child_process');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to the isolated import admission candidate.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-import-admission-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),files=new NativeFiles({engine,root,store});try{await run({root,engine,files,store});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
function processPeakBytes(root,pid){
 assert(Number.isSafeInteger(pid)&&pid>0);
 const run=(command,args)=>execFileSync(command,args,{encoding:'utf8',timeout:5000}).trim();
 const nativePeak=(command,args)=>()=>{const out=run(command,args);assert.match(out,/^\d+$/);const bytes=Number(out);assert(Number.isSafeInteger(bytes)&&bytes>0);return bytes;};
 if(process.platform==='darwin'){
  const probe=process.env.CANVAS_MACOS_MEMORY_PROBE||path.join(root,'process-memory-peak');
  if(!process.env.CANVAS_MACOS_MEMORY_PROBE)run('cc',[path.join(__dirname,'../qualification/process-peak-macos.c'),'-O2','-o',probe]);
  return nativePeak(probe,[String(pid)]);
 }
 if(process.platform==='win32')return nativePeak('pwsh',['-NoProfile','-NonInteractive','-Command','(Get-Process -Id '+pid+').PeakWorkingSet64']);
 assert.equal(process.platform,'linux');
 return async()=>{const text=await fs.readFile('/proc/'+pid+'/status','utf8'),match=/^VmHWM:\s+(\d+) kB/m.exec(text);assert(match);return Number(match[1])*1024;};
}
async function sample(root,engine,{format='png',depth=8,mode='rgb',extra=false}={}){
 const file=path.join(root,[format,depth,mode,extra?'extra':'plain'].join('-')+'.'+(format==='jpeg'?'jpg':format));await engine.request('doc.new',{width:16,height:12,mode,depth,background:'white'});
 if(extra){await engine.request('engine.execute',{command:'channel.new',params:{name:'Retained extra',fill:'gray'}});await engine.request('engine.execute',{command:'channel.target',params:{channel:'composite'}});}
 await engine.request('doc.save',{path:file,format});await engine.request('doc.close');return file;
}
function oversized(bytes,format){const value=Buffer.from(bytes);if(format==='png'){value.writeUInt32BE(8192,16);return value;}
 if(format==='jpeg'){let at=2;while(at<value.length){while(value[at]===255)at++;const marker=value[at++],length=value.readUInt16BE(at);if(marker>=192&&marker<=207&&![196,200,204].includes(marker)){value.writeUInt16BE(8192,at+5);return value;}at+=length;}throw Error('Generate a real JPEG with a measured frame header.');}
 if(format==='tiff'){const little=value.toString('ascii',0,2)==='II',u16=at=>little?value.readUInt16LE(at):value.readUInt16BE(at),u32=at=>little?value.readUInt32LE(at):value.readUInt32BE(at);assert.equal(u16(2),42);let at=u32(4),count=u16(at);at+=2;for(let i=0;i<count;i++,at+=12)if(u16(at)===256){if(u16(at+2)===3)little?value.writeUInt16LE(8192,at+8):value.writeUInt16BE(8192,at+8);else little?value.writeUInt32LE(8192,at+8):value.writeUInt32BE(8192,at+8);return value;}throw Error('Generate a TIFF with its width directory field.');}
 const label=Buffer.from('dataWindow\0box2i\0'),at=value.indexOf(label)+label.length;assert(at>=label.length);assert.equal(value.readUInt32LE(at),16);value.writeInt32LE(value.readInt32LE(at+4)+8191,at+12);return value;
}
test('Bounded flat admission preserves PNG/JPEG/TIFF/EXR depth, color and retained extra-channel neighbors',{timeout:30000},()=>fixture(async({root,engine})=>{
 for(const options of [{format:'png',depth:8},{format:'png',depth:16},{format:'jpeg',depth:8},{format:'tiff',depth:8},{format:'tiff',depth:16,mode:'cmyk'},{format:'tiff',depth:32,extra:true},{format:'exr',depth:32}]){
  const file=await sample(root,engine,options),opened=await engine.request('canvas.openImage',{path:file}),info=await engine.request('doc.inspect');assert.equal(opened.width,16);assert.equal(opened.height,12);assert.equal(info.depth,options.depth);assert.equal(info.mode,options.mode==='cmyk'?'Cmyk':'Rgb');if(options.extra)assert(info.channels.alpha.some(c=>c.name==='Retained extra'));await engine.request('doc.close',{index:opened.index});
 }
}));
test('Oversized PNG/JPEG/TIFF/EXR headers refuse before pixel allocation and preserve retained source snapshots',{timeout:30000},()=>fixture(async({root,engine,files,store})=>{
 const sources=[];for(const format of ['png','jpeg','tiff','exr']){const file=await sample(root,engine,{format,depth:format==='exr'?32:8}),bytes=oversized(await fs.readFile(file),format),bad=path.join(root,'oversized-'+path.basename(file));await fs.writeFile(bad,bytes);sources.push({file:bad,bytes});}
 await engine.request('doc.new',{width:7,height:5,background:'white'});const session=await engine.request('session.list'),info=await engine.request('doc.inspect'),before=(await engine.request('canvas.render',{})).base64,pid=engine.child.pid;
 const peak=processPeakBytes(root,pid),baseline=await peak();
 for(const {file,bytes}of sources){await assert.rejects(files.import(file),/4096/);assert.deepEqual(await engine.request('session.list'),session);assert.deepEqual(await engine.request('doc.inspect'),info);assert.deepEqual(await fs.readFile(file),bytes);assert.equal(engine.child.pid,pid);}
 const observed=await peak();assert(observed>=baseline);assert(observed-baseline<64*1024**2,'Reject oversized headers without allocating their declared pixel planes.');
 assert.deepEqual(await store.list('imports'),[]);for(const id of await fs.readdir(path.join(root,'imports'))){const names=await fs.readdir(path.join(root,'imports',id));assert.equal(names.length,1);assert(names[0].startsWith('original.'));}
 assert.equal((await engine.request('canvas.render',{})).base64,before);
}));

test('Legal full-canvas APNG keeps its first frame and malformed oversized subframes remain refused',{timeout:10000},()=>fixture(async({root,engine})=>{
 const {encode}=require('fast-png'),crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;}),chunk=(name,data)=>{const kind=Buffer.from(name),body=Buffer.concat([kind,data]),result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);body.copy(result,4);let crc=0xffffffff;for(const byte of body)crc=crcTable[(crc^byte)&255]^(crc>>>8);result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);return result;};
 const png=Buffer.from(encode({width:1,height:1,channels:4,data:Uint8Array.from([128,64,32,255])})),ihdr=Buffer.from(png.subarray(16,29)),animation=Buffer.alloc(8),frame=Buffer.alloc(26);ihdr.writeUInt32BE(1);animation.writeUInt32BE(2);frame.writeUInt32BE(1,4);frame.writeUInt32BE(1,8);frame.writeUInt16BE(1,20);frame.writeUInt16BE(1,22);const file=path.join(root,'first-frame.png');
 const data=[];for(let at=33;at<png.length;){const length=png.readUInt32BE(at);if(png.toString('ascii',at+4,at+8)==='IDAT')data.push(png.subarray(at+8,at+8+length));at+=length+12;}
 const nextFrame=Buffer.from(frame);nextFrame.writeUInt32BE(1);const sequence=Buffer.alloc(4);sequence.writeUInt32BE(2);
 const build=header=>Buffer.concat([png.subarray(0,8),chunk('IHDR',header),chunk('acTL',animation),chunk('fcTL',frame),chunk('IDAT',Buffer.concat(data)),chunk('fcTL',nextFrame),chunk('fdAT',Buffer.concat([sequence,...data])),chunk('IEND',Buffer.alloc(0))]);
 await fs.writeFile(file,build(ihdr));const opened=await engine.request('canvas.openImage',{path:file});assert.equal(opened.width,1);assert.equal(opened.height,1);assert(opened.warnings.some(w=>/frame|animat/i.test(w)));await engine.request('doc.close',{index:opened.index});
 const badHeader=Buffer.from(ihdr);badHeader.writeUInt32BE(8192);const bad=path.join(root,'bad-subframe.png');await fs.writeFile(bad,build(badHeader));const session=await engine.request('session.list');await assert.rejects(engine.request('canvas.openImage',{path:bad}),/4096|Sub.frame.*out.of.bounds/i);assert.deepEqual(await engine.request('session.list'),session);
}));
