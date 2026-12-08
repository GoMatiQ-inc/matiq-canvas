const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{encode,decode}=require('fast-png'),{unzipSync}=require('fflate');
async function imageClipsJourney(page,{folder,navigation=page}={}){
 const data=Uint8Array.from({length:40*28*4},(_,i)=>{const c=i%4,x=Math.floor(i/4)%40;return c===3?(x<10?0:x<20?64:x<30?128:255):[255,32,0][c];}),source='data:image/png;base64,'+Buffer.from(encode({width:40,height:28,channels:4,data})).toString('base64');
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Image clip proof',110,80);});await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Image clip proof'&&window.canvasDesign.engine()?.activeView());await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 const same=(a,b,label)=>{assert.equal(a.length,b.length,label);let count=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])count++;assert.equal(count,0,label+' changed channels '+count);};
 const ready=async()=>{await page.waitForFunction(()=>{const e=window.canvasDesign.engine(),s=window.canvasDesign.nativePreview(),d=e.getDocument(),p=d.pages.find(p=>p.id===e.state.activePageId);return s.phase==='unavailable'||s.phase==='ready'&&s.key===JSON.stringify([d.width,d.height,e.activeView().serialize(p)]);},undefined,{timeout:30000});const s=await page.evaluate(()=>window.canvasDesign.nativePreview());assert.equal(s.phase,'ready','Connect native image clipping: '+s.error);return s;};
 const capture=async()=>{const frame=decode(Buffer.from((await ready()).source.split(',')[1],'base64')),files=await page.evaluate(()=>window.canvasDesign.export('png'));same(decode(await fs.readFile(path.join(folder,files[0].filename))).data,frame.data,'Native image-mask viewport and PNG parity');return frame;};
 let caseId=0;const base={type:'image',src:source,originX:'center',originY:'center',left:0,top:0,width:40,height:28,strokeWidth:0};
 const apply=async(clip,pose={})=>{const id='image-mask-'+(++caseId);await page.evaluate(async({id,clip,pose})=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());d.pages[0].background={type:'solid',color:'#00000000'};d.pages[0].objects=[{id,type:'rect',originX:'center',originY:'center',left:55,top:40,width:110,height:80,fill:'#008000',strokeWidth:0,...pose,clipPath:clip}];await e.applyDocument(d,{label:'Edit image clipping'});},{id,clip,pose});await page.waitForFunction(id=>!!window.canvasDesign.engine().activeView()?.getById(id),id);return capture();};
 const plain=await apply(base);for(let y=0;y<28;y++)for(let x=0;x<40;x++)assert(Math.abs(plain.data[((y+26)*110+x+35)*4+3]-data[(y*40+x)*4+3])<=1,'Match independent source alpha inside image mask.');
 const inv=await apply({...base,inverted:true});for(let i=3;i<plain.data.length;i+=4)assert(Math.abs(plain.data[i]+inv.data[i]-255)<=1,'Invert actual source alpha once.');
 same((await apply({...base,absolutePositioned:true,left:55,top:40})).data,plain.data,'Absolute image mask');
 await apply({...base,angle:18,scaleX:1.4,scaleY:.8,flipX:true},{angle:-9,scaleX:.9,scaleY:1.1});
 const crop={...base,cropX:8,cropY:4,width:24,height:18,filters:[{type:'brightness',value:.2}]};const cropped=await apply(crop);assert(!Buffer.from(cropped.data).equals(Buffer.from(plain.data)));
 const nested=await apply({...crop,clipPath:{type:'ellipse',originX:'center',originY:'center',left:0,top:0,rx:10,ry:8,fill:'#000000'}});assert(!Buffer.from(nested.data).equals(Buffer.from(cropped.data)),'Retain explicit masks nested on image sources.');assert(await page.evaluate(()=>!!window.canvasDesign.engine().activeView().getById('image-mask-6').clipPath.clipPath));
 await page.evaluate(()=>window.canvasDesign.engine().undo());same((await capture()).data,cropped.data,'Image mask undo');await page.evaluate(()=>window.canvasDesign.engine().redo());same((await capture()).data,nested.data,'Image mask redo');
 const asset=await page.evaluate(async source=>{const bytes=Uint8Array.from(atob(source.split(',')[1]),c=>c.charCodeAt(0));return window.canvasDesign.engine().adapter.uploadAsset(new Blob([bytes],{type:'image/png'}),{name:'Local alpha mask'});},source);assert(asset.url.startsWith('idb://'));
 const final=await apply({...base,src:asset.url,filters:[{type:'brightness',value:.1}],clipPath:{type:'rect',originX:'center',originY:'center',left:0,top:0,width:32,height:22,fill:'#000000'}});
 await page.evaluate(() => window.canvasDesign.save());
 const archive = path.join(folder, 'Image-clip-proof.mqcanvas');
 await assert.rejects(fs.stat(archive), {code: 'ENOENT'});
 assert.deepEqual(await page.evaluate(() => window.canvasDesign.engine().adapter.exportProject()), {saved: true});
 const entries = unzipSync(await fs.readFile(archive));
 assert.deepEqual(Buffer.from(entries['assets/' + asset.id]), Buffer.from(source.split(',')[1], 'base64'),
  'Include the original clip-only local image bytes in the native project backup.');
 await page.reload();await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Image clip proof'&&window.canvasDesign.engine()?.activeView());await navigation.getByRole('button',{name:'Editor',exact:true}).click();same((await capture()).data,final.data,'Retain local image source, filters, crop and nested masks after saved reopening');assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].clipPath.src.startsWith('idb://')));
 console.log('Image clip UI: source alpha, inverse/absolute/transformed/cropped/filtered/nested masks, history, local-only source resolution, clip-only asset backup, native PNG parity and saved reopening passed.');
}
module.exports={imageClipsJourney};
