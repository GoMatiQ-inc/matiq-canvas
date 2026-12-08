const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {writeAtomicFile}=require('./atomic-file.cjs');
const {localTypeFaces,localFontId}=require('../photo-fonts.mjs');
const bundled={'Source Serif 4':'SourceSerif4-Regular.ttf','Source Sans 3':'SourceSans3-Regular.ttf','Inter':'Inter-Regular.ttf','JetBrains Mono':'JetBrainsMono-Regular.ttf'};
class NativeFonts{
 constructor({engine,root,resources=path.resolve(__dirname,'../../vendor/designcraft/assets/fonts')}){this.engine=engine;this.root=root;this.resources=resources;this.ready=new Set();this.local=new Map();}
 async ensureAsset(asset){
  localTypeFaces({localTypeFaces:[asset]});const bytes=Buffer.from(asset.base64,'base64');if(bytes.toString('base64')!==asset.base64||bytes.length>8*1024*1024||createHash('sha256').update(bytes).digest('hex')!==asset.hash)throw Error('Restore the exact selected font bytes; their retained hash does not match.');
  const id=localFontId(asset.hash);if(this.local.has(id))return this.local.get(id);const family='CanvasPhoto_'+asset.hash,file=path.join(this.root,'fonts',asset.hash+'.font');await writeAtomicFile(file,bytes);await this.engine.request('canvas.registerFont',{path:file,alias:family});const info=await this.engine.request('engine.execute',{command:'type.fonts',params:{family}});if(info.faces?.length!==1)throw Error('Choose an individual local font face instead of a font collection.');const face=info.faces[0],weight=Number(face.weight);if(!Number.isFinite(weight)||weight<1||weight>1000)throw Error('Choose a local font with a valid weight.');const result={family,weight:Math.round(weight),italic:!!face.italic};this.local.set(id,result);return result;
 }
 async prepareGraph(graph){for(const asset of localTypeFaces(graph))await this.ensureAsset(asset);for(const family of new Set([...(graph.vectorLayers||[]).filter(l=>l.type==='text').map(l=>l.font||'Inter'),...(graph.nativeEdits||[]).filter(e=>e.kind==='type').map(e=>e.patch?.format?.style.font)].filter(Boolean)))if(!family.startsWith('local:'))await this.ensure(family);}
 async style(font){if(!font?.startsWith('local:')){await this.ensure(font);return {font};}const face=this.local.get(font);if(!face)throw Error('Restore the selected local font before native text layout.');return {font:face.family,weight:face.weight,italic:face.italic,fauxBold:false,fauxItalic:false};}
 async check(layer,font,range){if(font?.startsWith('local:'))await this.engine.request('canvas.typeFaceCheck',{layer,alias:this.local.get(font)?.family,...(range?{range}:{})});}
 async ensure(family){
  if(this.ready.has(family))return;
  const name=bundled[family];if(!name)throw Error('Choose Source Serif 4, Source Sans 3, Inter or JetBrains Mono for native editable text. Other local fonts need explicit import and qualification.');
  const bytes=await fs.readFile(path.join(this.resources,name)),file=path.join(this.root,'fonts',createHash('sha256').update(bytes).digest('hex')+'.ttf');
  await writeAtomicFile(file,bytes);await this.engine.request('canvas.registerFont',{path:file});
  const info=await this.engine.request('engine.execute',{command:'type.fonts',params:{family}});
  if(!info.faces?.length)throw Error('The bundled '+family+' font did not register with its exact family. Reinstall the verified font resources.');
  this.ready.add(family);
 }
}
module.exports={NativeFonts,bundledFamilies:Object.keys(bundled)};
