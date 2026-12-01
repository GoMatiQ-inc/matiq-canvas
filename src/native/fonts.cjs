const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {writeAtomicFile}=require('./atomic-file.cjs');
const bundled={'Source Serif 4':'SourceSerif4-Regular.ttf','Source Sans 3':'SourceSans3-Regular.ttf','Inter':'Inter-Regular.ttf','JetBrains Mono':'JetBrainsMono-Regular.ttf'};
class NativeFonts{
 constructor({engine,root,resources}){this.engine=engine;this.root=root;this.resources=resources;this.ready=new Set();}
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
module.exports={NativeFonts};
