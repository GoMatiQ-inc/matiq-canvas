const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {PrintService}=require('../../src/native/print.cjs');
const binary=process.env.CANVAS_NATIVE_PRINT_ENGINE||path.resolve(__dirname,'../../native/bin/linux-x64/canvas-print-engine');
const python=process.env.CANVAS_PDF_PROOF_PYTHON;if(!python)throw Error('Set CANVAS_PDF_PROOF_PYTHON to the pinned development PDF proof environment. Print tests must not silently skip.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-print-')),service=new PrintService({binary,root});try{await run(service,root);}finally{for(const id of service.active.keys())await service.cancel(id);assert.equal(service.busy,false);await fs.rm(root,{recursive:true,force:true});}}
const page=(color,text='')=>'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="'+color+'"/>'+(text?'<text x="20" y="60" font-family="Anton" font-size="25">'+text+'</text>':'')+'</svg>';
async function input(){const bytes=await fs.readFile(path.resolve(__dirname,'../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2'));return {svgPages:[page('#ff0000','Canvas café'),page('#0000ff')],sizes:[{width:200,height:100},{width:200,height:100}],bleedMm:0,cropMarks:false,standard:'pdf',profile:'fogra39',fonts:[{family:'Anton',weight:400,style:'normal',base64:bytes.toString('base64')}]};}
function proof(file){return JSON.parse(execFileSync(python,[path.resolve(__dirname,'../qualification/pdf-proof.py'),file],{encoding:'utf8',timeout:30000}));}
test('Actual local print embeds exact WOFF2 text, vectors and mixed page sizes',{timeout:30000},()=>fixture(async(service,root)=>{
 const request=await input();request.svgPages[1]=request.svgPages[1].replace('width="200" height="100" viewBox="0 0 200 100"','width="100" height="200" viewBox="0 0 100 200"').replace('width="200" height="100" fill','width="100" height="200" fill');request.sizes[1]={width:100,height:200};
 const result=await service.render(randomUUID(),request),file=path.join(root,'proof.pdf');await fs.writeFile(file,Buffer.from(result.base64,'base64'));
 const report=proof(file);assert.equal(report.pages.length,2);assert.match(report.pages[0].text,/Canvas café/);assert.equal(report.pages[0].width,150);assert.equal(report.pages[1].width,75);assert.equal(report.pages[1].height,150);assert.equal(report.pages[0].images,0,'Vector/text pages must not become full-page bitmaps.');
 assert.deepEqual(report.pages[0].probes.topLeft,[255,0,0]);assert.deepEqual(report.pages[1].probes.bottomRight,[0,0,255]);assert.equal(service.busy,false);
}));
test('Native print refuses missing fonts, external resources and unsupported content',{timeout:30000},()=>fixture(async(service)=>{
 for(const transform of [value=>{value.svgPages[0]=page('#ffffff','漢');},value=>{value.fonts=[];},value=>{value.svgPages[0]='<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>';},value=>{value.svgPages[0]='<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>';},value=>{value.imposition={layout:'booklet'};}]){
  const request=await input();transform(request);await assert.rejects(service.render(randomUUID(),request),/font|embedded|support|folded/i);assert.equal(service.busy,false);
 }
}));
test('PDF/X native export retains text, correct output intent and trim geometry',{timeout:30000},()=>fixture(async(service,root)=>{
 const request=await input();request.standard='pdfx4';request.bleedMm=3;request.cropMarks=true;request.svgPages=request.svgPages.map(svg=>svg.replace('width="200" height="100" viewBox="0 0 200 100"','width="222.677165" height="122.677165" viewBox="-11.338583 -11.338583 222.677165 122.677165"'));
 const result=await service.render(randomUUID(),request),file=path.join(root,'print.pdf');await fs.writeFile(file,Buffer.from(result.base64,'base64'));if(process.env.CANVAS_PRINT_CANDIDATE)await fs.copyFile(file,process.env.CANVAS_PRINT_CANDIDATE);const report=proof(file);assert.equal(report.outputIntents,1);assert.match(report.pages[0].text,/Canvas café/);assert(Math.abs(report.pages[0].trim[2]-report.pages[0].trim[0]-150)<0.0001);assert(report.pages[0].width>150);
}));
test('Canceling an actual print startup leaves no active worker or job data',{timeout:30000},()=>fixture(async(service,root)=>{
 const id=randomUUID(),pending=service.render(id,await input());await service.cancel(id);await assert.rejects(pending,/canceled/i);assert.equal(service.busy,false);assert.deepEqual(await fs.readdir(root),[]);
}));

test('Native PDF preserves embedded image alpha, clipping and ordinary hyperlinks',{timeout:30000},()=>fixture(async(service,root)=>{
 const {encode}=require('fast-png'),source=Buffer.from(encode({width:2,height:2,data:Uint8Array.from([255,0,0,255,255,0,0,255,255,0,0,255,255,0,0,255]),channels:4})).toString('base64');
 const request=await input();request.svgPages=['<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><defs><clipPath id="clip"><circle cx="150" cy="50" r="40"/></clipPath></defs><rect width="200" height="100" fill="blue"/><image x="100" y="0" width="100" height="100" opacity=".5" clip-path="url(#clip)" href="data:image/png;base64,'+source+'"/></svg>'];request.sizes=[request.sizes[0]];request.links=[[{url:'https://example.com/design',x:10,y:10,width:30,height:20}]];
 const result=await service.render(randomUUID(),request),file=path.join(root,'image.pdf');await fs.writeFile(file,Buffer.from(result.base64,'base64'));const report=proof(file);assert(report.pages[0].images>=1);assert.deepEqual(report.pages[0].links,['https://example.com/design']);assert.deepEqual(report.pages[0].probes.bottomRight,[0,0,255]);const color=report.pages[0].probes.rightCenter;assert(Math.abs(color[0]-128)<=1&&color[1]===0&&Math.abs(color[2]-127)<=1);
}));

test('Print rejects restricted embedding, incorrect font identity and decompression bombs',{timeout:30000},()=>fixture(async(service)=>{
 const restricted=Buffer.from(await fs.readFile(path.resolve(__dirname,'../../vendor/designcraft/assets/fonts/Inter-Regular.ttf')));
 for(let i=0;i<restricted.readUInt16BE(4);i++){const record=12+i*16;if(restricted.toString('ascii',record,record+4)==='OS/2'){restricted.writeUInt16BE(2,restricted.readUInt32BE(record+8)+8);break;}}
 const request=await input();request.fonts=[{family:'Inter',base64:restricted.toString('base64')}];await assert.rejects(service.render(randomUUID(),request),/forbids/);
 const mismatch=await input();mismatch.fonts[0].family='Wrong family';await assert.rejects(service.render(randomUUID(),mismatch),/do not match/);
 const bomb=Buffer.alloc(20);bomb.write('wOF2');bomb.writeUInt32BE(17*1024*1024,16);request.fonts=[{family:'Inter',base64:bomb.toString('base64')}];await assert.rejects(service.render(randomUUID(),request),/sixteen MiB/);
}));
test('Canceling an executing print does not alter an open native Photo session',{timeout:30000},()=>fixture(async(service,root)=>{
 const {PhotoEngine}=require('../../src/native/photo.cjs'),photo=new PhotoEngine({binary:process.env.CANVAS_NATIVE_ENGINE,root:path.join(root,'photo')});
 try{
  await photo.request('doc.new',{width:16,height:12});const before=await photo.request('doc.inspect');
  const request=await input();request.fonts=[];const art='<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">'+Array.from({length:4000},(_,i)=>'<rect x="'+(i%200)+'" y="'+(i%100)+'" width="2" height="2" fill="red"/>').join('')+'</svg>';request.svgPages=Array(20).fill(art);request.sizes=Array(20).fill({width:200,height:100});
  const id=randomUUID(),pending=service.render(id,request);let executing=false;
  for(let i=0;i<200;i++){if(service.active.get(id)?.engine.pending.size){executing=true;break;}await new Promise(resolve=>setTimeout(resolve,5));}
  assert.equal(executing,true,'Observe the real native print request before canceling.');await service.cancel(id);await assert.rejects(pending,/canceled/i);assert.equal(service.busy,false);assert.deepEqual(await photo.request('doc.inspect'),before);
 }finally{const pid=photo.child?.pid;await photo.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');}
}));

test('Explicit imported font aliases retain the chosen embedded font',{timeout:30000},()=>fixture(async(service,root)=>{
 const request=await input();request.fonts[0].family='Brand heading';request.fonts[0].alias=true;request.svgPages=[page('#ffffff','Brand typography').replace('font-family="Anton"','font-family="Brand heading"')];request.sizes=[request.sizes[0]];
 const result=await service.render(randomUUID(),request),file=path.join(root,'alias.pdf');await fs.writeFile(file,Buffer.from(result.base64,'base64'));assert.match(proof(file).pages[0].text,/Brand typography/);
}));

test('SDK editorial brand fonts retain selectable text through their explicit aliases',{timeout:30000},()=>fixture(async(service,root)=>{
 for(const [family,file] of [['Source Sans 3','source-sans'],['Source Serif 4','source-serif']]){
  const request=await input(),bytes=await fs.readFile(path.resolve(__dirname,'../../node_modules/@matiq-solutions/shell/assets/'+file+'.woff2'));request.fonts=[{family,alias:true,base64:bytes.toString('base64')}];request.svgPages=[page('#ffffff','Editorial café').replace('font-family="Anton"','font-family="'+family+'"')];request.sizes=[request.sizes[0]];
  const result=await service.render(randomUUID(),request),output=path.join(root,file+'.pdf');await fs.writeFile(output,Buffer.from(result.base64,'base64'));assert.match(proof(output).pages[0].text,/Editorial café/);
 }
}));
