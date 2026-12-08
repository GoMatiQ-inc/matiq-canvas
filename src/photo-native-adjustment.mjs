import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
const number=(min,max)=>({min,max}),boolean={boolean:true},color={color:true};
const levels={inBlack:number(0,253),inWhite:number(2,255),gamma:number(.01,9.99),outBlack:number(0,255),outWhite:number(0,255)},hsl={hue:number(-180,180),saturation:number(-100,100),lightness:number(-100,100),range:{array:number(-360,720),length:4}},channels=['red','green','blue','cyan','magenta','yellow','black','gray','lightness','a','b'],hues=['reds','yellows','greens','cyans','blues','magentas'];
const curve={array:{tuple:[number(0,255),number(0,255)]},minLength:2,maxLength:256};
export const nativeAdjustmentSchemas={
 exposure:{exposure:number(-20,20),offset:number(-.5,.5),gamma:number(.01,9.99)},
 brightnessContrast:{brightness:number(-150,150),contrast:number(-100,100),legacy:boolean},
 threshold:{level:{...number(1,255),integer:true}},posterize:{levels:{...number(2,255),integer:true}},vibrance:{vibrance:number(-100,100),saturation:number(-100,100)},
 hueSaturation:{hue:number(-180,360),saturation:number(-100,100),lightness:number(-100,100),colorize:boolean,...Object.fromEntries(hues.map(key=>[key,{object:hsl}]))},
 levels:{...levels,...Object.fromEntries(channels.map(key=>[key,{object:levels}]))},
 curves:{points:curve,pencil:boolean,...Object.fromEntries(channels.map(key=>[key,curve]))},
 colorBalance:{...Object.fromEntries(['shadows','midtones','highlights'].map(key=>[key,{array:number(-100,100),length:3}])),preserveLuminosity:boolean},
 blackWhite:{...Object.fromEntries(hues.map(key=>[key,number(-200,300)])),tint:boolean,tintColor:color},
 photoFilter:{color,density:number(0,100),preserveLuminosity:boolean},
 channelMixer:{...Object.fromEntries(['red','green','blue','gray'].map(key=>[key,{array:number(-200,200),length:4}])),monochrome:boolean},
 gradientMap:{stops:{array:{tuple:[number(0,1),color]},minLength:2,maxLength:64},reverse:boolean,dither:boolean},
 selectiveColor:{method:{values:['relative','absolute']},...Object.fromEntries([...hues,'whites','neutrals','blacks'].map(key=>[key,{array:number(-100,100),length:4}]))},
 colorLookup:{interpolation:{values:['trilinear','tetrahedral']},dither:boolean},invert:{}
};
function object(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function check(value,spec,label){
 if(spec.object){if(!object(value)||!Object.keys(value).length||Object.keys(value).some(key=>!Object.hasOwn(spec.object,key)))throw Error('Choose supported '+label+' fields.');for(const [key,item]of Object.entries(value))check(item,spec.object[key],label+' '+key);return;}
 if(spec.array||spec.tuple){if(!Array.isArray(value)||value.length<(spec.length??spec.minLength??spec.tuple.length)||value.length>(spec.length??spec.maxLength??spec.tuple.length))throw Error('Restore the bounded '+label+' entries.');value.forEach((item,index)=>check(item,spec.array||spec.tuple[index],label+' '+(index+1)));return;}
 if(spec.boolean){if(typeof value!=='boolean')throw Error('Choose an explicit '+label+' state.');return;}
 if(spec.color){if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))throw Error('Choose a six-digit '+label+' color.');return;}
 if(spec.values){if(!spec.values.includes(value))throw Error('Choose a listed '+label+'.');return;}
 if(typeof value!=='number'||!Number.isFinite(value)||value<spec.min||value>spec.max||spec.integer&&!Number.isInteger(value))throw Error('Set '+label+' between '+spec.min+' and '+spec.max+'.');
}
export function nativeAdjustmentPatch(kind,patch,context={}){
 if(typeof kind!=='string'||!Object.hasOwn(nativeAdjustmentSchemas,kind))throw Error('This retained Adjustment kind stays preserved; its parameters cannot be edited by the connected native route.');
 check(patch,{object:nativeAdjustmentSchemas[kind]},kind);if(!Object.keys(patch).length)throw Error('Change at least one retained Adjustment parameter.');
 if(kind==='brightnessContrast'&&patch.contrast!==undefined&&patch.contrast< -50&&(patch.legacy??context.legacy)!==true)throw Error('Enable legacy contrast before choosing a contrast below -50.');
 if(kind==='hueSaturation'){const colorize=patch.colorize??context.colorize??false;if(patch.hue!==undefined&&(patch.hue<(colorize?0:-180)||patch.hue>(colorize?360:180)))throw Error('Keep Hue in the selected Colorize range.');if(colorize&&patch.saturation!==undefined&&patch.saturation<0)throw Error('Keep Colorize saturation between 0 and 100.');}
 if(kind==='levels')for(const key of [null,...channels]){const row=key===null?patch:patch[key];if(!row)continue;const source=key===null?context:context[key]||{},black=row.inBlack??source.inBlack,white=row.inWhite??source.inWhite;if(black!==undefined&&white!==undefined&&white-black<2-1e-5)throw Error('Keep the levels white input at least two units above its black input.');}
 if(kind==='curves')for(const [key,points]of Object.entries(patch))if(key!=='pencil'&&points.some((point,index)=>index&&point[0]<=points[index-1][0]))throw Error('Keep curve inputs strictly increasing.');
 if(kind==='gradientMap'&&patch.stops?.some((stop,index)=>index&&stop[0]<patch.stops[index-1][0]))throw Error('Keep gradient stops in source order.');
 return structuredClone(patch);
}
export function editImportedAdjustment(image,id,kind,patch){
 const checked=nativeAdjustmentPatch(kind,patch),tree=retainedImportedLayers(image),source=tree.find(row=>row.id===id);if(source?.kind!=='Adjustment')throw Error('Select a retained Adjustment, or open Smart contents before editing its source.');
 const seen=new Set();for(let row=source;row;row=tree.find(parent=>parent.id===row.parent)){if(seen.has(row.id))throw Error('Restore an acyclic retained Adjustment parent tree.');seen.add(row.id);if(row.locked)throw Error('Unlock '+row.name+' before editing its Adjustment.');}
 nativeJournal(image).push({kind:'adjustment',layer:id,adjustmentKind:kind,patch:checked});delete image.nativeProject;
}
export function validateNativeAdjustmentTargets(program,importedLayers,graph){
 const initial=program?.originalInitial||graph;if(!(initial.nativeEdits||[]).some(action=>action.kind==='adjustment')&&!(program?.originalEvents||[]).some(({event,value})=>event.kind==='native'&&value.action.kind==='adjustment'))return;
 let rows=structuredClone(importedLayers);for(const change of (initial.nativeEdits?initial.nativeBaselineChanges:initial.nativeLayerChanges)||[]){const row=rows.find(row=>row.id===change.id);if(row&&change.locked!==undefined)row.locked=change.locked;}const advance=action=>{if(action.kind==='adjustment'){nativeAdjustmentPatch(action.adjustmentKind,action.patch);const target=rows.find(row=>row.id===action.layer);if(target?.kind!=='Adjustment')throw Error('Restore the exact live native Adjustment at its chronological edit.');if(target.adjustment&&(target.adjustment.unsupported||target.adjustment.kind!==action.adjustmentKind))throw Error('Keep the exact original native Adjustment kind at its chronological edit.');const checked=nativeAdjustmentPatch(action.adjustmentKind,action.patch,target.adjustment?.params),params=structuredClone(target.adjustment?.params||{});for(const [key,value]of Object.entries(checked))params[key]=value&&typeof value==='object'&&!Array.isArray(value)?{...params[key],...value}:value;target.adjustment={...target.adjustment,kind:action.adjustmentKind,params};const seen=new Set();for(let row=target;row;row=rows.find(parent=>parent.id===row.parent)){if(seen.has(row.id))throw Error('Restore an acyclic retained Adjustment parent tree.');seen.add(row.id);if(row.locked)throw Error('Unlock '+row.name+' before editing its Adjustment.');}}rows=retainedImportedLayers({importedLayers:rows,nativeEdits:[action],nativeBaselineChanges:[],nativeLayerChanges:[]});};
 for(const action of (program?.originalInitial||graph).nativeEdits||[])advance(action);
 for(const {event,value}of program?.originalEvents||[]){if(event.kind==='native')advance(value.action);else if(event.kind==='nativeProps'&&event.target.kind==='native'&&value.locked!==undefined)advance({kind:'props',layer:event.target.id,patch:{locked:value.locked}});else if(event.kind==='filterCreate'&&value.preparation.group){advance(value.preparation.group);advance(value.preparation.convert.action);}}
}
