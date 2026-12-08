const {patternTile}=require('./pattern-tile.cjs');
const LIMIT=16*1024*1024;
function preset(source,name){
 if(typeof name!=='string'||!name.trim()||name!==name.trim()||Array.from(name).length>120||/[\x00-\x1f\x7f]/.test(name))throw Error('Name the pattern with one to 120 characters, without surrounding spaces or control characters.');
 const tile=patternTile(source);return {id:tile.hash,name,source,width:tile.width,height:tile.height,depth:tile.bytes[24],bytes:tile.bytes.length};
}
function validate(items){
 if(!Array.isArray(items)||items.length>32)throw Error('Keep at most 32 saved patterns. Remove an unused preset before saving another.');
 const ids=new Set();let bytes=0;
 for(const item of items){if(!item||typeof item!=='object')throw Error('Preserve the damaged saved pattern catalog and restore a valid backup.');const actual=preset(item.source,item.name);if(item.id!==actual.id||ids.has(item.id)||['width','height','depth','bytes'].some(key=>item[key]!==actual[key]))throw Error('The saved pattern catalog is damaged. Preserve its local file and restore a valid backup.');ids.add(item.id);bytes+=actual.bytes;}
 if(bytes>LIMIT)throw Error('Keep saved pattern PNG data within 16 MiB. Remove an unused preset or choose a smaller tile.');
}
function createPatternPresets(store){
 let tail=Promise.resolve();
 return value=>{
  const result=tail.then(async()=>{
   if(!value||!['list','save','rename','remove'].includes(value.action))throw Error('Choose a listed saved-pattern action.');
   const saved=await store.read('state','pattern-presets');if(saved&&(saved.schema!==1||!Array.isArray(saved.items)))throw Error('Preserve the saved pattern catalog and use a supported backup.');
   const items=structuredClone(saved?.items||[]);validate(items);
   if(value.action==='list')return {items};
   let item;
   if(value.action==='save'){item=preset(value.source,value.name);const previous=items.find(p=>p.id===item.id);if(previous)return {item:previous,existing:true};items.push(item);}
   else{
    const index=items.findIndex(p=>p.id===value.id);if(index<0)throw Error('Refresh saved patterns before changing this preset.');
    if(value.action==='remove')items.splice(index,1);else{item=preset(items[index].source,value.name);items[index]=item;}
   }
   validate(items);await store.write('state','pattern-presets',{schema:1,items});return {item,saved:true};
  });
  // Keep each error visible to its caller while allowing an explicit retry.
  tail=result.then(()=>{},()=>{});return result;
 };
}
module.exports={createPatternPresets};
