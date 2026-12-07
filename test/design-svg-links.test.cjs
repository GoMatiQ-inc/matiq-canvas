const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),ts=require('typescript'),{chromium}=require('playwright/test');
const compile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('Actual detached SVG renderer keeps safe links outside native paint filters with original ordered hit geometry',{timeout:60000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-svg-links-'));let context;
 try{
  const base=path.resolve(__dirname,'../vendor/doory/frontend/src/editor/engine'),style=await fs.readFile(path.join(base,'api/style.ts'),'utf8'),safe=style.slice(style.indexOf('export function safeLinkUrl'),style.indexOf("\nexport type DashStyle"));
  const nativeSource=await fs.readFile(path.resolve(__dirname,'../src/native-design.ts'),'utf8'),ast=ts.createSourceFile('native-design.ts',nativeSource,ts.ScriptTarget.ES2022,true),clip=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='vectorClipWrapper');assert(clip);
  const sources={hitClip:compile("const nativePathD=require('paths').nativePathD;export "+clip.getText(ast)),paths:compile(await fs.readFile(path.resolve(__dirname,'../src/photo-path-data.mjs'),'utf8')),links:compile(await fs.readFile(path.join(base,'export/svgLinks.ts'),'utf8')),render:compile(await fs.readFile(path.join(base,'render.ts'),'utf8')),safe:compile(safe),gradient:compile(await fs.readFile(path.join(base,'export/svgGradients.ts'),'utf8'))};
  context=await chromium.launchPersistentContext(path.join(root,'browser'),{headless:true,executablePath:process.env.CANVAS_CHROMIUM});const page=await context.newPage(),requests=[];await fs.writeFile(path.join(root,'index.html'),'<!DOCTYPE html><body></body>');await page.goto('file://'+path.join(root,'index.html'));
  page.on('request',request=>requests.push(request.url()));await page.addScriptTag({path:require.resolve('fabric')});
  const proof=await page.evaluate(async sources=>{
   const load=(code,modules)=>{const exports={};new Function('exports','require',code)(exports,name=>{if(!(name in modules))throw Error('Declare SVG link proof dependency '+name);return modules[name];});return exports;};
   const safe=load(sources.safe,{}),paths=load(sources.paths,{}),hitClips=load(sources.hitClip,{paths}),links=load(sources.links,{fabric, '../objects/dory':{asDory:o=>o},'../api/style':safe}),gradient=load(sources.gradient,{fabric});
   fabric.FabricObject.customProperties=['id','link'];
   const renderer=load(sources.render,{fabric,'./api/style':safe,'./objects/dory':{asDory:o=>o},'./objects/background':{buildBackground:async()=>null,installBackground(){}},'./export/svgEmbed':{embedImages:async svg=>svg},'./export/svgGradients':gradient,'./export/svgLinks':links,'./serialization':{deserializeObjects:async rows=>fabric.util.enlivenObjects(rows)}});
   const sourceCanvas=document.createElement('canvas');sourceCanvas.width=64;sourceCanvas.height=48;sourceCanvas.getContext('2d').fillRect(0,0,64,48);
   const make=async()=>{
    const image=await fabric.FabricImage.fromURL(sourceCanvas.toDataURL());image.set({id:'image',left:70,top:60,width:40,height:30,cropX:5,cropY:3,originX:'center',originY:'center',angle:30,scaleX:1.4,scaleY:1.2,strokeWidth:0});
    const child=new fabric.Rect({id:'child',left:120,top:60,width:18,height:18,fill:'blue',strokeWidth:0,link:{url:'https://child.example/path?x=1&y=2'}});
    const group=new fabric.Group([image,child],{id:'group',link:{url:'https://group.example/'},subTargetCheck:true});
    const blocker=new fabric.Rect({id:'blocker',left:66,top:56,width:8,height:8,fill:'red',strokeWidth:0});
    const text=new fabric.Rect({id:'text',left:180,top:20,width:40,height:30,fill:'green',strokeWidth:0,link:{url:'http://text.example/'}});return [group,blocker,text].map(o=>o.toObject(['id','link']));
   };
   const sourcePaths=new Map([[0,['M30 30 L155 30 L155 90 L30 90 Z']]]),visualClip=hitClips.vectorClipWrapper([{source:0}],{x:0,y:0,width:260,height:140},sourcePaths),textClip=hitClips.vectorClipWrapper([{source:0}],{x:0,y:0,width:260,height:140},sourcePaths,true);
   let invertedRefused=false,imageRefused=false;try{hitClips.vectorClipWrapper([{source:0,inverted:true}],{x:0,y:0,width:260,height:140},sourcePaths,true);}catch{invertedRefused=true;}try{hitClips.vectorClipWrapper([{source:1}],{x:0,y:0,width:260,height:140},new Map([[1,{base64:'unused'}]]),true);}catch{imageRefused=true;}
   const clips=new Map([['group',{before:'<defs><clipPath id="owned-link-clip"><rect x="30" y="30" width="125" height="60"/></clipPath></defs><g clip-path="url(#owned-link-clip)">',after:'</g>',hit:textClip,compose:parts=>parts.join('')}]]);
   const hit=new Map([['text','<path d="M190 100 L230 100 L210 130 Z" fill="#000000"/>']]),nativeText=new Map([['text','<path d="M190 100 L230 100 L210 130 Z" fill="#008000"/>']]),nativeImages=new Map([['image','<rect width="260" height="140" fill="#eeeeee"/>']]);
   const compose=parts=>'<defs><filter id="page-paint"><feMerge>'+parts.map((part,i)=>'<feImage href="#part'+i+'"/>').join('')+'</feMerge></filter>'+parts.map((part,i)=>'<g id="part'+i+'">'+part+'</g>').join('')+'</defs><rect width="260" height="140" filter="url(#page-paint)"/>';
   const options={nativeText,nativeImages,nativeLinkGeometry:hit,nativeGroupClips:clips,nativePageCompose:compose};
   const source={objects:await make(),background:{type:'solid',color:'#fff'}}, before=JSON.stringify(source), portable=JSON.parse(before);
   const svg=await renderer.renderPageToSvg(source,{width:260,height:140},{}, {...options,links:true}), plain=await renderer.renderPageToSvg(portable,{width:260,height:140},{}, {...options,links:false});
   const pixels=async markup=>{const image=new Image();image.src='data:image/svg+xml;base64,'+btoa(markup);await image.decode();const canvas=document.createElement('canvas');canvas.width=260;canvas.height=140;canvas.getContext('2d').drawImage(image,0,0);return [...canvas.getContext('2d').getImageData(0,0,260,140).data];};
   const linkedPixels=await pixels(svg),ordinaryPixels=await pixels(plain),pixelEqual=linkedPixels.every((v,i)=>v===ordinaryPixels[i]),sourceUnchanged=JSON.stringify(source)===before&&JSON.stringify(portable)===before;
   document.body.style.margin='0';document.body.innerHTML=svg;const linkAt=(x,y)=>document.elementFromPoint(x,y)?.closest('a')?.getAttribute('href')??null;
   const points={image:linkAt(55,58),blocker:linkAt(70,60),child:linkAt(126,66),outsideClip:linkAt(60,25),outsideImage:linkAt(250,135),nativeGlyph:linkAt(210,110),oldTextBox:linkAt(190,30)};
   const anchors=[...document.querySelectorAll('a')].map(a=>({href:a.getAttribute('href'),inDefs:!!a.closest('defs'),images:a.querySelectorAll('image').length}));
   let unsafe=false;const bad=await make();bad[2].link={url:'javascript:alert(1)'};try{await renderer.renderPageToSvg({objects:bad,background:{type:'solid',color:'#fff'}},{width:260,height:140},{},{...options,links:true});}catch(error){unsafe=error.message.includes('HTTP or HTTPS');}
   const ordinary=await renderer.renderPageToSvg({objects:await make(),background:{type:'solid',color:'#fff'}},{width:260,height:140},{},{links:true});
   return {points,anchors,unsafe,ordinary,svg,pixelEqual,sourceUnchanged,textHitProof:{paintStillMask:visualClip.before.includes('<mask'),hitClipOnly:textClip.before.includes('<clipPath')&&!textClip.before.includes('<mask'),invertedRefused,imageRefused,admittedText:!links.svgLinkNeedsMask([{source:0}],new Set([0]))},maskGuard:[links.svgLinkNeedsMask([{children:[{subpaths:[]}]}]),links.svgLinkNeedsMask([{inverted:true}]),links.svgLinkNeedsMask([{source:0}]),links.svgLinkNeedsMask([{clip:{source:1}}])]};
  },sources);
  assert.deepEqual(proof.points,{image:'https://group.example/',blocker:null,child:'https://child.example/path?x=1&y=2',outsideClip:null,outsideImage:null,nativeGlyph:'http://text.example/',oldTextBox:null});
  assert(Object.values(proof.textHitProof).every(Boolean),'Use original native text paths for hit-only clipping while preserving visual masks and rejecting unproved inversion/image masks.');
  assert.deepEqual(proof.maskGuard,[false,true,true,true],'Require separate geometric interaction ownership for every inverted or source-derived mask.');
  assert(proof.pixelEqual&&proof.sourceUnchanged,'Invisible interaction geometry preserves every output pixel and original/portable document JSON.');
  assert(proof.anchors.length>=3&&proof.anchors.every(a=>!a.inDefs&&!a.images));assert(proof.unsafe);assert(proof.ordinary.includes('href="https://group.example/"'));assert(!proof.svg.includes('javascript:'));assert.deepEqual(requests,[]);
 }finally{await context?.close();await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
