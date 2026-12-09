const {withNativeOwner}=require('../fixtures/native-owner.cjs');
const {test}=require('node:test'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{decode,encode}=require('fast-png'),{chromium}=require('playwright/test'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{DesignRaster}=require('../../src/native/design-raster.cjs'),{createStore}=require('../../src/native/store.cjs'),{linearSvgLayers}=require('../../src/design-shared-fields.mjs'),{nativeSvgImage,nativeSvgImageNeedsField,nativeSvgImageNeedsPlacement,nativeSvgImageField}=require('../../src/design-svg-images.mjs');
const width=260,height=140,channels=4,stride=width*channels;
function comparePixels(actual,native){
 const neighbors=[-stride-channels,-stride,-stride+channels,-channels,0,channels,stride-channels,stride,stride+channels];
 let peak=0,sum=0,core=0,error=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const at=y*stride+x*channels;
  let pixelPeak=0;
  for(let c=0;c<channels;c++){
   const delta=Math.abs(actual[at+c]-native[at+c]);
   pixelPeak=Math.max(pixelPeak,delta);
   if(c<3)sum+=delta;
  }
  peak=Math.max(peak,pixelPeak);
  if(x===0||y===0||x===width-1||y===height-1)continue;
  let solid=true;
  checkNeighbors: for(const offset of neighbors){
   for(let c=0;c<channels;c++)if(Math.abs(native[at+offset+c]-native[at+c])>2){solid=false;break checkNeighbors;}
  }
  if(solid){core++;error=Math.max(error,pixelPeak);}
 }
 return {core,error,peak,mean:sum/(width*height*3)};
}
test('Original sRGB PNG image keeps native alpha, clipping and group effect blending beside vectors',{timeout:60000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-svg-image-')),binary=process.env.CANVAS_NATIVE_ENGINE,engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),service=new DesignRaster({binary,root:path.join(root,'jobs'),renderer,store});let browser;
 await withNativeOwner({root,signal:t.signal},async owner=>{owner.service(service);
  browser=await owner.browser(await chromium.launchPersistentContext(path.join(root,'browser'),{headless:true,executablePath:process.env.CANVAS_CHROMIUM}));const page=await browser.newPage(),font=(await fs.readFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'))).toString('base64'),pixels=new Uint8Array(64*48*4);
  for(let y=0;y<48;y++)for(let x=0;x<64;x++){const at=(y*64+x)*4;pixels.set([x<32?224:32,y<24?48:192,128,[16,64,128,255][Math.floor(x/16)]],at);}
  const source='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data:pixels,channels:4,depth:8})).toString('base64'),frame={width:260,height:140},clip={subpaths:[{closed:true,knots:[[100,52],[145,52],[145,82],[100,82]].map(anchor=>({anchor}))}]},clipSvg=body=>'<defs><clipPath id="original-clip"><rect x="100" y="52" width="45" height="30"/></clipPath></defs><g clip-path="url(#original-clip)">'+body+'</g>';
  const allCases=['image-blend','image-crop','image-rgb','image-clip','image-own-shadow','image-own-shadow-multiply','image-own-shadow-clip','group-clip','group-shadow-blend','edited-filter','edited-crop-filter','edited-graph','edited-resize','edited-own-shadow','edited-group-clip','edited-group-shadow','placed-overshoot','placed-resize','placed-rotate','placed-clip','placed-group','placed-shadow','placed-background','placed-background-clip','placed-background-shadow'];const requested=process.env.CANVAS_SVG_IMAGE_CASE?.split(','),cases=allCases.filter(name=>!requested||requested.includes(name));assert(cases.length&&(!requested||requested.every(name=>cases.includes(name))),'Choose existing SVG image proof case names.');for(const kind of cases){owner.check();
   const edited=kind.startsWith('edited-'),grouped=kind.startsWith('group-')||kind.startsWith('edited-group-')||kind==='placed-group',groupShadow=kind==='group-shadow-blend'||kind==='edited-group-shadow',ownShadow=kind.startsWith('image-own-shadow')||kind==='edited-own-shadow'||kind==='placed-shadow',placedField=kind.startsWith('placed-'),imageBackground=kind.startsWith('placed-background'),backgroundShadow=kind==='placed-background-shadow',imageIndex=imageBackground?2:1;
   const image={kind:'image',objectId:'original-image',graph:{source},matrix:[1,0,0,1,120,70],opacity:.7,blend:kind==='image-blend'?'screen':'normal'},text={kind:'text',textId:'owned',font:'f',size:48,weight:400,italic:false,fill:'#1463af80',matrix:[1,0,0,1,30,85],warp:{warpStyle:'arc',bend:45},lines:[{text:'OO fi',x:0,y:0}],opacity:1,blend:kind==='image-blend'?'multiply':'normal'},input={width:260,height:140,background:'#a060c0',fonts:[{id:'f',family:'Image vector oracle',base64:font}],objects:[{kind:'rect',width:220,height:110,matrix:[1,0,0,1,125,70],fill:'#40a0c0',opacity:.35},image,text],groups:[]};
   if(kind==='image-crop')image.graph.crop={x:8,y:8,w:48,h:32};if(kind==='image-rgb'){const data=new Uint8Array(64*48*3);for(let i=0;i<64*48;i++)data.set(pixels.slice(i*4,i*4+3),i*3);image.graph.source='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data,channels:3,depth:8})).toString('base64');}if(kind==='image-clip')image.clips=[clip];if(ownShadow){image.styles=[{kind:'dropShadow',color:[0,.5,1,.5],size:4,distance:12,angle:135}];if(kind!=='image-own-shadow')image.blend='multiply';if(kind.endsWith('clip'))image.clips=[clip];}if(grouped)input.groups=[{start:1,end:3,opacity:.65,blend:'multiply',clips:[clip],...(groupShadow?{styles:[{kind:'dropShadow',color:[0,.5,1,.5],size:4,distance:12,angle:135}]}:{})}];
   if(edited){image.imageFilters=[{type:'brightness',value:.08}];if(kind==='edited-filter')image.blend='screen';if(kind==='edited-crop-filter')image.imageCrop={x:8,y:8,w:48,h:32};if(kind==='edited-graph'){delete image.imageFilters;image.graph.adjustments=[{kind:'Exposure',value:-25,opacity:100}];}if(kind==='edited-resize'){image.graph.operations=[{label:'Image size and resampling',settings:{width:32,height:24,method:'nearest'}}];image.matrix=[.5,0,0,.5,120,70];}}
   if(placedField)image.matrix=kind==='placed-rotate'?[Math.cos(Math.PI/6),.5,-.5,Math.cos(Math.PI/6),120,70]:[1.4,0,0,1.2,120,70];if(kind==='placed-clip')image.clips=[clip];
   if(placedField&&kind!=='placed-overshoot'){const smooth=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)smooth.set([70+2*x,80+2*y,130,128],(y*64+x)*4);image.graph.source='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data:smooth,channels:4,depth:8})).toString('base64');}
   if(kind==='placed-overshoot'){const before=structuredClone(input);await assert.rejects(service.render(randomUUID(),input,{outlineTargets:['owned'],imageSources:[1],imagePlacementSources:[1]}),/HDR, negative or nonfinite/);assert.deepEqual(input,before);assert.equal(service.busy,false);console.log(JSON.stringify({kind,rangeRefusal:true,sourceUnchanged:true}));continue;}
   if(imageBackground){const background={kind:'rect',width:64,height:48,matrix:[...image.matrix],fill:'#d0c03080',opacity:1,blend:'normal',...(backgroundShadow?{styles:[{kind:'dropShadow',color:[0,.5,1,.5],size:4,distance:12,angle:135}]}:{})};image.opacity=1;image.blend='normal';input.objects.splice(1,0,background);input.groups=[{start:1,end:3,hitId:image.objectId,backgroundFor:image.objectId,opacity:.7,blend:'multiply',...(kind==='placed-background-clip'?{clips:[clip]}:{})}];}
   const before=structuredClone(input),options={outlineTargets:['owned'],...(edited||placedField?{imageSources:[imageIndex]}:{}),...(placedField?{imagePlacementSources:[imageIndex]}:{}),...(ownShadow||backgroundShadow?{shadowObjects:[1],shadowFrame:{x:0,y:0,...frame}}:{}),...(groupShadow?{shadowGroups:[0],shadowFrame:{x:0,y:0,...frame}}:{})},out=await service.render(randomUUID(),input,options),budget={work:0},sourceNode=ownShadow?{...image,styles:[],opacity:1}:image,owned=edited||placedField?nativeSvgImageField(sourceNode,out.imageFields[0],imageIndex,budget,frame):nativeSvgImage(sourceNode,budget),imageMarkup=(()=>{let markup=image.clips?.length?clipSvg(owned.markup):owned.markup;if(!imageBackground)return markup;const b=input.objects[1],shadow=backgroundShadow&&!out.shadows[0].empty?'<image width="'+out.shadows[0].width+'" height="'+out.shadows[0].height+'" x="'+out.shadows[0].x+'" y="'+out.shadows[0].y+'" href="data:image/png;base64,'+out.shadows[0].base64+'"/>':'',background='<rect x="-32" y="-24" width="64" height="48" transform="matrix('+b.matrix.join(' ')+')" fill="rgb(208,192,48)" opacity="'+(128/255)+'"/>';markup='<g opacity=".7">'+linearSvgLayers([shadow,background,markup].filter(Boolean),frame,budget)+'</g>';return kind==='placed-background-clip'?clipSvg(markup):markup;})(),textMarkup='<path d="'+out.outlines[0].paths.join(' ')+'" fill="#1463af80"/>',parts=['<rect width="260" height="140" fill="#a060c0"/>','<rect x="15" y="15" width="220" height="110" fill="#40a0c0" opacity=".35"/>'],modes=['source-over','source-over'],effects=[undefined,undefined];
   if(grouped){const body=clipSvg(linearSvgLayers([imageMarkup,textMarkup],frame,budget));parts.push(groupShadow?body:'<g opacity=".65">'+body+'</g>');modes.push('multiply');if(groupShadow){const s=out.groupShadows[0];effects.push({shadow:s.empty?'':'<image x="'+s.x+'" y="'+s.y+'" width="'+s.width+'" height="'+s.height+'" href="data:image/png;base64,'+s.base64+'"/>',opacity:.65});}else effects.push(undefined);}
   else{parts.push(imageMarkup,textMarkup);modes.push(imageBackground?'multiply':image.blend,text.blend);if(ownShadow){const s=out.shadows[0];effects.push({shadow:s.empty?'':'<image x="'+s.x+'" y="'+s.y+'" width="'+s.width+'" height="'+s.height+'" href="data:image/png;base64,'+s.base64+'"/>',opacity:image.opacity},undefined);}else effects.push(undefined,undefined);}
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="260" height="140">'+linearSvgLayers(parts,frame,budget,modes,effects)+'</svg>';assert(svg.includes('href="'+owned.source+'"'));assert(svg.includes('<path'));assert.deepEqual(input,before);
   if(placedField){
    const restored=JSON.parse(JSON.stringify(input)),replayed=await service.render(randomUUID(),restored,options);assert.deepEqual(decode(Buffer.from(replayed.base64,'base64')).data,decode(Buffer.from(out.base64,'base64')).data,'Portable source-only scene replay preserves native pixels.');assert.deepEqual(input,before);assert(!JSON.stringify(restored).includes('imageFields'),'Never persist export-only image fields over editable resources.');
    const svgFile=path.join(root,'independent-'+kind+'.svg');await fs.writeFile(svgFile,svg);const previous=await engine.request('session.list'),opened=await engine.request('doc.open',{path:svgFile});let independently;
    try{independently=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64')).data;}finally{await engine.request('doc.close',{index:opened.index});if(previous.active!==null&&previous.active!==undefined)await engine.request('engine.execute',{command:'document.activate',params:{document:previous.active}});}
    assert.deepEqual(await engine.request('session.list'),previous);
    const {core,error,peak,mean}=comparePixels(independently,decode(Buffer.from(out.base64,'base64')).data);
    console.log(JSON.stringify({kind,renderer:'pinned-resvg-import',core,error,peak,mean,portableReplay:true}));
    assert(core>100&&error<=6&&peak<40&&mean<3,'Preserve native linear ownership in independent placed-photo SVG import.');
   }
   const raster=await page.evaluate(async svg=>{
    const image=new Image();image.src='data:image/svg+xml;base64,'+btoa(svg);await image.decode();
    const canvas=document.createElement('canvas');canvas.width=260;canvas.height=140;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const data=ctx.getImageData(0,0,260,140).data;
    let bytes='';
    for(let i=0;i<data.length;i+=8192)bytes+=String.fromCharCode(...data.subarray(i,i+8192));
    return btoa(bytes);
   },svg);
   const native=decode(Buffer.from(out.base64,'base64')).data,actual=Buffer.from(raster,'base64');
   assert.equal(actual.length,native.length);
   const {core,error,peak,mean}=comparePixels(actual,native);
   console.log(JSON.stringify({kind,core,error,peak,mean}));
   assert(core>100&&error<=6&&peak<40&&mean<3,'Preserve original image pixels and native linear paint ownership without a flattened-page substitute.');
  }
 });
});
