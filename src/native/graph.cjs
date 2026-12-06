const {baseIsSmart}=require('../photo-smart-convert.mjs');
const {validateChannelTransforms,componentIndex,componentMoveParams}=require('../photo-channels.mjs');
const {patternTile}=require('./pattern-tile.cjs');
const {displacementMap}=require('./displacement.cjs');
const {placementKey:photoPlacementKey}=require('../photo-placement.mjs');
const {retainedPixelAnchor}=require('../photo-imported-layers.mjs');
const {photoLayerBlend}=require('../photo-layer-blends.mjs');
const {outputResample}=require('../photo-resample.mjs');
const {saveWorkPaths,restoreImportedClipping}=require('./saved-paths.cjs');
const {outlinePath,validateNativePath}=require('./path-data.cjs');
const {vectorMaskParams,validateVectorMaskActions}=require('./vector-masks.cjs');
const {encode,decode}=require('fast-png');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {writeAtomicFile}=require('./atomic-file.cjs');
const {nativeAdjustment}=require('./adjustments.cjs');
const {nativeStroke,nativeMaskStroke,nativeAlphaStroke,number,bucketSettings}=require('./paint.cjs');
const {nativeFilter}=require('./smart.cjs');
const {nativeVector}=require('./vectors.cjs');
const {nativeColor}=require('./color.cjs');
const {NativeFonts}=require('./fonts.cjs');
const {nativeGradient}=require('./fills.cjs');
const {nativeStyle}=require('./styles.cjs');
const {smartSelection}=require('./selections.cjs');
const {nativeLayers,unlockedSmartContents}=require('./files.cjs');
const {layerReference,copyRetainedLayer}=require('./retained-layers.cjs');
const {transformParams,composeAffine,relativeAffine}=require('../photo-transform.mjs');
const {photoLayers}=require('../photo-layer-order.mjs');
const workingProfiles=new Map([['sRGB','srgb'],['Display P3','display-p3'],['Adobe RGB','adobe-rgb-compat'],['ProPhoto RGB','prophoto-compat']]);
function workingDepth(graph){const settings=(graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Image color and depth').at(-1)?.settings;if(!settings)return 32;if(settings.model!=='RGB'||!workingProfiles.has(settings.profile)||settings.proof)throw Error('Choose a bundled RGB working profile without soft proof; retain other requested color settings.');const depth={'8-bit':8,'16-bit':16,'32-bit float':32}[settings.depth];if(!depth)throw Error('Choose an explicit native image bit depth.');return depth;}
function validateGraph(graph){
 if(!graph||typeof graph.source!=='string'||!/^data:image\/(png|jpeg|webp|bmp);base64,/.test(graph.source))throw Error('Choose an embedded PNG, JPEG, WebP or BMP image for the current native workflow.');
 outputResample(graph); photoLayers(graph);const depth=workingDepth(graph);
 for(const {layer}of photoLayers(graph))if(layer.blend!==undefined)photoLayerBlend(layer.blend);
 if(graph.paths!==undefined&&(!Array.isArray(graph.paths)||graph.paths.length>128))throw Error('Keep at most 128 retained work paths.');
 if(graph.nativePathsManaged!==undefined&&typeof graph.nativePathsManaged!=='boolean'||graph.nativePathsManaged&&!graph.nativeSource)throw Error('Manage imported saved paths only with their retained native source.');
 const pathIds=new Set();for(const p of graph.paths||[]){if(!p||typeof p.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(p.id)||pathIds.has(p.id)||typeof p.name!=='string'||!p.name.length||p.nativeIndex===undefined&&(!p.name.trim()||p.name.length>120)||p.nativeIndex!==undefined&&(p.name.length>10000||!Number.isSafeInteger(p.nativeIndex)||p.nativeIndex<0||typeof p.originalName!=='string'||!graph.nativePathsManaged))throw Error('Restore unique work path identities and names of 1–120 characters.');pathIds.add(p.id);outlinePath(p,{minimum:2,closed:p.closed??false});}

 if(graph.source.length>56*1024*1024)throw Error('Use an original image under 40 MiB for this native design workflow.');
 if(graph.cutout)throw Error('A simulated cutout cannot be used as a native mask. Run a qualified local selection model or paint an image mask.');
 const channelIds=new Set(),channelNames=new Set(),nativeChannelIndices=new Set();if(graph.channels!==undefined&&(!Array.isArray(graph.channels)||graph.channels.length>32))throw Error('Keep at most 32 saved alpha channels per image.');
 for(const channel of graph.channels||[]){
  if(!channel||typeof channel.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(channel.id)||channelIds.has(channel.id))throw Error('Restore unique retained alpha channel identities.');channelIds.add(channel.id);
  const imported=channel.nativeIndex!==undefined;
  if(imported&&(!graph.nativeSource||!Number.isSafeInteger(channel.nativeIndex)||channel.nativeIndex<0||nativeChannelIndices.has(channel.nativeIndex)||typeof channel.originalName!=='string'))throw Error('Restore a unique imported alpha channel identity.');if(imported)nativeChannelIndices.add(channel.nativeIndex);
  if(channel.deleted!==undefined&&(typeof channel.deleted!=='boolean'||!imported))throw Error('Retain imported alpha deletion as an explicit choice.');
  if(typeof channel.name!=='string'||!channel.name.trim()||channel.name!==channel.name.trim()||channel.name.length>120||!channel.deleted&&channelNames.has(channel.name.toLowerCase())&&(!imported||channel.name!==channel.originalName))throw Error('Use unique alpha channel names between 1 and 120 characters.');if(!channel.deleted)channelNames.add(channel.name.toLowerCase());
  if(channel.spot!==undefined){const spot=channel.spot;if(!spot||typeof spot!=='object'||Array.isArray(spot)||Object.keys(spot).sort().join(',')!=='color,solidity'||!Number.isFinite(spot.solidity)||spot.solidity<0||spot.solidity>100||!(typeof spot.color==='string'&&/^#[a-fA-F0-9]{6}$/.test(spot.color)||Array.isArray(spot.color)&&spot.color.length===3&&spot.color.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw Error('Choose a spot ink color and solidity between 0 and 100 percent.');}
  const selection=channel.selection;
  if(selection!==undefined||!imported){
   if(!selection||typeof selection.source!=='string'||!/^data:image\/png;base64,/.test(selection.source)||selection.source.length>24*1024*1024)throw Error('Restore an embedded PNG selection below 18 MiB for each alpha channel.');
   const bytes=Buffer.from(selection.source.split(',')[1],'base64');if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(16)!==selection.width||bytes.readUInt32BE(20)!==selection.height)throw Error('Restore each alpha channel at its retained selection dimensions.');
  }
  if(channel.strokes!==undefined&&(!Array.isArray(channel.strokes)||channel.strokes.length>10000))throw Error('Keep at most ten thousand strokes in each alpha channel.');for(const stroke of channel.strokes||[])nativeAlphaStroke(stroke,{depth,channel:0});validateChannelTransforms(channel);
 }
 if((graph.vectorLayers?.length||0)>128)throw Error('Use at most 128 vector layers per linked image.');
 for(const layer of graph.vectorLayers||[]){nativeVector(layer);if((layer.transforms?.length||0)>4096)throw Error('Keep at most 4096 vector transforms.');let afterMask=0;for(const action of layer.transforms||[]){const position=action.afterMask??0;if(!Number.isInteger(position)||position<afterMask||position>(layer.mask?.length||0))throw Error('Restore vector transforms with ordered mask positions.');afterMask=position;transformParams(action);}}
 if((graph.pixelLayers?.length||0)>128)throw Error('Use at most 128 native pixel layers per linked image.');
 const needsSource=stroke=>['clone','heal','spotHeal','remove'].includes(stroke.variant||stroke.tool)&&stroke.settings?.sample!=='current layer'&&!stroke.sampleSource;
 if((graph.vectorLayers?.length||graph.adjustments?.length||(graph.pixelLayers?.length||0)>1)&&[...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])].some(needsSource))throw Error('Capture a native sampling source before replaying this composite retouch stroke. The older stroke data remains retained; review and redraw it with the current tool.');
 for(const stroke of graph.strokes||[])nativeStroke(stroke,{depth});
 for(const layer of graph.pixelLayers||[]){if(layer.nativeLayerSource)layerReference(layer.nativeLayerSource);if(layer.nativePlacement&&(!layer.nativeLayerSource||!['pixel','native','root'].includes(layer.nativePlacement.above?.kind)||layer.nativePlacement.position!==undefined&&!['above','below','into'].includes(layer.nativePlacement.position)||layer.nativePlacement.above?.kind==='root'&&(layer.nativePlacement.position!==undefined||layer.nativePlacement.above.id!==undefined)||layer.nativePlacement.position==='into'&&layer.nativePlacement.above?.kind!=='native'||layer.nativePlacement.above.kind==='native'&&!Number.isSafeInteger(layer.nativePlacement.above.id)||layer.nativePlacement.above.kind==='pixel'&&typeof layer.nativePlacement.above.id!=='string'))throw Error('Restore the native parent placement of this refined layer.');number(layer.opacity,100,0,100,'pixel layer opacity');let after=0,afterMask=0;if((layer.moves?.length||0)>4096)throw Error('Keep at most 4096 pixel layer moves.');for(const move of layer.moves||[]){if(!Number.isInteger(move.after)||move.after<after||move.after>(layer.strokes?.length||0)||!move.settings&&!move.matrix&&![move.dx,move.dy].every(Number.isInteger))throw Error('Restore pixel layer moves with ordered stroke positions and finite integer offsets.');const maskPosition=move.afterMask??0;if(!Number.isInteger(maskPosition)||maskPosition<afterMask||maskPosition>(layer.mask?.length||0))throw Error('Restore pixel mask moves with ordered mask-stroke positions.');try{if(move.component!==undefined){componentMoveParams(move.component,move.dx,move.dy);if(move.settings||move.matrix)throw Error('Keep component movement separate from whole-layer transforms.');}else transformParams(move);}catch(error){throw Error('Restore the pixel layer move: '+error.message);}after=move.after;afterMask=maskPosition;}for(const stroke of layer.strokes||[])nativeStroke(stroke,{depth});}
 for(const layer of [...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[])])validateVectorMaskActions(layer.vectorMasks,layer.moves?.length||layer.transforms?.length||0);
 if(graph.nativeEdits){
  if(!Array.isArray(graph.nativeEdits)||graph.nativeEdits.length>4096)throw Error('Keep an imported edit history of at most 4096 actions.');
  const seen=new Set(),copyIds=new Set();let baseConverted=false;for(const action of graph.nativeEdits){
   if(['paint','mask'].includes(action.kind)){const key=action.kind+':'+action.id,stroke=(action.kind==='paint'?graph.strokes:graph.mask)?.find(stroke=>stroke.id===action.id);if(typeof action.id!=='string'||!stroke||seen.has(key)||!(stroke.nativeLayer==='base'||Number.isSafeInteger(stroke.nativeLayer)))throw Error('Restore each imported edit stroke and its original layer exactly once.');if(action.kind==='paint'&&stroke.nativeLayer==='base'&&baseConverted)throw Error('Edit smart-object contents before painting its original pixels.');seen.add(key);}
   else if(action.kind==='duplicate'){
    if(action.independentContents!==undefined&&typeof action.independentContents!=='boolean'||!Number.isSafeInteger(action.layer)||typeof action.name!=='string'||!action.name.length||action.name.length>10000||!Array.isArray(action.members)||!action.members.length||action.members.length>4096||action.members[0].source!==action.layer)throw Error('Restore a complete named imported layer copy.');
    const ids=new Set(),sources=new Set();for(const member of action.members){if(!Number.isSafeInteger(member.source)||member.source<0&&!copyIds.has(member.source)||!Number.isSafeInteger(member.id)||member.id>=0||copyIds.has(member.id)||ids.has(member.id)||sources.has(member.source))throw Error('Restore unique copied layer identities and existing source members.');ids.add(member.id);sources.add(member.source);}for(const id of ids)copyIds.add(id);if(copyIds.size>4096)throw Error('Keep at most 4096 copied imported layer identities.');
   }
   else if(action.kind==='group'){
    if(!Number.isSafeInteger(action.layer)||action.layer<0&&!copyIds.has(action.layer)||!Number.isSafeInteger(action.id)||action.id>=0||copyIds.has(action.id)||typeof action.name!=='string'||!action.name.trim()||action.name!==action.name.trim()||action.name.length>120)throw Error('Restore a unique imported group identity, existing source and name of 1–120 characters.');
    copyIds.add(action.id);if(copyIds.size>4096)throw Error('Keep at most 4096 created imported layer identities.');
   }
   else if(action.kind==='embedSmart'){if(action.layer!=='base'&&!Number.isSafeInteger(action.layer))throw Error('Choose a retained smart object before embedding contents.');}
   else if(action.kind==='resetSmart'){if(action.layer!=='base'&&!Number.isSafeInteger(action.layer))throw Error('Choose a retained smart object before resetting its transform.');}
   else if(action.kind==='convertSmart'){
    if(!(action.layer==='base'&&!graph.nativeSource||Number.isSafeInteger(action.layer))||!Array.isArray(action.masks)||action.masks.length>4096||new Set(action.masks.map(m=>m?.layer)).size!==action.masks.length||action.masks.some(m=>!(m?.layer==='base'&&action.layer==='base'||Number.isSafeInteger(m?.layer))||typeof m.enabled!=='boolean'))throw Error('Restore the retained smart-object conversion and mask states.');if(action.layer==='base'){if(baseConverted)throw Error('Convert the original image only once.');baseConverted=true;}
   }
   else if(action.kind==='ungroup'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained imported group before ungrouping.');}
   else if(action.kind==='replaceContents'){if(action.linked!==undefined&&typeof action.linked!=='boolean')throw Error('Choose an explicit local-source link state.');const ref=action.nativeSource;if(!(action.layer==='base'||Number.isSafeInteger(action.layer))||!ref||typeof ref.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(ref.id)||typeof ref.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(ref.sourceHash))throw Error('Restore a retained local smart-object replacement reference.');}
   else if(action.kind==='reparent'){if(!Number.isSafeInteger(action.layer)||action.parent!==null&&!Number.isSafeInteger(action.parent))throw Error('Choose a retained layer and a parent group or image root.');}
   else if(action.kind==='move'){if(!Number.isSafeInteger(action.layer)||!Number.isSafeInteger(action.target)||action.layer===action.target||!['above','below'].includes(action.position))throw Error('Choose two retained sibling layers and an above or below position.');}
   else if(action.kind==='moveComponent'){if(action.layer!=='base'&&!Number.isSafeInteger(action.layer))throw Error('Choose a retained raster for this recorded component move.');componentMoveParams(action.component,action.dx,action.dy);}
   else if(action.kind==='transform'){if(!(action.layer==='base'||Number.isSafeInteger(action.layer)))throw Error('Choose a retained layer for the imported transform.');try{transformParams(action);}catch(error){throw Error('Invalid imported transform: '+error.message);}}
   else if(action.kind==='vectorMask'){if(!(action.layer==='base'||Number.isSafeInteger(action.layer)))throw Error('Choose a retained vector mask layer.');if(action.mask!==null)vectorMaskParams(action.mask);}
   else if(action.kind==='delete'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained imported layer to delete.');}
   else if(action.kind==='props'){const patch=action.patch;if(patch&&Object.hasOwn(patch,'blend'))photoLayerBlend(patch.blend,{group:true});if(!Number.isSafeInteger(action.layer)||!patch||Object.entries(patch).some(([key,value])=>key==='blend'?false:key==='name'?typeof value!=='string'||!value.trim()||value!==value.trim()||value.length>120:key==='opacity'?typeof value!=='number'||!Number.isFinite(value)||value<0||value>1:!['visible','locked'].includes(key)||typeof value!=='boolean'))throw Error('Use a name of 1–120 characters and valid appearance or lock values for the imported edit.');}
   else throw Error('Restore a supported imported edit action.');
  }
 }
 for(const stroke of [...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])])if((stroke.variant||stroke.tool)==='colorReplacement'&&depth===32)throw Error('Color replacement requires 8-bit or 16-bit processing. Choose it explicitly in Image → Image color and depth; the float source is retained.');
 for(const operation of graph.operations||[])if(operation.enabled!==false&&operation.label!=='Image color and depth'&&operation.label!=='Image size and resampling'){if(operation.label==='Layer styles')nativeStyle(operation);else if(operation.tool==='gradient'&&operation.label==='Gradient')nativeGradient(operation);else nativeFilter(operation);}
 if(graph.opacity!==undefined&&(typeof graph.opacity!=='number'||!Number.isFinite(graph.opacity)||graph.opacity<0||graph.opacity>100))throw Error('Use image opacity between 0 and 100.');
 if(graph.blend&&graph.blend!=='normal')throw Error('Keep the Photo image-stack blend mode Normal; the design object retains its own blend setting.');
 for(const adjustment of graph.adjustments||[]){
  if(adjustment.enabled===false)continue;
  nativeAdjustment(adjustment);
 }
 if(graph.crop&&['x','y','w','h'].some(key=>!Number.isFinite(graph.crop[key])||graph.crop[key]<(['w','h'].includes(key)?1:0)))throw Error('Use a crop with finite positive dimensions inside the source image.');
 for(const change of graph.nativeLayerChanges||[])for(const key of ['maskPresent','maskEnabled'])if(change[key]!==undefined&&typeof change[key]!=='boolean')throw Error('Choose an explicit imported layer mask state.');
 for(const layer of [graph,...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[])]){for(const key of ['maskPresent','maskEnabled'])if(layer[key]!==undefined&&typeof layer[key]!=='boolean')throw Error('Choose an explicit layer mask '+key+' state.');if(layer.mask!==undefined&&(!Array.isArray(layer.mask)||layer.mask.length>10000))throw Error('Keep at most ten thousand mask strokes on each layer.');for(const stroke of layer.mask||[])if(stroke.kind==='native-mask')layerReference(stroke.nativeMaskSource);else nativeMaskStroke(stroke);}
 const strokes=[...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[]),...(graph.mask||[]),...(graph.pixelLayers||[]).flatMap(l=>l.mask||[]),...(graph.adjustments||[]).flatMap(a=>a.mask||[]),...(graph.vectorLayers||[]).flatMap(a=>a.mask||[]),...(graph.channels||[]).flatMap(c=>c.strokes||[])];
 for(const stroke of strokes){if(stroke.kind==='native-mask')continue;if(stroke.selectionSource&&(!/^data:image\/png;base64,/.test(stroke.selectionSource)||stroke.selectionSource.length>24*1024*1024))throw Error('Use an embedded PNG selection mask below 18 MiB.');if(!Array.isArray(stroke.points)||!stroke.points.length||stroke.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Keep the image open and replace the invalid mask stroke.');}
}
class GraphRenderer{
 constructor({engine,root,store,upscaler,fontRoot=path.resolve(__dirname,'../../vendor/designcraft/assets/fonts')}){this.engine=engine;this.root=root;this.store=store;this.upscaler=upscaler;this.fonts=new NativeFonts({engine,root,resources:fontRoot});}
 async preparePath({width,height,paths,operation,params={}}){
  for(const [key,value]of Object.entries({width,height}))if(!Number.isInteger(value)||value<1||value>4096)throw Error('Use a path '+key+' from 1 to 4096 pixels.');
  const combine=['combine','subtract','intersect','exclude'].includes(operation),edits={moveAnchors:['anchors','move','curvature'],moveHandle:['subpath','knot','handle','to','independent'],addAnchor:['subpath','knot','t'],deleteAnchor:['subpath','knot','segments'],convertPoint:['subpath','knot','out','curvature'],transform:['matrix'],setOperation:['subpaths','op']};
  if(!combine&&!Object.hasOwn(edits,operation))throw Error('Choose a listed native path operation.');
  if(!Array.isArray(paths)||paths.length<(combine?2:1)||paths.length>(combine?32:1))throw Error(combine?'Choose 2–32 paths in component order.':'Choose one retained path to edit.');
  const outlines=paths.map(input=>outlinePath(input,{minimum:2,closed:input.closed??false}));if(!params||typeof params!=='object'||Array.isArray(params)||Object.keys(params).some(key=>!(edits[operation]||[]).includes(key)))throw Error('Use only the listed parameters for this path edit.');
  const previous=await this.engine.request('session.list'),execute=(command,params={})=>this.engine.request('engine.execute',{command,params});let document,primaryError;
  try{document=(await this.engine.request('doc.new',{width,height,mode:'rgb',depth:32,background:'transparent'})).document;if(!Number.isInteger(document))throw Error('The native path document did not return its identity.');
   await execute('path.set',{name:'canvas-work',path:outlines[0]});
   if(combine)for(const path of outlines.slice(1))await execute('path.set',{name:'canvas-work',path,op:operation});else await execute('path.'+operation,{...params,name:'canvas-work'});
   const result=await execute('path.info',{name:'canvas-work'});return {nativePath:validateNativePath(result.path)};
  }catch(error){primaryError=error;throw error;}finally{if(document!==undefined)try{await this.engine.request('doc.close',{index:document});if(previous.active!==null&&previous.active!==undefined)await execute('document.activate',{document:previous.active});}catch(error){if(primaryError)throw new AggregateError([primaryError,error],'Path editing failed and cleanup could not finish. Preserve the photo and reopen Canvas.');throw error;}}
 }
 async prepareSelection({width,height,shape,settings={},existingSource}){
  for(const [key,value]of Object.entries({width,height}))if(!Number.isInteger(value)||value<1||value>4096)throw Error('Use a selection '+key+' from 1 to 4096 pixels.');if(width*height>16_000_000)throw Error('Use selection coverage up to 16 megapixels. The original remains retained.');
  if(!shape||!['rect','ellipse','lasso','path','modify'].includes(shape.kind))throw Error('Choose a geometric selection or a listed mask modifier.');
  const mode=shape.mode||'replace';if(!['replace','add','subtract','intersect'].includes(mode))throw Error('Choose a supported selection combination.');
  const feather=number(settings.feather,0,0,250,'selection feather');if(settings.antiAlias!==undefined&&typeof settings.antiAlias!=='boolean')throw Error('Choose an explicit anti-alias setting.');
  let command,workPath,params={mode,feather,antiAlias:settings.antiAlias??true};
  if(shape.kind==='modify'){const limits={expand:[1,500],contract:[1,500],feather:[0.1,1000],smooth:[1,500],border:[1,200]};if(shape.operation!=='inverse'&&!Object.hasOwn(limits,shape.operation))throw Error('Choose Inverse, Expand, Contract, Feather, Smooth or Border.');command=shape.operation==='inverse'?'select.inverse':'select.modify.'+shape.operation;params=shape.operation==='inverse'?{}:{radius:number(settings.amount,5,...limits[shape.operation],'selection radius'),applyAtCanvasBounds:settings.applyAtCanvasBounds??false};if(params.applyAtCanvasBounds!==undefined&&typeof params.applyAtCanvasBounds!=='boolean')throw Error('Choose an explicit canvas-boundary setting.');if(!existingSource)throw Error('Retain a selection before modifying its mask.');}
  else if(shape.kind==='path'){
   workPath=outlinePath(shape.path);command='path.toSelection';params.name='work';
  }
  else if(shape.kind==='lasso'){if(!Array.isArray(shape.points)||shape.points.length<3||shape.points.length>10000)throw Error('Keep a lasso between three and ten thousand points.');command='select.lasso';params={...params,points:shape.points.map(p=>[number(p.x,undefined,-100000,100000,'lasso X'),number(p.y,undefined,-100000,100000,'lasso Y')]),polygonal:settings.polygonal??false};if(typeof params.polygonal!=='boolean')throw Error('Choose an explicit polygonal-lasso setting.');}
  else{const rect=shape.rect||{};command='select.rect';params={...params,x:Math.round(number(rect.x,undefined,-100000,100000,'selection X')),y:Math.round(number(rect.y,undefined,-100000,100000,'selection Y')),width:Math.round(number(rect.w,undefined,0,100000,'selection width')),height:Math.round(number(rect.h,undefined,0,100000,'selection height')),ellipse:shape.kind==='ellipse'};if(settings.line!==undefined){if(!['row','column'].includes(settings.line))throw Error('Choose a single row or column selection.');params.line=settings.line;}}
  let maskFile;
  if(existingSource&&(mode!=='replace'||shape.kind==='modify')){if(typeof existingSource!=='string'||!/^data:image\/png;base64,/.test(existingSource)||existingSource.length>24*1024*1024)throw Error('Use an embedded PNG selection mask below 18 MiB.');const bytes=Buffer.from(existingSource.split(',')[1],'base64');if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height)throw Error('The existing selection must match the original image dimensions.');maskFile=path.join(this.root,'selections',createHash('sha256').update(bytes).digest('hex')+'.png');await writeAtomicFile(maskFile,bytes);}
  const previous=await this.engine.request('session.list'),execute=(command,params={})=>this.engine.request('engine.execute',{command,params});let document,primaryError;
  try{
   const created=await this.engine.request('doc.new',{width,height,mode:'rgb',depth:32,background:'transparent'});document=created.document;if(!Number.isInteger(document))throw Error('The native selection document did not return its identity.');
   const base=(await this.engine.request('doc.inspect')).activeLayer;
   if(maskFile){const placed=await this.engine.request('doc.place',{path:maskFile});if(placed.scale!==100||placed.bounds.some((value,index)=>value!==[0,0,width,height][index]))throw Error('Restore an unscaled selection mask at the original dimensions.');await execute('select.loadSelection',{channel:'transparency',layer:placed.layer});await execute('layer.delete',{layer:placed.layer});await execute('layer.select',{layer:base});}
   if(workPath)await execute('path.set',{name:'work',path:workPath});
   if(shape.kind!=='modify'||shape.operation==='inverse'||(await this.engine.request('doc.inspect')).hasSelection)await execute(command,params);
   if(shape.kind==='modify'&&settings.crop){const c=settings.crop;for(const key of ['x','y','w','h'])number(c[key],undefined,['w','h'].includes(key)?1:0,['x','w'].includes(key)?width:height,'selection crop '+key);if(c.x+c.w>width||c.y+c.h>height)throw Error('Keep selection crop bounds within the retained original.');if((await this.engine.request('doc.inspect')).hasSelection)await execute('select.rect',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),mode:'intersect'});}
   const selected=(await this.engine.request('doc.inspect')).hasSelection;if(typeof selected!=='boolean')throw Error('The native selection did not report its coverage. Preserve the mask and retry.');
   if(!selected)return {width,height,mime:'image/png',base64:Buffer.from(encode({width,height,data:new Uint8Array(width*height*4),channels:4})).toString('base64'),empty:true};
   await execute('edit.fill',{layer:base,target:'pixels',contents:'white',opacity:100,mode:'normal'});return {...await this.engine.request('canvas.render',{maxSide:4096}),empty:false};
  }catch(error){primaryError=error;throw error;}finally{if(document!==undefined)try{await this.engine.request('doc.close',{index:document});if(previous.active!==null&&previous.active!==undefined)await execute('document.activate',{document:previous.active});}catch(error){if(primaryError)throw new AggregateError([primaryError,error],'Selection preparation failed and its temporary document could not close. Preserve the photo and reopen Canvas.');throw error;}}
 }
 async capture({id,graph,name}){
  if(typeof name!=='string'||!name.trim()||name.trim().length>120)throw Error('Enter a history snapshot name between 1 and 120 characters.');
  return this.render({id,graph,historyCapture:name.trim()});
 }
 async captureSampling({id,graph,target,sample}){
  if(!['current layer','current and below','all layers'].includes(sample))throw Error('Choose a listed retouch sampling scope.');
  if(!target||!['base','native','pixel'].includes(target.kind))throw Error('Choose a retained pixel target before preparing retouch.');
  return this.render({id,graph,samplingCapture:{target,sample}});
 }
 async resample(engine,settings){if(settings.resample==='realesrgan'){if(!this.upscaler)throw Error('Open Canvas Local models and explicitly import the pinned Real-ESRGAN package before upscaling.');return this.upscaler.apply(engine,settings);}return engine.request('engine.execute',{command:'image.imageSize',params:settings});}
 async captureScene({id,graph}){return this.render({id,graph,sceneCapture:true});}
 async render({id,graph,preview:ephemeral=false,fillSample,historyCapture,samplingCapture,sceneCapture=false,selectionStroke,selectionSample,channelView}){
  if(channelView!==undefined&&(typeof channelView!=='string'||!graph?.channels?.some(c=>c.id===channelView&&!c.deleted)))throw Error('Choose an existing saved alpha channel for this view.');
  const smart=selectionSample?smartSelection(selectionSample):null;if(smart&&(!ephemeral||fillSample||historyCapture||samplingCapture||selectionStroke))throw Error('Prepare smart selections through their read-only request.');
  if(selectionStroke!==undefined&&(!ephemeral||typeof selectionStroke!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(selectionStroke)))throw Error('Request the resulting selection through a named region preview.');
  if((historyCapture||samplingCapture||sceneCapture)&&(ephemeral||fillSample))throw Error('Capture a history source through its explicit save operation.');
  if(fillSample&&!ephemeral)throw Error('Prepare a bucket region through the read-only sampling operation.');
  if(typeof id!=='string'||!id)throw Error('Use a stable image-session identity before applying Photo.');validateGraph(graph);
  if(!ephemeral&&graph.vectorLayers?.some(layer=>layer.typeMask))throw Error('Create the type selection or keep it as a regular text layer before applying or exporting Photo. Your editable text remains saved.');
  const imported=graph.nativeSource?await this.store.read('imports',graph.nativeSource.id):null;if(graph.nativeSource&&(!imported||imported.sourceHash!==graph.nativeSource.sourceHash||!imported.acceptedWarnings))throw Error('Review and accept the retained native import before applying it.');
  const key=createHash('sha256').update(id).digest('hex'),comma=graph.source.indexOf(','),bytes=Buffer.from(graph.source.slice(comma+1),'base64'),sourceHash=imported?imported.rawDecode?.stage==='preview'?createHash('sha256').update(imported.sourceHash+'\0raw-preview').digest('hex'):imported.rawDecode&&imported.rawDecode.demosaic!=='ahd'?createHash('sha256').update(imported.sourceHash+'\0demosaic:'+imported.rawDecode.demosaic).digest('hex'):imported.sourceHash:createHash('sha256').update(bytes).digest('hex'),extension=graph.source.slice(11,comma).split(';')[0],source=path.join(this.root,'originals',sourceHash+'.'+extension);
  if(!imported)await writeAtomicFile(source,bytes);
  // Persist the exact requested graph before touching the engine; failed work stays recoverable.
  if(!ephemeral&&!historyCapture&&!samplingCapture&&!sceneCapture)await this.store.write('graphs',key,{schema:1,id,graph,sourceHash,status:'pending'});
  const previousSession=await this.engine.request('session.list');let document,primaryError,regionSelection,capturedSource;const mapDocuments=new Map(),ownedMaps=[],ownedPatterns=[];
  try{
   const sources=[...new Set((graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Displace').map(o=>o.settings.mapSource))];if(sources.length>4)throw Error('Use at most four distinct displacement maps in one photo.');
   for(const source of sources){const map=displacementMap(source),file=path.join(this.root,'originals','displace-'+map.hash+'.png');await writeAtomicFile(file,map.bytes);const before=await this.engine.request('session.list'),opened=await this.engine.request('doc.open',{path:file});if(opened.index!==before.documents.length)throw Error('Preserve the photo: the displacement map did not append its owned document.');ownedMaps.push(opened.index);mapDocuments.set(source,opened.index);const info=await this.engine.request('doc.inspect');if(info.width!==map.width||info.height!==map.height)throw Error('Restore matching native displacement-map dimensions.');}
   const opened=await this.engine.request('doc.open',{path:imported?.checkpoint||source});document=opened.index;if(opened.warnings?.length)throw Error('Review native import warnings before applying Photo: '+opened.warnings.join('; '));if(Math.max(opened.width,opened.height)>4096)throw Error('This native integration currently supports originals up to 4096 pixels per side. The original is retained; larger-image tiling still requires qualification.');
   const execute=async(command,params={})=>{try{return await this.engine.request('engine.execute',{command,params});}catch(error){throw Error(command+': '+error.message,{cause:error});}};
   await restoreImportedClipping(this.engine,imported);
   const color=(graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Image color and depth').at(-1)?.settings||{},intent={'perceptual':'perceptual','relative colorimetric':'relative','saturation':'saturation','absolute colorimetric':'absolute'}[color.intent||'relative colorimetric'];if(!intent)throw Error('Choose a supported rendering intent.');const depth=workingDepth(graph),profile=workingProfiles.get(color.profile||'sRGB');if((await this.engine.request('doc.inspect')).mode==='Rgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});else{await execute('image.mode.bits32');await execute('edit.convertToProfile',{profile:'srgb',intent,bpc:color.bpc??true});if(depth!==32)await execute('image.mode.bits'+depth);if(profile!=='srgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});}
   let workingColor=(value,sampleDepth=depth,encoding='native')=>nativeColor(value,encoding==='encoded'?8:sampleDepth);
   if(profile!=='srgb'){
    const retained=new Set(),collect=(value,sampleDepth=depth)=>{retained.add(value);return nativeColor(value,sampleDepth);};
    for(const value of ['#243d2d','#ffffff','#000000'])collect(value);
    for(const stroke of [...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])]){collect(stroke.color||'#243d2d');nativeStroke(stroke,{depth,colors:collect});}
    for(const vector of graph.vectorLayers||[])nativeVector(vector,{depth,colors:collect});
    for(const operation of graph.operations||[]){if(operation.enabled===false)continue;if(operation.label==='Layer styles')nativeStyle(operation,{depth,colors:collect});else if(operation.tool==='gradient'&&operation.label==='Gradient')nativeGradient(operation,{depth,colors:collect});else if(operation.label==='Halftone')nativeFilter(operation,{depth,colors:collect});}
    for(const adjustment of graph.adjustments||[])if(adjustment.enabled!==false)nativeAdjustment(adjustment,{color:value=>collect(value)});
    if(smart?.params.color)collect(smart.params.color);
    const keys=[...retained],result=await this.engine.request('canvas.rgbSwatches',{colors:keys});
    for(const values of [result.colors,result.encoded])if(!Array.isArray(values)||values.length!==keys.length||values.some(c=>!Array.isArray(c)||c.length!==4||c.some(v=>!Number.isFinite(v))))throw Error('Keep the Photo graph: native RGB swatches did not return complete finite colors.');
    const palette=new Map(keys.map((key,i)=>[key,result.colors[i]])),encoded=new Map(keys.map((key,i)=>[key,result.encoded[i]]));
    workingColor=(value,sampleDepth=depth,encoding='native')=>{if(sampleDepth!==depth||!palette.has(value)||!['native','encoded'].includes(encoding))throw Error('Prepare this RGB swatch at the current working depth before painting.');return [...(encoding==='encoded'?encoded:palette).get(value)];};
   }
   if(imported||graph.strokes?.length||graph.maskPresent||graph.maskCoverage||graph.mask?.length||graph.nativeEdits?.length||graph.operations?.some(o=>o.enabled!==false&&o.label!=='Image color and depth'))await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});
   for(const state of imported?.layerStates||[])if(state.locked)await execute('layer.setProps',{layer:state.id,locked:true});
   await execute('channel.target',{channel:'composite'});
   const original=await this.engine.request('doc.inspect');if(graph.baseVisible!==undefined&&typeof graph.baseVisible!=='boolean')throw Error('Choose an explicit original-layer visibility.');if(graph.baseVisible===false&&!imported)for(const layer of original.layers)await execute('layer.setProps',{layer:layer.id,visible:false});let baseLayer=graph.nativeTarget<0?original.activeLayer:graph.nativeTarget??original.activeLayer;if(!nativeLayers(original.layers).some(layer=>layer.id===baseLayer))throw Error('Choose a retained native layer before painting.');await execute('layer.select',{layer:baseLayer});
   for(const change of (graph.nativeEdits?graph.nativeBaselineChanges:graph.nativeLayerChanges)||[]){if(!imported||!nativeLayers(imported.layers).some(layer=>layer.id===change.id))throw Error('Choose an imported native layer before changing it.');const target=nativeLayers(original.layers).find(layer=>layer.id===change.id);if(change.blend!==undefined)photoLayerBlend(change.blend,{group:target.kind==='Group'});await execute('layer.setProps',{layer:change.id,visible:change.visible,opacity:change.opacity,locked:change.locked,blend:change.blend,name:change.name});}
   const historyStrokes=[...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])].some(s=>['historyBrush','artHistoryBrush'].includes(s.variant||s.tool));
   const originalHistory=historyStrokes?(await execute('history.newSnapshot',{name:'Saved original'})).snapshot:null,originalLayers=new Map([['base',baseLayer],...nativeLayers(original.layers).map(l=>['native:'+l.id,l.id])]),boundHistory=new Map();
   const knownNative=new Set(imported?nativeLayers(original.layers).map(layer=>layer.id):[]),deletedLayers=new Set(),remapped=new Map(),resolveLayer=id=>{while(remapped.has(id))id=remapped.get(id);return id;};
   const smartLinkPeers=async layer=>{const states=await this.engine.request('canvas.layerStates'),contents=states.find(state=>state.id===layer)?.smartContentsId;if(typeof contents!=='string')throw Error('Restore exact smart-object contents identities before linking sources.');const ids=new Set(states.filter(state=>state.smartContentsId===contents).map(state=>state.id));return [...layerIds].filter(([key,id])=>(key.startsWith('native:')||key==='base'&&baseIsSmart(graph))&&ids.has(resolveLayer(id))).map(([key])=>key);};
   let selectionActive=original.hasSelection;
   const clearSelection=async()=>{if(selectionActive){if((await this.engine.request('doc.inspect')).hasSelection)await execute('select.deselect');selectionActive=false;}};
   const placeMask=async(source,origin=[0,0])=>{
    if(!/^data:image\/png;base64,/.test(source)||source.length>24*1024*1024)throw Error('Use an embedded PNG selection mask below 18 MiB.');
    const bytes=Buffer.from(source.split(',')[1],'base64');if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(16)!==opened.width||bytes.readUInt32BE(20)!==opened.height)throw Error('The saved selection mask must match the original image dimensions exactly.');
    const file=path.join(this.root,'selections',createHash('sha256').update(bytes).digest('hex')+'.png');await writeAtomicFile(file,bytes);
    const placed=await this.engine.request('doc.place',{path:file,fit:false,scale:100,center:[opened.width/2-origin[0],opened.height/2-origin[1]]});
    if(placed.scale!==100||placed.bounds[0]!==-origin[0]||placed.bounds[1]!==-origin[1]||placed.bounds[2]!==opened.width-origin[0]||placed.bounds[3]!==opened.height-origin[1])throw Error('The saved selection mask must match the original image dimensions exactly.');
    return placed.layer;
   };
   const selection=async(source,layer,origin=[0,0])=>{await clearSelection();if(!source)return true;const placed=await placeMask(source,origin),loaded=await execute('select.loadSelection',{channel:'transparency',layer:placed});if(typeof loaded.selected!=='boolean')throw Error('The native selection did not report its coverage. Preserve the image and retry.');selectionActive=loaded.selected;await execute('layer.delete',{layer:placed});await execute('layer.select',{layer});return loaded.selected;};
   const maskLayers=new Set(),ensureMask=async layer=>{layer=resolveLayer(layer);await execute('layer.select',{layer});if(!nativeLayers((await this.engine.request('doc.inspect')).layers).find(l=>l.id===layer)?.hasMask)await execute('layer.layerMask.revealAll',{layer});maskLayers.add(layer);};
   const paintMask=async(layer,strokes,importedTargets=false)=>{if(!strokes?.length)return;for(const stroke of strokes){const target=resolveLayer(importedTargets?(stroke.nativeLayer==='base'?baseLayer:stroke.nativeLayer??layer):layer);if(importedTargets&&stroke.nativeLayer!==undefined&&stroke.nativeLayer!=='base'&&!knownNative.has(stroke.nativeLayer))throw Error('Choose a retained imported layer for this mask stroke.');if(stroke.kind==='native-mask'){await clearSelection();await execute('layer.select',{layer:target});await copyRetainedLayer({engine:this.engine,store:this.store,sourceHash,width:opened.width,height:opened.height,profile,depth},stroke.nativeMaskSource,target);maskLayers.add(target);continue;}await ensureMask(target);if(!await selection(stroke.selectionSource,target))continue;const operation=nativeMaskStroke(stroke);await execute(operation.command,operation.params);}await clearSelection();};
   const patternStrokes=[...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])].filter(s=>s.settings?.pattern==='custom'&&((s.variant||s.tool)==='patternStamp'||(s.variant||s.tool)==='paintBucket'&&s.settings.contents==='pattern')),customPatterns=new Map(),patternSources=[...new Set([...patternStrokes.map(s=>s.settings.patternSource),...(graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Layer styles'&&(o.settings?.effect==='pattern overlay'&&o.settings.pattern==='custom'||o.settings?.effect==='stroke'&&o.settings.strokeFill==='pattern'&&o.settings.pattern==='custom'||o.settings?.effect==='bevel and emboss'&&o.settings.texture==='custom')).map(o=>o.settings.patternSource)])];if(patternSources.length>4)throw Error('Use at most four distinct custom pattern tiles in one photo.');
   const libraryPatterns=new Set(patternSources.length?(await execute('pattern.list')).filter(p=>p.inLibrary).map(p=>p.id):[]);
   for(const source of patternSources){const tile=patternTile(source),file=path.join(this.root,'originals','pattern-'+tile.hash+'.png');await writeAtomicFile(file,tile.bytes);const before=await this.engine.request('session.list'),opened=await this.engine.request('doc.open',{path:file});if(opened.index!==before.documents.length)throw Error('Preserve the photo: the pattern tile did not append its owned document.');
    try{if(opened.warnings?.length)throw Error('Review pattern tile warnings before applying: '+opened.warnings.join('; '));const info=await this.engine.request('doc.inspect');if(info.width!==tile.width||info.height!==tile.height)throw Error('Restore matching native pattern tile dimensions.');if(info.mode==='Rgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});else{await execute('image.mode.bits32');await execute('edit.convertToProfile',{profile:'srgb',intent,bpc:color.bpc??true});if(depth!==32)await execute('image.mode.bits'+depth);if(profile!=='srgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});}const defined=await execute('edit.definePattern',{name:'Canvas custom '+tile.hash});if(typeof defined.pattern!=='string'||!defined.pattern)throw Error('Restore a valid native pattern identity.');if(!libraryPatterns.has(defined.pattern)){ownedPatterns.push(defined.pattern);libraryPatterns.add(defined.pattern);}customPatterns.set(source,defined.pattern);}
    finally{const state=await this.engine.request('session.list');if(state.documents.length!==opened.index+1)throw Error('Preserve the photo: the owned pattern document is no longer the session tail.');await this.engine.request('doc.close',{index:opened.index});await execute('document.activate',{document});}
   }
   const paintTargets=new Map(),paintTarget=async layer=>{layer=resolveLayer(layer);if(!paintTargets.has(layer)){const target=await this.engine.request('canvas.paintTarget',{layer});if(!Number.isSafeInteger(target.layer))throw Error('Restore the native pixel target before painting.');paintTargets.set(layer,target.layer);}return paintTargets.get(layer);};
   const paintPixels=async(layer,strokes)=>{await execute('layer.select',{layer:resolveLayer(layer)});for(const stroke of strokes||[]){const target=await paintTarget(stroke.nativeLayer==='base'?baseLayer:stroke.nativeLayer??layer);if(stroke.nativeLayer!==undefined&&stroke.nativeLayer!=='base'&&!knownNative.has(stroke.nativeLayer))throw Error('Choose a retained imported layer for this stroke.');await execute('layer.select',{layer:target});const operation=nativeStroke(stroke,{depth,colors:workingColor});let coverage=stroke.selectionSource;
    if(operation.selectionOpacity!==undefined&&operation.selectionOpacity!==1){const mask=coverage?decode(Buffer.from(coverage.split(',')[1],'base64')):null;if(mask&&(mask.width!==opened.width||mask.height!==opened.height||mask.channels!==4||mask.depth!==8))throw Error('Restore this eraser selection as an RGBA 8-bit PNG at the original dimensions.');const data=new Uint8Array(opened.width*opened.height*4);for(let i=0;i<data.length;i+=4)data.set([255,255,255,Math.round((mask?.data[i+3]??255)*operation.selectionOpacity)],i);coverage='data:image/png;base64,'+Buffer.from(encode({width:opened.width,height:opened.height,data,channels:4})).toString('base64');}
    if(!await selection(coverage,target))continue;
    if(operation.historySource){const ref=operation.historySource,record=ref.kind==='snapshot'?await this.store.read('history',ref.id):null;if(ref.kind==='snapshot'&&(!record||record.sourceHash!==sourceHash))throw Error('Restore the retained history snapshot for this image before painting.');const sourceLayer=record?record.layers?.[ref.layer]:originalLayers.get(ref.layer);if(!Number.isSafeInteger(sourceLayer))throw Error('This layer did not exist in the history source. Capture a snapshot containing it and choose Latest snapshot.');const key=[ref.kind,ref.id||'',sourceLayer,target].join(':');if(!boundHistory.has(key)){const result=await this.engine.request('canvas.historySource',{...(record?{path:record.checkpoint}:{snapshot:originalHistory}),sourceLayer,targetLayer:target});boundHistory.set(key,result.snapshot);}operation.params.snapshot=boundHistory.get(key);}
    if(operation.params.contents==='pattern'||operation.command==='paint.patternStamp')operation.params.pattern=stroke.settings?.pattern==='custom'?customPatterns.get(stroke.settings.patternSource):(await this.engine.request('canvas.pattern',{name:operation.params.pattern,depth})).pattern;await execute('tools.setColors',{foreground:workingColor(stroke.color||'#243d2d',depth),background:operation.backgroundColor||workingColor('#ffffff',depth)});if(operation.brushState){const previous=await execute('brush.get');try{await execute('tools.setBrush',{reset:true,...operation.brushState});await execute(operation.command,operation.params);}finally{await execute('tools.setBrush',{reset:true,...previous});}}else if(stroke.sampleSource){const record=await this.store.read('history',stroke.sampleSource.id);if(!record||record.kind!=='retouch'||record.sourceHash!==sourceHash||record.scope!==(stroke.settings?.sample||'current and below'))throw Error('Restore the retained sampling source for this stroke before replaying it.');const result=await this.engine.request('canvas.retouchStroke',{path:record.checkpoint,scope:record.scope,sourceLayer:record.layers[record.targetKey],targetLayer:target,crop:record.crop,command:operation.command,options:operation.params,returnSelection:!!selectionStroke&&stroke.id===selectionStroke});if(selectionStroke&&stroke.id===selectionStroke)regionSelection={stroke:stroke.id,...result.selection};}else await execute(operation.command,operation.params);}await clearSelection();};
   const transformLayer=async(layer,action,captureMatrix=false,reference=null)=>{
    layer=resolveLayer(layer);await clearSelection();const mode=action.settings?.transform||'free transform';let frame;
    if(mode!=='free transform'){
     const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),target=tree.find(item=>item.id===layer);if(!target)throw Error('Restore the retained transform target.');
     const states=await this.engine.request('canvas.layerStates');for(const item of nativeLayers([target]))if(states.find(state=>state.id===item.id)?.positionLocked)throw Error('Unlock '+item.name+' before transforming it.');
     if(mode==='puppet warp'&&target.kind!=='Smart Object'){
      await execute('layer.select',{layer});const wrapped=await execute('layer.smartObjects.convertToSmartObject',{layer});await execute('layer.setProps',{layer:wrapped.layer,name:target.name});remapped.set(layer,wrapped.layer);if(baseLayer===layer)baseLayer=wrapped.layer;for(const [key,id]of layerIds)if(id===layer)layerIds.set(key,wrapped.layer);
     }
     const presetText=mode==='warp'&&!['custom','cylinder'].includes(action.settings?.warpStyle);
     if(mode!=='puppet warp'&&(!presetText||target.kind!=='Type'))for(const item of nativeLayers([target]).filter(item=>item.kind==='Type')){
      await execute('layer.select',{layer:item.id});const wrapped=await execute('layer.smartObjects.convertToSmartObject',{layer:item.id});await execute('layer.setProps',{layer:wrapped.layer,name:item.name});remapped.set(item.id,wrapped.layer);if(baseLayer===item.id)baseLayer=wrapped.layer;for(const [key,id]of layerIds)if(id===item.id)layerIds.set(key,wrapped.layer);
     }
     layer=resolveLayer(layer);frame=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds;
    }
    if(!frame&&reference&&action.settings)frame=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds;if(reference&&frame){transformInputs[reference[0]]||=[];transformInputs[reference[0]][reference[1]]=[...frame];}const {command='edit.transform',...params}=transformParams(action,frame);let matrix=null;if(captureMatrix&&(params.matrix||mode==='free transform'))matrix=relativeAffine(params,params.matrix?null:frame||(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds);await execute('layer.select',{layer});await execute(command,{...(command==='edit.transform'?{layers:[layer]}:{layer}),...(params.matrix?{rect:[0,0,opened.width,opened.height]}:{}),...params});return matrix;
   };
   const unstyleable=new Set(nativeLayers(original.layers).filter(layer=>layer.kind==='Adjustment').map(layer=>layer.id)),layerIds=new Map([['base',baseLayer]]),smartLinks=new Map(),workPathTransforms=Object.create(null),transformInputs=Object.create(null),nativeTransformCounts=new Map(),retainedPathGeometry=new Map();if(imported)for(const layer of nativeLayers(original.layers))layerIds.set('native:'+layer.id,layer.id);
   const applyVectorMask=async(layer,mask)=>{
    layer=resolveLayer(layer);await clearSelection();const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),current=tree.find(item=>item.id===layer);
    if(!current)throw Error('Restore the selected layer before changing its vector mask.');
    const states=await this.engine.request('canvas.layerStates');for(let item=current;item;item=tree.find(parent=>parent.id===item.parent))if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before changing its vector mask.');
    let info=await execute('layer.vectorMask.info',{layer});
    if(mask===null){if(info.shape||!info.path)throw Error('Restore the retained vector mask before removing it.');await execute('layer.vectorMask.delete',{layer});return;}
    const params=vectorMaskParams(mask);
    if(params.edit){if(info.shape||!info.path)throw Error('Restore the existing vector mask before editing its settings.');const {edit,...settings}=params;await execute('layer.vectorMask.edit',{layer,...settings});return;}
    if(info.shape){await execute('layer.select',{layer});const group=await execute('layer.groupLayers',{layer,name:current.name});if(!Number.isSafeInteger(group.layer))throw Error('The vector-mask group did not return its layer identity.');remapped.set(layer,group.layer);if(baseLayer===layer)baseLayer=group.layer;layer=group.layer;}
    await execute('layer.vectorMask.add',{layer,path:params.path});await execute('layer.vectorMask.edit',{layer,...params});
   };
   const vectorMaskStage=async(layer,actions,after)=>{for(const action of actions||[])if(action.after===after)await applyVectorMask(layer,action.mask);};
   const orderedPaint=new Set((graph.nativeEdits||[]).filter(e=>e.kind==='paint').map(e=>e.id)),orderedMask=new Set((graph.nativeEdits||[]).filter(e=>e.kind==='mask').map(e=>e.id));
   await paintPixels(baseLayer,(graph.strokes||[]).filter(stroke=>!orderedPaint.has(stroke.id)));
   const keepMask=stroke=>graph.maskEnabled!==false||graph.maskPresent||(graph.nativeLayerChanges||[]).some(change=>change.maskPresent&&change.id===stroke.nativeLayer);
   if(graph.maskPresent&&!baseIsSmart(graph))await ensureMask(baseLayer);
   await paintMask(baseLayer,(graph.mask||[]).filter(stroke=>!orderedMask.has(stroke.id)&&keepMask(stroke)),true);
   for(const action of graph.nativeEdits||[]){
    if(action.kind==='paint')await paintPixels(baseLayer,[graph.strokes.find(stroke=>stroke.id===action.id)]);
    else if(action.kind==='mask'){const stroke=graph.mask.find(stroke=>stroke.id===action.id);if(keepMask(stroke))await paintMask(baseLayer,[stroke],true);}
    else{const layer=resolveLayer(action.layer==='base'?baseLayer:action.layer);if(action.layer!=='base'&&!knownNative.has(action.layer))throw Error('Restore the retained native layer for this imported edit.');
     await clearSelection();if(action.kind!=='delete')await execute('layer.select',{layer});
     if(action.kind==='duplicate'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer);if(!source)throw Error('Restore the source layer before duplicating it.');
      const members=nativeLayers([source]),memberIds=new Set(members.map(item=>item.id)),expected=[...knownNative].filter(id=>memberIds.has(resolveLayer(id)));
      if(tree.length+members.length>4096||expected.length!==action.members.length||action.members.some(member=>!expected.includes(member.source)||knownNative.has(member.id)))throw Error('Restore exactly the copied source subtree and keep at most 4096 native layers.');
      if(action.independentContents&&(source.kind!=='Smart Object'||members.length!==1))throw Error('Choose one retained smart object for independent contents.');
      const copy=action.independentContents?await this.engine.request('canvas.smartObjectAction',{layer,action:'independent-copy'}):await execute('layer.duplicate',{layer,inPlace:true,name:action.name});if(action.independentContents)await execute('layer.setProps',{layer:copy.layer,name:action.name});const copied=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===copy.layer);if(!copied)throw Error('The native copy did not return its new layer identity.');
      const copies=nativeLayers([copied]);if(copies.length!==members.length)throw Error('Preserve the source: its copied layer tree changed unexpectedly.');
      for(const member of action.members){const sourceId=resolveLayer(member.source),index=members.findIndex(item=>item.id===sourceId),actual=copies[index];if(!actual||!Number.isSafeInteger(actual.id))throw Error('Restore the native identity of every copied member.');if(smartLinks.has('native:'+member.source))smartLinks.set('native:'+member.id,smartLinks.get('native:'+member.source));knownNative.add(member.id);remapped.set(member.id,actual.id);if(maskLayers.has(sourceId))maskLayers.add(actual.id);layerIds.set('native:'+member.id,actual.id);if(actual.kind==='Adjustment')unstyleable.add(actual.id);}
     }
     else if(action.kind==='group'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer);if(!source||tree.length>=4096||knownNative.has(action.id))throw Error('Restore a unique source and keep the native group within 4096 layers.');
      const states=await this.engine.request('canvas.layerStates');for(let item=source;item;item=tree.find(l=>l.id===item.parent))if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before grouping it.');
      const group=await execute('layer.groupLayers',{layer,name:action.name,mode:'passThrough'}),created=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===group.layer);
      if(!created||created.kind!=='Group'||created.parent!==source.parent||created.children?.length!==1||created.children[0].id!==layer)throw Error('Restore the original hierarchy: the native group did not retain its selected child and parent.');
      knownNative.add(action.id);remapped.set(action.id,group.layer);layerIds.set('native:'+action.id,group.layer);
     }
     else if(action.kind==='embedSmart'){
      await unlockedSmartContents(this.engine,layer);const peers=await smartLinkPeers(layer);const changed=await this.engine.request('canvas.smartObjectAction',{layer,action:'embed'});for(const key of peers)smartLinks.delete(key);if(changed.warnings?.length)throw Error('Embedding requires supported native filters: '+changed.warnings.join('; '));
     }
     else if(action.kind==='resetSmart'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer),states=await this.engine.request('canvas.layerStates');if(source?.kind!=='Smart Object')throw Error('Choose a retained native smart object before resetting its transform.');
      for(let item=source;item;item=tree.find(parent=>parent.id===item.parent)){const state=states.find(s=>s.id===item.id);if(typeof state?.locked!=='boolean'||state.locked)throw Error('Unlock '+item.name+' before resetting its transform.');}
      await this.engine.request('canvas.smartObjectAction',{layer,action:'reset-transform'});
     }
     else if(action.kind==='convertSmart'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer),states=await this.engine.request('canvas.layerStates');
      if(!source||!['Pixel','Shape','Type','Group'].includes(source.kind))throw Error('Choose a retained native pixel, shape, type layer or group before converting.');
      const members=nativeLayers([source]),ids=new Set(members.map(item=>item.id)),hidden=new Set(members.filter(item=>item.id!==layer).map(item=>item.id));
      for(const member of members)for(let item=member;item;item=tree.find(parent=>parent.id===item.parent)){const state=states.find(s=>s.id===item.id);if(typeof state?.locked!=='boolean'||state.locked)throw Error('Unlock '+item.name+' before converting it to a smart object.');}
      if(members.some(item=>item.linkGroup!==null&&item.linkGroup!==undefined||item.artboard||item.advancedBlending||item.blendIf||item.channels))throw Error('Keep the retained layer to preserve linked, artboard or advanced blending settings.');
      if(states.find(state=>state.id===layer)?.blend==='passThrough'&&members.some(item=>item.id!==layer&&(item.kind==='Adjustment'||!['normal','passThrough'].includes(states.find(state=>state.id===item.id)?.blend))))throw Error('Keep the pass-through group to retain its children’s blending with outside layers.');
      if((graph.operations||[]).some(op=>op.target?.kind==='native'&&hidden.has(resolveLayer(op.target.id))))throw Error('Keep the group to retain operations targeting its children.');
      for(const pixel of graph.pixelLayers||[]){const anchor=retainedPixelAnchor(graph,pixel);if(anchor?.kind==='native'&&(hidden.has(resolveLayer(anchor.id))||resolveLayer(anchor.id)===layer&&anchor.position==='into'))throw Error('Move refinements outside this group before converting.');}
      for(const mask of action.masks){const target=resolveLayer(mask.layer==='base'?baseLayer:mask.layer);if(!ids.has(target))throw Error('Restore masks belonging to the converted layer subtree.');await ensureMask(target);await execute('layer.layerMask.enabled',{layer:target,enabled:mask.enabled});}
      const converted=await execute('layer.smartObjects.convertToSmartObject',{layer});if(!Number.isSafeInteger(converted.layer))throw Error('The native smart object did not return a stable layer identity.');
      const after=nativeLayers((await this.engine.request('doc.inspect')).layers),created=after.find(item=>item.id===converted.layer);
      if(created?.kind!=='Smart Object'||created.parent!==source.parent||after.some(item=>ids.has(item.id)))throw Error('Restore the retained layer: conversion did not preserve its parent and embedded subtree.');
      for(const id of knownNative)if(hidden.has(resolveLayer(id)))knownNative.delete(id);for(const [key,id]of layerIds)if(hidden.has(resolveLayer(id)))layerIds.delete(key);for(const id of ids)maskLayers.delete(id);
      if(ids.has(baseLayer))baseLayer=converted.layer;remapped.set(layer,converted.layer);for(const [key,id]of layerIds)if(id===layer)layerIds.set(key,converted.layer);await execute('layer.setProps',{layer:converted.layer,name:source.name});
     }
     else if(action.kind==='ungroup'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),group=tree.find(item=>item.id===layer),states=await this.engine.request('canvas.layerStates'),state=states.find(item=>item.id===layer);
      if(group?.kind!=='Group'||!group.children?.length)throw Error('Choose a nonempty native group before ungrouping.');
      for(let item=group;item;item=tree.find(l=>l.id===item.parent))if(states.find(s=>s.id===item.id)?.locked)throw Error('Unlock '+item.name+' before ungrouping.');
      if(!group.visible||group.opacity!==1||group.fill!==1||state?.blend!=='passThrough'||group.hasMask||group.hasVectorMask||group.clipped||group.artboard||group.effects||group.advancedBlending||group.blendIf||group.channels||group.linkGroup||(graph.nativeLayerChanges||[]).some(c=>resolveLayer(c.id)===layer&&c.maskPresent)||(graph.operations||[]).some(op=>op.target?.kind==='native'&&resolveLayer(op.target.id)===layer))throw Error('Keep the group to retain its visibility, opacity, blending, masks, effects or links.');
      const children=group.children.map(child=>child.id);await execute('layer.ungroupLayers',{layer});const after=nativeLayers((await this.engine.request('doc.inspect')).layers);
      if(after.some(item=>item.id===layer)||children.some(id=>after.find(item=>item.id===id)?.parent!==group.parent))throw Error('Restore the retained hierarchy: ungrouping did not promote the original children.');
      deletedLayers.add(layer);for(const id of knownNative)if(resolveLayer(id)===layer)knownNative.delete(id);for(const [key,id]of layerIds)if(resolveLayer(id)===layer)layerIds.delete(key);
     }
     else if(action.kind==='replaceContents'){
      await unlockedSmartContents(this.engine,layer);
      const replacement=await this.store.read('imports',action.nativeSource.id);if(!replacement||replacement.sourceHash!==action.nativeSource.sourceHash||!replacement.acceptedWarnings)throw Error('Import and explicitly review the retained replacement source before applying it.');
      const changed=await this.engine.request('doc.replaceSmartObject',{layer,path:replacement.checkpoint});if(changed.warnings?.length)throw Error('Replacement requires supported native filters: '+changed.warnings.join('; '));
      for(const key of await smartLinkPeers(layer)){if(action.linked)smartLinks.set(key,{id:action.nativeSource.id,sourceHash:action.nativeSource.sourceHash});else smartLinks.delete(key);}
     }
     else if(action.kind==='reparent'){
      const doc=await this.engine.request('doc.inspect'),tree=nativeLayers(doc.layers),source=tree.find(item=>item.id===layer),parent=action.parent===null?null:resolveLayer(action.parent),destination=tree.find(item=>item.id===parent);
      if(!source||action.parent!==null&&(!knownNative.has(action.parent)||destination?.kind!=='Group'))throw Error('Choose an existing parent group or image root.');
      if(nativeLayers([source]).some(item=>item.id===parent))throw Error('A group cannot move inside itself or its descendants.');
      const states=await this.engine.request('canvas.layerStates');for(const start of [source,destination])for(let item=start;item;item=tree.find(l=>l.id===item.parent))if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before moving layers between groups.');
      if(source.parent!==parent){
       const target=parent??doc.layers.find(item=>item.id!==layer)?.id;if(target===undefined)throw Error('Restore a root placement target before moving this layer.');
       await execute('layer.moveTo',{layer,target,position:parent===null?'above':'into'});
       const moved=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===layer);if(moved?.parent!==parent)throw Error('The native layer did not enter the requested parent. Preserve its source and review its locks.');
      }
     }
     else if(action.kind==='move'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer),target=tree.find(item=>item.id===resolveLayer(action.target));
      if(!knownNative.has(action.target)||!source||!target||source.parent!==target.parent)throw Error('Choose two retained sibling layers before arranging them.');
      const states=await this.engine.request('canvas.layerStates');for(let item=source;item;item=tree.find(l=>l.id===item.parent))if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before arranging it.');
      await execute('layer.moveTo',{layer,target:target.id,position:action.position});
     }
     else if(action.kind==='moveComponent')await this.engine.request('canvas.moveComponent',{layer,component:componentIndex(action.component),dx:action.dx,dy:action.dy});
     else if(action.kind==='vectorMask')await applyVectorMask(layer,action.mask);
     else if(action.kind==='delete'){
      const doc=await this.engine.request('doc.inspect'),target=nativeLayers(doc.layers).find(item=>item.id===layer);if(!target)throw Error('Restore the retained layer before deleting it; it may already be deleted.');
      const subtree=nativeLayers([target]),states=await this.engine.request('canvas.layerStates');for(const item of subtree)if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before deleting it.');
      if(doc.layers.length===1&&doc.layers[0].id===layer)await execute('layer.new.layer',{name:'Empty image'});
      await execute('layer.delete',{layer});const ids=new Set(subtree.map(item=>item.id));for(const id of ids)deletedLayers.add(id);for(const id of knownNative)if(ids.has(resolveLayer(id)))knownNative.delete(id);for(const [key,id]of layerIds)if(ids.has(resolveLayer(id)))layerIds.delete(key);
      if(ids.has(baseLayer)){baseLayer=(await this.engine.request('doc.inspect')).activeLayer;layerIds.set('base',baseLayer);}
     }else if(action.kind==='props'){if(Object.hasOwn(action.patch,'blend'))photoLayerBlend(action.patch.blend,{group:nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===layer)?.kind==='Group'});await execute('layer.setProps',{layer,...action.patch});}
     else{const key=action.layer==='base'?'base':'native:'+action.layer,index=nativeTransformCounts.get(key)||0;nativeTransformCounts.set(key,index+1);await transformLayer(layer,action,false,[key,index]);}
    }
   }
   if(graph.nativeTarget<0){if(!knownNative.has(graph.nativeTarget))throw Error('Select a retained copied layer before rendering.');baseLayer=resolveLayer(graph.nativeTarget);layerIds.set('base',baseLayer);await execute('layer.select',{layer:baseLayer});}
   if(graph.maskPresent&&baseIsSmart(graph))await ensureMask(baseLayer);
   if(graph.maskPresent)for(const layer of maskLayers){if(deletedLayers.has(resolveLayer(layer)))continue;await execute('layer.select',{layer:resolveLayer(layer)});await execute('layer.layerMask.enabled',{layer:resolveLayer(layer),enabled:graph.maskEnabled!==false});}
   for(const change of graph.nativeLayerChanges||[])if(change.maskPresent){if(deletedLayers.has(resolveLayer(change.id)))continue;if(!knownNative.has(change.id))throw Error('Restore the imported mask target before applying.');const layer=resolveLayer(change.id);await ensureMask(layer);await execute('layer.layerMask.enabled',{layer,enabled:change.maskEnabled!==false});}
   const placeOnTop=async layer=>{const doc=await this.engine.request('doc.inspect');if(doc.layers[0].id!==layer)await execute('layer.moveTo',{layer,target:doc.layers[0].id,position:'above'});};
   const placementTops=new Map();
   for(const entry of photoLayers(graph)){
   if(entry.kind==='pixel'){const pixel=entry.layer,above=retainedPixelAnchor(graph,pixel),placementKey=above?photoPlacementKey(above):null;let placementAnchor,placementPosition;if(pixel.nativePlacement){const previous=placementTops.get(placementKey);placementPosition=previous?'above':above.position||'above';const anchor=previous??(above.kind==='root'?(await this.engine.request('doc.inspect')).layers.at(-1)?.id:layerIds.get(above.kind+':'+above.id));placementAnchor=resolveLayer(anchor);if(!Number.isSafeInteger(anchor))throw Error('Restore or reparent the refinement layer before rendering its imported group.');await execute('layer.select',{layer:placementAnchor});}const layer=pixel.nativeLayerSource?{layer:await copyRetainedLayer({engine:this.engine,store:this.store,sourceHash,width:opened.width,height:opened.height,profile,depth},pixel.nativeLayerSource)}:await execute('layer.new.layer',{name:pixel.name||'Paint layer',opacity:(pixel.opacity??100)/100});if(!pixel.nativePlacement)await placeOnTop(layer.layer);else await execute('layer.moveTo',{layer:layer.layer,target:placementAnchor,position:placementPosition});await execute('layer.setProps',{layer:layer.layer,name:pixel.name||'Paint layer',opacity:(pixel.opacity??100)/100,...(pixel.blend!==undefined?{blend:photoLayerBlend(pixel.blend)}:{})});if(pixel.id)layerIds.set('pixel:'+pixel.id,layer.layer);if(pixel.maskPresent)await ensureMask(layer.layer);await vectorMaskStage(layer.layer,pixel.vectorMasks,0);let cursor=0,maskCursor=0;for(const [moveIndex,move] of (pixel.moves||[]).entries()){await paintPixels(layer.layer,(pixel.strokes||[]).slice(cursor,move.after));await paintMask(layer.layer,(pixel.mask||[]).slice(maskCursor,move.afterMask??0));if(move.component!==undefined)await this.engine.request('canvas.moveComponent',{layer:resolveLayer(layer.layer),component:componentIndex(move.component),dx:move.dx,dy:move.dy});else if((pixel.nativeLayerSource||move.after>0||(move.afterMask??0)>0||pixel.vectorMasks?.length)&&(move.settings||move.matrix||move.dx||move.dy))await transformLayer(layer.layer,move,false,['pixel:'+pixel.id,moveIndex]);await vectorMaskStage(layer.layer,pixel.vectorMasks,moveIndex+1);cursor=move.after;maskCursor=move.afterMask??0;}await paintPixels(layer.layer,(pixel.strokes||[]).slice(cursor));await paintMask(layer.layer,(pixel.mask||[]).slice(maskCursor));if(pixel.maskPresent||pixel.mask?.length)await execute('layer.layerMask.enabled',{layer:resolveLayer(layer.layer),enabled:pixel.maskEnabled!==false});await execute('layer.setProps',{layer:resolveLayer(layer.layer),visible:pixel.visible!==false,locked:!!pixel.locked,...(pixel.blend!==undefined?{blend:photoLayerBlend(pixel.blend)}:{})});if(placementKey)placementTops.set(placementKey,resolveLayer(layer.layer));}
   else if(entry.kind==='vector'){const vector=entry.layer;const operation=nativeVector(vector,{depth,colors:workingColor});if(operation.text){await this.fonts.ensure(operation.font);const dpi=number(original.resolution,72,1,9600,'document resolution');operation.params.size=operation.size*72/dpi;operation.params.leading=number(operation.leading*72/dpi,undefined,.01,5000,'text leading in points');}const created=await execute(operation.text?'type.create':'shape.create',operation.params);await placeOnTop(created.layer);if(vector.id)layerIds.set('vector:'+vector.id,created.layer);if(created.warnings?.length)throw Error('Review native type warnings before applying: '+created.warnings.join('; '));await execute(operation.text?'type.edit':'shape.edit',{layer:created.layer,transform:operation.transform});if(vector.maskPresent)await ensureMask(created.layer);await vectorMaskStage(created.layer,vector.vectorMasks,0);const linkedPath=vector.type==='path'&&vector.sourcePath;let matrix=operation.transform,matrices=[],maskCursor=0;for(const [moveIndex,action] of (vector.transforms||[]).entries()){await paintMask(created.layer,(vector.mask||[]).slice(maskCursor,action.afterMask??0));if(linkedPath&&action.settings?.transform==='puppet warp')throw Error('Puppet Warp on linked work paths is still being integrated. Keep the editable path and choose a pixel, text or unlinked shape layer.');const step=await transformLayer(created.layer,action,!!linkedPath&&!!matrix,['vector:'+vector.id,moveIndex]);if(linkedPath){matrices.push(step);matrix=matrix&&step?composeAffine(step,matrix):null;}await vectorMaskStage(created.layer,vector.vectorMasks,moveIndex+1);maskCursor=action.afterMask??0;}await paintMask(created.layer,(vector.mask||[]).slice(maskCursor));if(linkedPath){workPathTransforms[vector.id]={matrix,actions:matrices};if(!ephemeral)retainedPathGeometry.set(vector.sourcePath,(await execute('shape.info',{layer:created.layer})).path);}if(vector.maskPresent||vector.mask?.length)await execute('layer.layerMask.enabled',{layer:resolveLayer(created.layer),enabled:vector.maskEnabled!==false});await execute('layer.setProps',{layer:resolveLayer(created.layer),opacity:operation.opacity,visible:operation.visible,locked:operation.locked,blend:photoLayerBlend(vector.blend)});}
   else if(entry.kind==='adjustment'){const adjustment=entry.layer;if(adjustment.enabled===false)continue;const operation=nativeAdjustment(adjustment,{color:(value,encoding)=>workingColor(value,depth,encoding)}),layer=await execute(operation.command,operation.params);await placeOnTop(layer.layer);await execute('layer.setProps',{layer:layer.layer,blend:photoLayerBlend(adjustment.blend)});await vectorMaskStage(layer.layer,adjustment.vectorMasks,0);unstyleable.add(layer.layer);if(adjustment.id)layerIds.set('adjustment:'+adjustment.id,layer.layer);if(adjustment.maskPresent)await ensureMask(layer.layer);await paintMask(layer.layer,adjustment.mask);if(adjustment.maskPresent||adjustment.mask?.length)await execute('layer.layerMask.enabled',{layer:layer.layer,enabled:adjustment.maskEnabled!==false});}
   }
   const channelIndices=new Map(),originalChannels=original.channels?.alpha||[],importedChannels=(graph.channels||[]).filter(c=>c.nativeIndex!==undefined);
   for(const channel of importedChannels){const retained=originalChannels[channel.nativeIndex];if(!retained||!!retained.spot!==!!channel.spot||retained.name!==channel.originalName)throw Error('Restore the original imported channel identity and its alpha or spot type before editing.');}
   const finalChannels=originalChannels.flatMap(c=>{const change=importedChannels.find(item=>item.nativeIndex===c.index);return change?.deleted?[]:[{index:c.index,name:change?.name??c.name}];});
   for(const c of importedChannels.filter(c=>!c.deleted&&c.name!==c.originalName))if(finalChannels.some(other=>other.index!==c.nativeIndex&&other.name.toLowerCase()===c.name.toLowerCase()))throw Error('Choose a unique imported alpha channel name; retain the other alpha and spot inks.');
   const removed=importedChannels.filter(c=>c.deleted).map(c=>c.nativeIndex).sort((a,b)=>b-a);
   for(const index of removed)await execute('channel.delete',{channel:index});
   const importedChannelNames=new Set(originalChannels.filter((c,i)=>!removed.includes(i)).map(c=>importedChannels.find(item=>item.nativeIndex===c.index)?.name.toLowerCase()||c.name.toLowerCase()));
   for(const channel of graph.channels||[]){
    if(channel.deleted)continue;
    const importedChannel=channel.nativeIndex!==undefined;
    if(!importedChannel&&importedChannelNames.has(channel.name.toLowerCase()))throw Error('Rename the saved alpha channel '+channel.name+' to preserve the imported channel with that name.');
    if(channel.selection&&(channel.selection.width!==opened.width||channel.selection.height!==opened.height))throw Error('Restore alpha channel '+channel.name+' at the original image dimensions.');
    let index;
    if(importedChannel){
     index=channel.nativeIndex-removed.filter(i=>i<channel.nativeIndex).length;
     await execute('channel.rename',{channel:index,name:channel.name});
     if(channel.selection){const target=(await this.engine.request('doc.inspect')).activeLayer,selected=await selection(channel.selection.source,target);if(selected)await execute('select.saveSelection',{channel:index,operation:'replace'});else await execute('edit.fill',{target:{channel:index},contents:'black',opacity:100,mode:'normal'});}
    }else{
     const target=(await this.engine.request('doc.inspect')).activeLayer,selected=await selection(channel.selection.source,target);
     const created=selected?await execute('select.saveSelection',{name:channel.name,channel:'new',operation:'new'}):await execute('channel.new',{name:channel.name,fill:'black'});index=created.channel;
    }
    if(!Number.isSafeInteger(index))throw Error('The native alpha channel did not return its retained index.');channelIndices.set(channel.id,index);if(channel.spot&&(!importedChannel||JSON.stringify([channel.spot.color,channel.spot.solidity])!==JSON.stringify([originalChannels[channel.nativeIndex].spot.color,originalChannels[channel.nativeIndex].spot.solidity*100])))await execute('channel.options',{channel:index,indicates:'spot',color:channel.spot.color,solidity:channel.spot.solidity});
    await clearSelection();
    const paintChannel=async strokes=>{for(const stroke of strokes){const layer=(await this.engine.request('doc.inspect')).activeLayer;if(!await selection(stroke.selectionSource,layer))continue;const operation=nativeAlphaStroke(stroke,{depth,channel:index});await execute('tools.setColors',{foreground:nativeColor(stroke.color||'#243d2d',depth),background:nativeColor('#ffffff',depth)});await execute(operation.command,operation.params);await clearSelection();}};
    let cursor=0;for(const action of validateChannelTransforms(channel)){await paintChannel((channel.strokes||[]).slice(cursor,action.after));await clearSelection();const {command='edit.transform',...params}=transformParams(action,[0,0,opened.width,opened.height]);if(command==='edit.transform.warp')await this.engine.request('canvas.alphaWarp',{...params,channel:index});else if(command==='edit.puppetWarp')await this.engine.request('canvas.alphaPuppet',{...params,rect:[0,0,opened.width,opened.height],channel:index});else await execute(command,{...params,target:{channel:index}});cursor=action.after;}await paintChannel((channel.strokes||[]).slice(cursor));
   }
   await execute('channel.target',{channel:'composite'});
   const saveSource=async(kind,name,extra={},map=layerIds)=>{await clearSelection();const snapshotId=randomUUID(),checkpoint=path.join(this.root,'history',snapshotId+'.pcraft');capturedSource={id:snapshotId,checkpoint};await fs.mkdir(path.dirname(checkpoint),{recursive:true,mode:0o700});const saved=await this.engine.request('doc.save',{path:checkpoint,format:'pcraft'});if(saved.warnings?.length)throw Error('The native history checkpoint reported warnings: '+saved.warnings.join('; '));const result={id:snapshotId,name,createdAt:new Date().toISOString(),width:opened.width,height:opened.height,depth};await this.store.write('history',snapshotId,{schema:1,kind,...result,...extra,sourceHash,checkpoint,layers:Object.fromEntries([...map].map(([key,id])=>[key,resolveLayer(id)]))});return result;};
   let samplingKey,samplingCrop,samplingLayers;
   if(samplingCapture){const t=samplingCapture.target;samplingKey=t.kind==='base'?'base':t.kind+':'+t.id;const id=await paintTarget(layerIds.get(samplingKey));samplingLayers=new Map(layerIds);samplingLayers.set(samplingKey,id);const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(l=>l.id===id);if(!layer||!['Pixel','Background'].includes(layer.kind))throw Error('Select a retained pixel layer before preparing retouch.');if((await this.engine.request('canvas.layerStates')).find(l=>l.id===id)?.pixelsLocked)throw Error('Unlock the selected pixel layer before preparing retouch.');samplingCrop=graph.crop?['x','y','w','h'].map(key=>Math.round(graph.crop[key])):null;}
   if(historyCapture){const historyLayers=new Map(layerIds),tree=nativeLayers((await this.engine.request('doc.inspect')).layers);for(const [key,layer]of layerIds){if(key!=='base'&&!key.startsWith('pixel:')&&!key.startsWith('native:'))continue;const id=resolveLayer(layer),kind=tree.find(item=>item.id===id)?.kind;if(paintTargets.has(id)||kind==='Smart Object')historyLayers.set(key,await paintTarget(id));}return await saveSource('history',historyCapture,{},historyLayers);}
   for(const operation of graph.operations||[]){if(operation.enabled===false||operation.label!=='Layer styles')continue;const target=operation.target||{kind:'base'},layer=layerIds.get(target.kind==='base'?'base':target.kind+':'+target.id);if(layer===undefined)throw Error('Restore or enable the selected style target layer before applying its effects.');if(unstyleable.has(layer))throw Error('Choose a drawable pixel, text, shape or group layer before applying a style; adjustment layers have no drawable pixels.');const style=nativeStyle(operation,{depth,colors:workingColor});if(style.command==='layer.layerStyle.patternOverlay'||style.command==='layer.layerStyle.stroke'&&style.params.pattern)style.params.pattern=operation.settings?.pattern==='custom'?customPatterns.get(operation.settings.patternSource):(await this.engine.request('canvas.pattern',{name:style.params.pattern||'Checkerboard',depth})).pattern;if(style.command==='layer.layerStyle.bevelEmboss'&&style.params.texture)style.params.texture=operation.settings?.texture==='custom'?customPatterns.get(operation.settings.patternSource):(await this.engine.request('canvas.pattern',{name:style.params.texture,depth})).pattern;await execute(style.command,{...style.params,layer});}
   if(samplingCapture&&samplingCapture.sample!=='all layers')return await saveSource('retouch','Retouch source',{scope:samplingCapture.sample,targetKey:samplingKey,crop:samplingCrop},samplingLayers);
   const vectorMasks={},hasVectorMasks=nativeLayers(original.layers).some(layer=>layer.hasVectorMask)||(graph.nativeEdits||[]).some(action=>action.kind==='vectorMask')||[...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[])].some(layer=>layer.vectorMasks?.length||layer.nativeLayerSource);
   if(hasVectorMasks){const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),inspected=new Map();for(const [key,id]of layerIds){const layer=resolveLayer(id),state=tree.find(item=>item.id===layer);if(!state)throw Error('Restore the retained layer before inspecting its vector mask.');if(state.hasVectorMask){if(!inspected.has(layer)){const info=await execute('layer.vectorMask.info',{layer});if(!info.path||info.shape)throw Error('The native vector mask inventory did not match its path. Preserve the graph and retry.');inspected.set(layer,info);}vectorMasks[key]=inspected.get(layer);}}}
   const nativeBounds=await this.engine.request('canvas.layerStates'),layerBounds=Object.fromEntries([...layerIds].map(([key,id])=>[key,nativeBounds.find(state=>state.id===resolveLayer(id))?.bounds])),layerMasks=Object.fromEntries([...layerIds].map(([key,id])=>[key,nativeBounds.find(state=>state.id===resolveLayer(id))?.mask]));
   const prepareSmart=async()=>{
    if(opened.width*opened.height>16_000_000)throw Error('Use smart selection coverage up to 16 megapixels. The original remains retained.');
    const crop=graph.crop?{x:Math.round(graph.crop.x),y:Math.round(graph.crop.y),w:Math.round(graph.crop.w),h:Math.round(graph.crop.h)}:{x:0,y:0,w:opened.width,h:opened.height};
    if(crop.x+crop.w>opened.width||crop.y+crop.h>opened.height)throw Error('Keep the smart selection crop inside the retained original bounds.');
    await clearSelection();let prior;if(smart.existingSource){prior=await placeMask(smart.existingSource);await execute('layer.setProps',{layer:prior,visible:false});}
    const t=smart.target||{},key=t.kind==='base'?'base':['pixel','native','vector'].includes(t.kind)?t.kind+':'+t.id:null,target=resolveLayer(layerIds.get(key));
    if(smart.kind==='type'){const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(layer=>layer.id===target);if(layer?.kind!=='Type')throw Error('Choose an editable native text layer for Type Mask; retain rasterized or grouped content.');}
    if(!smart.sampleAll){const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(layer=>layer.id===target);if(!layer||!['Pixel','Background'].includes(layer.kind))throw Error('Select a retained pixel layer, or enable Sample all layers before smart selection.');await execute('layer.select',{layer:target});}
    if(graph.crop)await execute('image.crop',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,deleteCroppedPixels:false});
    const points=smart.points.map(([x,y])=>[x-crop.x,y-crop.y]),params={...smart.params,mode:'replace',sampleAllLayers:smart.sampleAll};
    if(smart.kind==='type')params.layer=target;
    if(smart.kind==='range'){if(smart.params.color)params.color=workingColor(smart.params.color,depth).slice(0,3);if(points.length)params.points=points;params.mode=smart.mode;}
    if(smart.kind==='object'){if(points.length===1)params.point=points[0];else{const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);params.rect=[Math.min(...xs),Math.min(...ys),Math.max(1,Math.max(...xs)-Math.min(...xs)),Math.max(1,Math.max(...ys)-Math.min(...ys))];}}
    else if(smart.kind==='wand'){params.x=points[0][0];params.y=points[0][1];}else if(['quick','magnetic'].includes(smart.kind))params.points=points;
    const seeded=smart.seedSelection||smart.kind==='range'&&prior?await execute('select.loadSelection',{channel:'transparency',layer:prior}):null;
    const result=seeded&&!seeded.selected&&(smart.seedSelection||smart.kind==='range'&&smart.mode!=='add')?{changed:false}:await execute(smart.command,params),regionSelected=(await this.engine.request('doc.inspect')).hasSelection,found=smart.kind==='type'||smart.kind==='range'||result?.changed!==false&&regionSelected;
    if(found&&regionSelected&&smart.feather)await execute('select.modify.feather',{radius:smart.feather});
    if(!found){if(prior)await execute('select.loadSelection',{channel:'transparency',layer:prior});}
    else if(!smart.seedSelection&&smart.kind!=='range'&&smart.mode!=='replace'){
     if(prior){if(smart.mode==='subtract'){const region=await execute('layer.new.layer',{name:'New smart region'});if(regionSelected)await execute('edit.fill',{layer:region.layer,target:'pixels',contents:'white',opacity:100,mode:'normal'});await execute('select.loadSelection',{channel:'transparency',layer:prior});await execute('select.loadSelection',{channel:'transparency',layer:region.layer,operation:'subtract'});}else await execute('select.loadSelection',{channel:'transparency',layer:prior,operation:smart.mode==='add'?'add':'intersect'});}
     else if(smart.mode!=='add')await execute('select.deselect');
    }
    const selected=(await this.engine.request('doc.inspect')).hasSelection,data=new Uint8Array(opened.width*opened.height*4);
    if(selected){const layer=await execute('layer.new.layer',{name:'Smart selection coverage'});await placeOnTop(layer.layer);for(const item of (await this.engine.request('doc.inspect')).layers)if(item.id!==layer.layer)await execute('layer.setProps',{layer:item.id,visible:false});await execute('edit.fill',{layer:layer.layer,target:'pixels',contents:'white',opacity:100,mode:'normal'});const rendered=await this.engine.request('canvas.render',{maxSide:4096}),png=decode(Buffer.from(rendered.base64,'base64'));if(png.width!==crop.w||png.height!==crop.h||png.channels!==4||png.depth!==8)throw Error('Keep the image open: native smart selection dimensions do not match.');for(let row=0;row<png.height;row++)data.set(png.data.subarray(row*png.width*4,(row+1)*png.width*4),((crop.y+row)*opened.width+crop.x)*4);}
    return {width:opened.width,height:opened.height,mime:'image/png',base64:Buffer.from(encode({width:opened.width,height:opened.height,data,channels:4})).toString('base64'),empty:!selected,matched:!!found};
   };
   if(smart&&!smart.sampleAll)return await prepareSmart();
   let fillOptions,fillTarget;
   const prepareBucket=async()=>{
    const crop=graph.crop?{x:Math.round(graph.crop.x),y:Math.round(graph.crop.y),w:Math.round(graph.crop.w),h:Math.round(graph.crop.h)}:{x:0,y:0,w:opened.width,h:opened.height};
    if(crop.x+crop.w>opened.width||crop.y+crop.h>opened.height)throw Error('Keep this fill crop inside the retained original bounds; expanded-image canvas filling still needs qualification.');
    const x=number(fillSample.point?.x,undefined,-100000,100000,'bucket X')-crop.x,y=number(fillSample.point?.y,undefined,-100000,100000,'bucket Y')-crop.y;
    if(x<0||y<0||x>=crop.w||y>=crop.h)return {empty:true};
    await clearSelection();const active=(await this.engine.request('doc.inspect')).activeLayer;let clip;
    if(fillSample.selectionSource){clip=await placeMask(fillSample.selectionSource);await execute('layer.setProps',{layer:clip,visible:false});}
    await execute('layer.select',{layer:fillOptions.sampleAllLayers?active:fillTarget});
    if(graph.crop)await execute('image.crop',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,deleteCroppedPixels:false});
    const selected=await execute('select.magicWand',{x,y,tolerance:fillOptions.tolerance,contiguous:fillOptions.contiguous,antiAlias:fillOptions.antiAlias,sampleAllLayers:fillOptions.sampleAllLayers,mode:'replace'});selectionActive=selected.selected;if(!selected.selected)return {empty:true};
    if(fillOptions.feather)await execute('select.modify.feather',{radius:fillOptions.feather});
    if(clip)await execute('select.loadSelection',{channel:'transparency',layer:clip,operation:'intersect'});
    const mask=await execute('layer.new.layer',{name:'Bucket region preview'});await placeOnTop(mask.layer);
    for(const layer of (await this.engine.request('doc.inspect')).layers)if(layer.id!==mask.layer)await execute('layer.setProps',{layer:layer.id,visible:false});
    await execute('edit.fill',{layer:mask.layer,target:'pixels',contents:'white',opacity:100,mode:'normal'});
    const result=await this.engine.request('canvas.render',{maxSide:4096}),png=decode(Buffer.from(result.base64,'base64'));if(png.width!==crop.w||png.height!==crop.h||png.channels!==4||png.depth!==8)throw Error('Keep the image open: native bucket coverage dimensions did not match the sampled canvas.');
    if(!png.data[(Math.floor(y)*png.width+Math.floor(x))*4+3])return {empty:true};
    const data=new Uint8Array(opened.width*opened.height*4);for(let row=0;row<png.height;row++)data.set(png.data.subarray(row*png.width*4,(row+1)*png.width*4),((crop.y+row)*opened.width+crop.x)*4);
    return {selectionSource:'data:image/png;base64,'+Buffer.from(encode({width:opened.width,height:opened.height,data,channels:4})).toString('base64'),width:opened.width,height:opened.height};
   };
   if(fillSample){
    fillOptions=bucketSettings(fillSample.settings);const target=fillSample.target||{},key=target.kind==='base'?'base':['pixel','native'].includes(target.kind)?target.kind+':'+target.id:null;fillTarget=resolveLayer(layerIds.get(key));const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(layer=>layer.id===fillTarget);if(!layer||!['Pixel','Background'].includes(layer.kind))throw Error('Select a retained pixel layer before filling.');const state=(await this.engine.request('canvas.layerStates')).find(state=>state.id===fillTarget);if(state?.pixelsLocked)throw Error('Unlock '+layer.name+' before filling it.');if(!fillOptions.sampleAllLayers)return await prepareBucket();
   }
   const filterTargets=new Map([...layerIds].map(([key,id])=>[key,{layer:resolveLayer(id),path:[]}]));
   const prefix=(path,scope)=>scope.every((step,index)=>path[index]?.layer===step.layer);
   const retainFilterContainer=async(layer,scope=[],selected=null,target=null)=>{
    const bounds=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds;
    if(!bounds||bounds.some(value=>!Number.isSafeInteger(value)))throw Error('Keep the photo open: the native filter container has no exact pixel bounds.');
    const step={layer,offset:bounds.slice(0,2),size:[bounds[2]-bounds[0],bounds[3]-bounds[1]]};
    for(const location of filterTargets.values()){
     if(!prefix(location.path,scope))continue;
     const tail=location.path.slice(scope.length),node=tail[0]?.layer??location.layer;if(selected&&!selected.has(node))continue;
     if(!tail.length&&location.layer===target){location.layer=layer;continue;}
     if(tail.length)tail[0]={...tail[0],offset:tail[0].offset.map((value,index)=>value-step.offset[index])};
     location.path=[...location.path.slice(0,scope.length),step,...tail];
    }
   };
   const insideFilterTarget=async(location,apply)=>{
    const frames=[],scope=location.path.slice(),origin=[0,0];let active=document,result,failure;
    const closeChild=async frame=>{
     const state=await this.engine.request('session.list');
     if(state.documents.length===frame.child){await execute('document.activate',{document:frame.parent});return;}
     if(state.documents.length!==frame.child+1||state.active!==frame.child)throw Error('Preserve the photo: the owned nested filter document is no longer the active session tail.');
     await this.engine.request('doc.close',{index:frame.child});await execute('document.activate',{document:frame.parent});
    };
    try{
     for(const step of scope){
      const before=await this.engine.request('session.list');if(before.active!==active||before.documents.length!==active+1)throw Error('Preserve the photo: the native filter parent is no longer the active session tail.');
      const openedChild=await execute('layer.smartObjects.editContents',{layer:step.layer});if(!Number.isInteger(openedChild.document)||openedChild.document!==before.documents.length)throw Error('Keep the photo open: native Edit Contents did not append its owned document.');
      frames.push({parent:active,child:openedChild.document});active=openedChild.document;
      const child=await this.engine.request('doc.inspect');if(child.width!==step.size[0]||child.height!==step.size[1])throw Error('Keep the photo open: the nested filter source dimensions changed.');
      origin[0]+=step.offset[0];origin[1]+=step.offset[1];
     }
     result=await apply({scope,origin});
     while(frames.length){const frame=frames.at(-1);if((await execute('layer.smartObjects.saveContents')).updated!==true)throw Error('The native filter contents did not confirm their parent update.');await closeChild(frame);frames.pop();}
    }catch(error){failure=error;}
    const cleanup=[];while(frames.length){const frame=frames.pop();try{await closeChild(frame);}catch(error){cleanup.push(error);}}
    if(cleanup.length)throw new AggregateError([failure,...cleanup].filter(Boolean),'Nested filter cleanup failed. Preserve the photo graph and retry after recovery.');if(failure)throw failure;return result;
   };
   let smartLayer,smartLayerMasked=false;
   const lensDepths=new Map(),lensMasks=new Map();let depthBytes=0;
   for(const operation of (graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Lens blur'&&o.settings?.depth==='channel')){const id=operation.settings.depthChannel,channel=(graph.channels||[]).find(c=>c.id===id&&!c.deleted&&!c.spot),index=channelIndices.get(id);if(!channel||!Number.isSafeInteger(index))throw Error('Restore the selected saved alpha channel before applying Lens Blur.');if(!lensDepths.has(id))lensDepths.set(id,await this.engine.request('canvas.lensDepth',{channel:index}));const snapshot=lensDepths.get(id);if(typeof snapshot.f32le!=='string')throw Error('Restore complete native Lens Blur depth samples.');depthBytes+=snapshot.f32le.length;if(depthBytes>24*1024*1024)throw Error('Keep embedded Lens Blur depth data below 24 MiB per photo; reduce the depth image or retained depth filters.');}
   for(const operation of (graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Lens blur'&&o.settings?.depth==='layerMask')){const t=operation.target;if(!t)throw Error('Choose one retained layer with a pixel mask for Lens Blur depth.');const key=t.kind==='base'?'base':t.kind+':'+t.id,location=filterTargets.get(key);if(!location)throw Error('Restore the Lens Blur mask target.');if(!lensMasks.has(key))lensMasks.set(key,await this.engine.request('canvas.lensDepth',{layer:location.layer}));const snapshot=lensMasks.get(key);if(typeof snapshot.f32le!=='string')throw Error('Restore complete native Lens Blur mask samples.');depthBytes+=snapshot.f32le.length;if(depthBytes>24*1024*1024)throw Error('Keep embedded Lens Blur depth data below 24 MiB per photo; reduce the depth image or retained depth filters.');}
   const lensSnapshot=operation=>operation.settings?.depth==='layerMask'?lensMasks.get(operation.target?.kind==='base'?'base':operation.target?.kind+':'+operation.target?.id):lensDepths.get(operation.settings?.depthChannel);
   for(const operation of graph.operations||[]){
    if(operation.enabled===false||operation.label==='Image color and depth'||operation.label==='Layer styles'||operation.label==='Image size and resampling')continue;if(operation.tool==='gradient'&&operation.label==='Gradient'){const gradient=nativeGradient(operation,{depth,colors:workingColor}),layer=await execute('layer.new.layer',{name:operation.label||'Gradient',opacity:gradient.opacity});await placeOnTop(layer.layer);if(!await selection(operation.selection?.source,layer.layer))continue;await execute(gradient.command,gradient.params);await clearSelection();smartLayer=null;smartLayerMasked=false;continue;}const filter=nativeFilter(operation,{depth,colors:workingColor,mapDocument:mapDocuments.get(operation.settings?.mapSource),depthSnapshot:lensSnapshot(operation)});
    if(operation.target){
     const t=operation.target,key=t.kind==='base'?'base':t.kind+':'+t.id,location=filterTargets.get(key);if(!location)throw Error('Restore the filter target layer before applying its effects.');
     await insideFilterTarget(location,async({scope,origin})=>{
      const layer=location.layer,current=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===layer);
      if(!current)throw Error('Restore the retained filter target inside its native contents.');
      if(current.kind==='Adjustment')throw Error('Choose a drawable target layer for this smart filter; adjustment layers modify the layers beneath them.');
      const state=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer);if(state?.pixelsLocked)throw Error('Unlock '+current.name+' before applying a layer filter.');
      const selected=new Set(nativeLayers([current]).map(item=>item.id));await clearSelection();await execute('layer.setProps',{layer,visible:true,opacity:1,blend:state?.blend==='passThrough'?'passThrough':'normal'});await execute('layer.select',{layer});await execute('layer.groupLayers',{layer,name:current.name});
      const filtered=(await execute('layer.smartObjects.convertToSmartObject')).layer;await retainFilterContainer(filtered,scope,selected,layer);if(!scope.length)remapped.set(layer,filtered);
      if(operation.settings?.useSelection&&!operation.selection?.source)throw Error('Save a selection before applying a selection-masked smart filter.');
      const coverage=operation.settings?.useSelection?operation.selection.source:null;
      if(await selection(coverage,filtered,origin)){const scopedFilter=nativeFilter(operation,{depth,colors:workingColor,origin,mapDocument:mapDocuments.get(operation.settings?.mapSource),depthSnapshot:lensSnapshot(operation)});await execute(scopedFilter.command,scopedFilter.params);await execute('layer.smartFilter.blendingOptions',{layer:filtered,opacity:filter.opacity});}await clearSelection();await execute('layer.setProps',{layer:filtered,visible:current.visible!==false,opacity:current.opacity,blend:state?.blend==='passThrough'?'normal':state?.blend??'normal'});
     });
     smartLayer=null;smartLayerMasked=false;continue;
    }
    if(!smartLayer){await execute('select.allLayers');await execute('layer.groupLayers',{name:'Editable filter source'});smartLayer=(await execute('layer.smartObjects.convertToSmartObject')).layer;await retainFilterContainer(smartLayer);}
    else if(operation.settings?.useSelection||smartLayerMasked){await execute('layer.groupLayers',{layer:smartLayer,name:'Editable masked filter source'});smartLayer=(await execute('layer.smartObjects.convertToSmartObject')).layer;await retainFilterContainer(smartLayer);}
    if(!await selection(operation.settings?.useSelection?operation.selection?.source:null,smartLayer))continue;
    if(operation.settings?.useSelection&&!operation.selection?.source)throw Error('Save a selection before applying a selection-masked smart filter.');
    await execute(filter.command,filter.params);smartLayerMasked=!!operation.settings?.useSelection;await execute('layer.smartFilter.blendingOptions',{layer:smartLayer,opacity:filter.opacity});await clearSelection();
   }
   if(graph.maskCoverage&&graph.maskEnabled!==false){await execute('select.allLayers');await execute('layer.groupLayers',{name:'Editable subject mask source'});const merged=await execute('layer.smartObjects.convertToSmartObject');const selected=await selection(graph.maskCoverage,merged.layer);await execute(selected?'layer.layerMask.revealSelection':'layer.layerMask.hideAll',{layer:merged.layer});await clearSelection();}
   if(sceneCapture){if(graph.paths?.length||graph.nativePathsManaged)await saveWorkPaths(this.engine,execute,graph,imported,retainedPathGeometry);return await saveSource('history','Visible refinement source',{},new Map([['scene',(await this.engine.request('doc.inspect')).activeLayer]]));}
   if(samplingCapture)return await saveSource('retouch','Retouch source',{scope:samplingCapture.sample,targetKey:samplingKey,crop:samplingCrop},samplingLayers);
   if(fillSample)return await prepareBucket();
   if(smart)return await prepareSmart();
   if(!ephemeral&&(graph.paths?.length||graph.nativePathsManaged))await saveWorkPaths(this.engine,execute,graph,imported,retainedPathGeometry);
   const importedChannelInventory=originalChannels.filter(c=>!c.spot).map(c=>({id:'imported-alpha-'+c.index,nativeIndex:c.index,originalName:c.name,name:c.name})),importedSpotInventory=originalChannels.filter(c=>c.spot).map(c=>({id:'imported-spot-'+c.index,nativeIndex:c.index,originalName:c.name,name:c.name,spot:{color:c.spot.color,solidity:c.spot.solidity*100}})),spotChannels=((await this.engine.request('doc.inspect')).channels?.alpha||[]).filter(c=>c.spot).map(c=>({name:c.name,spot:c.spot}));
   const channelPreview=channelView===undefined?undefined:{...await this.engine.request('canvas.alphaPreview',{channel:channelIndices.get(channelView)}),id:channelView};
   if(graph.crop){const c=graph.crop;await execute('image.crop',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),deleteCroppedPixels:false});}
   const resize=outputResample(graph);if(resize)await this.resample(this.engine,resize);
   // Isolate the complete image before attenuation; per-child opacity changes overlaps.
   if((graph.opacity??100)!==100){await clearSelection();await execute('select.allLayers');await execute('layer.groupLayers',{name:'Photo opacity',mode:'normal',opacity:graph.opacity});}
   if(ephemeral){if(selectionStroke&&!regionSelection?.base64)throw Error('Select a nonempty region before applying this drag.');return {...await this.engine.request('canvas.render',{maxSide:4096}),layerBounds,layerMasks,vectorMasks,workPathTransforms,transformInputs,importedChannelInventory,importedSpotInventory,spotChannels,...(channelPreview?{channelPreview}:{}),...(regionSelection?{regionSelection}:{})};}
   const revision=randomUUID(),checkpoint=path.join(this.root,'projects',key,revision+'.pcraft');await fs.mkdir(path.dirname(checkpoint),{recursive:true,mode:0o700});
   const saved=await this.engine.request('doc.save',{path:checkpoint,format:'pcraft'});if(saved.warnings?.length)throw Error('The native checkpoint reported warnings: '+saved.warnings.join('; '));
   const preview=await this.engine.request('canvas.render',{maxSide:4096});
   await this.store.write('graphs',key,{schema:1,id,graph,sourceHash,status:'saved',revision,checkpoint,smartLinks:Object.fromEntries([...smartLinks].filter(([key])=>layerIds.has(key))),layerIds:Object.fromEntries([...layerIds].map(([key,id])=>[key,resolveLayer(id)])),profile:color.profile||'sRGB',depth});
   return {...preview,layerBounds,layerMasks,vectorMasks,workPathTransforms,transformInputs,importedChannelInventory,importedSpotInventory,spotChannels,...(channelPreview?{channelPreview}:{}),nativeProject:{id:key,revision,depth,profile:color.profile||'sRGB',sourceHash}};
  }catch(error){primaryError=error;throw error;}finally{
   const errors=[];
   if(document!==undefined)try{await this.engine.request('doc.close',{index:document});if(previousSession?.active!==null&&previousSession?.active!==undefined)await this.engine.request('engine.execute',{command:'document.activate',params:{document:previousSession.active}});}catch(error){errors.push(error);}
   for(const pattern of ownedPatterns)try{await this.engine.request('engine.execute',{command:'pattern.delete',params:{pattern}});}catch(error){errors.push(error);}
   for(const index of ownedMaps.reverse())try{const state=await this.engine.request('session.list');if(state.documents.length!==index+1)throw Error('Preserve the photo: the owned displacement-map document is no longer the session tail.');await this.engine.request('doc.close',{index});}catch(error){errors.push(error);}
   if(ownedMaps.length&&previousSession?.active!==null&&previousSession?.active!==undefined)try{await this.engine.request('engine.execute',{command:'document.activate',params:{document:previousSession.active}});}catch(error){errors.push(error);}
   if((primaryError||errors.length)&&capturedSource)try{await this.store.remove('history',capturedSource.id);await fs.rm(capturedSource.checkpoint,{force:true});}catch(error){errors.push(error);}
   if(errors.length)throw new AggregateError([...(primaryError?[primaryError]:[]),...errors],'Photo processing cleanup failed. Preserve the saved graph and retry after restoring local storage: '+errors.map(error=>error.message).join('; '));
  }
 }
}
module.exports={GraphRenderer,validateGraph};
