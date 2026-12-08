const {withGeneratedSources}=require('./generated-source-stage.cjs');
const {isDeepStrictEqual}=require('node:util');
const {nativeMoveTarget}=require('../photo-native-move.mjs');
const {recoverMaskPaintState,withMaskPaintState}=require('./mask-paint-state.cjs');
const {historyMaskRecord}=require('../photo-history-mask.mjs');
const {readHistoryCheckpoint,recoverHistoryReads}=require('./history-checkpoint.cjs');
const {nativeAdjustmentPatch,validateNativeAdjustmentTargets}=require('../photo-native-adjustment.mjs');
const {advanceLinkedAffine}=require('../photo-path-replay.mjs');
const {lensDepthReference,lensDepthRecord,lensDepthSelector}=require('../photo-lens-depth-source.mjs');
const {captureLensDepth,applyLensDepthSource,lensDepthContext,captureEphemeralLensDepth}=require('./lens-depth-sources.cjs');
const {filterSourceKey}=require('../photo-filter-lifetime.mjs');
const {adjustmentMaskReference}=require('../photo-adjustment-mask-source.mjs');
const {captureAdjustmentMasks,restoreAdjustmentMasks}=require('./adjustment-masks.cjs');
const {validateChannels,duplicateOriginalChannel}=require('./alpha-channels.cjs');
const {NativeCoverage}=require('./coverage.cjs');
const {coverageBinding}=require('../photo-coverage-binding.mjs');
const {projectNativeRefs,coverageGraphBindings}=require('../project-native-refs.mjs');
const {DISPLAY_SIDE,sourceFrame,previewGeometry}=require('./preview-geometry.cjs');
const {filterStateHash,filterState,validateSubtreeFilters}=require('./subtree-filters.cjs');
const {affineProjective,composeProjective,projectiveFromQuad,pointProjective,puppetPlacementMatches,inverseProjective,canonicalSmartWarp,smartWarpSourceMatches,smartWarpFrame}=require('../photo-path-pose.mjs');
const {puppetMeshFrame,nativePathPuppet}=require('../photo-path-mesh.mjs');
const {warpFrame}=require('../photo-path-warp.mjs');
const {validateNativeStyleTargets}=require('../photo-style-targets.mjs');
const {subtreeMetadata,subtreeCopyMapping,subtreeRootKey}=require('../photo-subtree-copy.mjs');
const {subtreeContext,checkpointHash}=require('./subtree-context.cjs');
const {NativeBrushAssets}=require('./brush-assets.cjs');
const {validateBrushAssets,brushAssetStrokes}=require('../photo-brush-assets.mjs');
const {compilePhotoReplay,replayResourceGraph}=require('../photo-replay.mjs');
const {fillPatch}=require('../photo-fill.mjs');
const {patternFillPatch}=require('../photo-pattern-fill.mjs');
const {nativeTypePatch}=require('../photo-native-type.mjs');
const {localTypeFaces,requireTypeFace,localFontId}=require('../photo-fonts.mjs');
const {nativeShapeEdit}=require('./shape.cjs');
const {vectorIsSmart}=require('../photo-vector-smart.mjs');
const {pixelIsSmart,sourceReference}=require('../photo-pixel-smart.mjs');
const {baseIsSmart}=require('../photo-smart-convert.mjs');
const {validateChannelTransforms,componentIndex,componentMoveParams}=require('../photo-channels.mjs');
const {patternTile}=require('./pattern-tile.cjs');
const {displacementMap}=require('./displacement.cjs');
const {placementKey:photoPlacementKey,validatePhotoPlacement,photoPlacementStack}=require('../photo-placement.mjs');
const {retainedPixelAnchor}=require('../photo-imported-layers.mjs');
const {photoLayerBlend}=require('../photo-layer-blends.mjs');
const {outputResample}=require('../photo-resample.mjs');
const {saveWorkPaths,restoreImportedClipping}=require('./saved-paths.cjs');
const {outlinePath,validateNativePath}=require('./path-data.cjs');
const {vectorMaskParams,validateVectorMaskActions}=require('./vector-masks.cjs');
const {encode,decode}=require('fast-png');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {writeAtomicFile,recoverAtomicCleanup}=require('./atomic-file.cjs');
const {nativeAdjustment}=require('./adjustments.cjs');
const {nativeStroke,nativeMaskStroke,nativeAlphaStroke,number,bucketSettings}=require('./paint.cjs');
const {nativeFilter}=require('./smart.cjs');
const {nativeVector}=require('./vectors.cjs');
const {nativeColor}=require('./color.cjs');
const {NativeFonts,bundledFamilies}=require('./fonts.cjs');
const {nativeGradient}=require('./fills.cjs');
const {nativeStyle}=require('./styles.cjs');
const {smartSelection}=require('./selections.cjs');
const {nativeLayers,unlockedSmartContents,fileDocumentOwner,confirmFileDocument,closeFileDocument}=require('./files.cjs');
const {layerReference,copyRetainedLayer,copyRetainedSubtree}=require('./retained-layers.cjs');
const {transformParams,composeAffine,relativeAffine}=require('../photo-transform.mjs');
const {photoLayers}=require('../photo-layer-order.mjs');
const workingProfiles=new Map([['sRGB','srgb'],['Display P3','display-p3'],['Adobe RGB','adobe-rgb-compat'],['ProPhoto RGB','prophoto-compat']]);
function workingDepth(graph){const settings=(graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Image color and depth').at(-1)?.settings;if(!settings)return 32;if(settings.model!=='RGB'||!workingProfiles.has(settings.profile))throw Error('Choose a bundled RGB working profile; retain other requested color settings.');if(settings.proof!==undefined&&typeof settings.proof!=='boolean')throw Error('Choose an explicit soft-proof display state.');const depth={'8-bit':8,'16-bit':16,'32-bit float':32}[settings.depth];if(!depth)throw Error('Choose an explicit native image bit depth.');return depth;}
function validateGraph(graph,{inspectPattern,filterMarkers=false,placementEvents=false,channelSelections=new Map()}={}){
 if(!graph||typeof graph!=='object')throw Error('Choose an embedded image or a retained native Photo source before processing.');
 if(graph.nativeSource!==undefined)sourceReference(graph.nativeSource);
 const coverageIdentities=new Map();for(const {ref}of projectNativeRefs({canvasPhoto:{graph}}))if(ref.version===1&&ref.checkpointHash){const identity=JSON.stringify([ref.sourceHash,ref.checkpointHash,ref.width,ref.height]);if(coverageIdentities.has(ref.id)&&coverageIdentities.get(ref.id)!==identity)throw Error('Restore one exact immutable coverage identity for every live, disabled and historical reference.');coverageIdentities.set(ref.id,identity);}coverageBinding(graph,'maskCoverage');
 if(!(graph.source===undefined&&graph.nativeSource)&&(typeof graph.source!=='string'||!/^data:image\/(png|jpeg|webp|bmp);base64,/.test(graph.source)))throw Error('Choose an embedded PNG, JPEG, WebP or BMP image, or restore its retained native Photo source.');
 validateBrushAssets(graph.brushAssets,[]);const brushAssets=new Map((graph.brushAssets||[]).map(asset=>[asset.hash,'Canvas Brush '+asset.hash]));for(const asset of graph.brushAssets||[]){const tip=patternTile(asset.source);if(tip.hash!==asset.hash||tip.width!==asset.width||tip.height!==asset.height)throw Error('Restore the exact original PNG brush tip bytes and dimensions.');}
 localTypeFaces(graph);for(const font of [...(graph.vectorLayers||[]).filter(l=>l.type==='text').map(l=>l.font||'Inter'),...(graph.nativeEdits||[]).filter(e=>e.kind==='type').map(e=>e.patch?.format?.style.font)]){requireTypeFace(graph,font);if(font!==undefined&&(typeof font!=='string'||!font.startsWith('local:')&&!bundledFamilies.includes(font)))throw Error('Choose Source Serif 4, Source Sans 3, Inter or JetBrains Mono for native editable text. Other local fonts need explicit import and qualification.');}
 outputResample(graph); photoLayers(graph);const depth=workingDepth(graph);
 for(const {layer}of photoLayers(graph))if(layer.blend!==undefined)photoLayerBlend(layer.blend);
 if(graph.paths!==undefined&&(!Array.isArray(graph.paths)||graph.paths.length>128))throw Error('Keep at most 128 retained work paths.');
 if(graph.nativePathsManaged!==undefined&&typeof graph.nativePathsManaged!=='boolean'||graph.nativePathsManaged&&!graph.nativeSource)throw Error('Manage imported saved paths only with their retained native source.');
 const pathIds=new Set();for(const p of graph.paths||[]){if(!p||typeof p.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(p.id)||pathIds.has(p.id)||typeof p.name!=='string'||!p.name.length||p.nativeIndex===undefined&&(!p.name.trim()||p.name.length>120)||p.nativeIndex!==undefined&&(p.name.length>10000||!Number.isSafeInteger(p.nativeIndex)||p.nativeIndex<0||typeof p.originalName!=='string'||!graph.nativePathsManaged))throw Error('Restore unique work path identities and names of 1–120 characters.');pathIds.add(p.id);outlinePath(p,{minimum:2,closed:p.closed??false});}

 if(graph.source?.length>56*1024*1024)throw Error('Use an original image under 40 MiB for this native design workflow.');
 if(graph.cutout)throw Error('A simulated cutout cannot be used as a native mask. Run a qualified local selection model or paint an image mask.');
 validateChannels(graph.channels,{nativeSource:graph.nativeSource,depth,brushAssets,selectionChecks:channelSelections});
 if((graph.vectorLayers?.length||0)>128)throw Error('Use at most 128 vector layers per linked image.');
 for(const layer of graph.vectorLayers||[]){nativeVector(layer);if((layer.transforms?.length||0)>4096)throw Error('Keep at most 4096 vector transforms.');let afterMask=0,converted=false;for(const action of layer.transforms||[]){const position=action.afterMask??0;if(!Number.isInteger(position)||position<afterMask||position>(layer.mask?.length||0))throw Error('Restore vector transforms with ordered mask positions.');afterMask=position;if(action.kind==='filterWrapper'){if(!graph.replay&&!filterMarkers||typeof action.operationId!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(action.operationId)||Object.keys(action).some(key=>!['kind','operationId','afterMask'].includes(key)))throw Error('Retain the typed generated filter source before rendering its wrapper marker.');converted=true;}else if(action.kind){if(!['convertSmart','replaceContents','resetSmart','embedSmart'].includes(action.kind)||action.settings||action.matrix||action.component!==undefined||action.dx!==undefined||action.dy!==undefined)throw Error('Restore one supported vector smart-object action.');if(action.kind==='convertSmart'){if(action.appearanceVersion!==undefined&&(action.appearanceVersion!==1||layer.type!=='text'))throw Error('Restore a supported text conversion appearance version.');if(converted||!['shape','path','text'].includes(layer.type)||layer.sourcePath||typeof action.maskPresent!=='boolean'||typeof action.maskEnabled!=='boolean')throw Error('Restore one conversion of generated text, a shape or an unlinked path.');converted=true;}else{if(!converted)throw Error('Convert the vector layer before replaying smart-object actions.');if(action.kind==='replaceContents'){sourceReference(action.nativeSource);if(action.linked!==undefined&&typeof action.linked!=='boolean')throw Error('Choose an explicit local-source link state.');}}}else transformParams(action);}}
 if((graph.pixelLayers?.length||0)>128)throw Error('Use at most 128 native pixel layers per linked image.');
 const needsSource=stroke=>['clone','heal','spotHeal','remove'].includes(stroke.variant||stroke.tool)&&stroke.settings?.sample!=='current layer'&&!stroke.sampleSource;
 if((graph.vectorLayers?.length||graph.adjustments?.length||(graph.pixelLayers?.length||0)>1)&&[...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])].some(needsSource))throw Error('Capture a native sampling source before replaying this composite retouch stroke. The older stroke data remains retained; review and redraw it with the current tool.');
 for(const stroke of graph.strokes||[])nativeStroke(stroke,{depth,brushAssets});
 for(const layer of graph.pixelLayers||[]){if(layer.nativeLayerSource)layerReference(layer.nativeLayerSource);if(layer.nativeSmartSource){layerReference(layer.nativeSmartSource);if(layer.nativeLayerSource||layer.nativePlacement&&!placementEvents)throw Error('Keep a retained original smart copy separate from refinement sources and placement.');}if(layer.nativePlacement&&placementEvents)validatePhotoPlacement(layer.nativePlacement);if(layer.nativePlacement&&!placementEvents&&(!layer.nativeLayerSource||!['pixel','native','root'].includes(layer.nativePlacement.above?.kind)||layer.nativePlacement.position!==undefined&&!['above','below','into'].includes(layer.nativePlacement.position)||layer.nativePlacement.above?.kind==='root'&&(layer.nativePlacement.position!==undefined||layer.nativePlacement.above.id!==undefined)||layer.nativePlacement.position==='into'&&layer.nativePlacement.above?.kind!=='native'||layer.nativePlacement.above.kind==='native'&&!Number.isSafeInteger(layer.nativePlacement.above.id)||layer.nativePlacement.above.kind==='pixel'&&typeof layer.nativePlacement.above.id!=='string'))throw Error('Restore the native parent placement of this refined layer.');number(layer.opacity,100,0,100,'pixel layer opacity');let after=0,afterMask=0,converted=!!layer.nativeSmartSource;if((layer.moves?.length||0)>4096)throw Error('Keep at most 4096 pixel layer moves.');for(const move of layer.moves||[]){if(!Number.isInteger(move.after)||move.after<after||move.after>(layer.strokes?.length||0)||!move.kind&&!move.settings&&!move.matrix&&![move.dx,move.dy].every(Number.isInteger))throw Error('Restore pixel layer moves with ordered stroke positions and finite integer offsets.');const maskPosition=move.afterMask??0;if(!Number.isInteger(maskPosition)||maskPosition<afterMask||maskPosition>(layer.mask?.length||0))throw Error('Restore pixel mask moves with ordered mask-stroke positions.');try{if(move.kind==='filterWrapper'){if(!graph.replay&&!filterMarkers||typeof move.operationId!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(move.operationId)||Object.keys(move).some(key=>!['kind','operationId','after','afterMask'].includes(key)))throw Error('Retain the typed generated filter source before rendering its wrapper marker.');converted=true;}else if(move.kind){if(!['convertSmart','replaceContents','resetSmart','embedSmart'].includes(move.kind)||move.settings||move.matrix||move.component!==undefined||move.dx!==undefined||move.dy!==undefined)throw Error('Restore one supported pixel smart-object action.');if(move.kind==='convertSmart'){if(converted||move.after!==(layer.strokes?.length||0)||typeof move.maskPresent!=='boolean'||typeof move.maskEnabled!=='boolean')throw Error('Restore the original conversion position of a root pixel layer.');converted=true;}else{if(!converted)throw Error('Convert the pixel layer before replaying smart-object actions.');if(move.kind==='replaceContents'){sourceReference(move.nativeSource);if(move.linked!==undefined&&typeof move.linked!=='boolean')throw Error('Choose an explicit local-source link state.');}}}else if(move.component!==undefined){if(converted)throw Error('Edit smart-object contents before moving pixel components.');componentMoveParams(move.component,move.dx,move.dy);if(move.settings||move.matrix)throw Error('Keep component movement separate from whole-layer transforms.');}else transformParams(move);}catch(error){throw Error('Restore the pixel layer move: '+error.message);}after=move.after;afterMask=maskPosition;}if(layer.nativeSmartSource&&(layer.strokes?.length||0))throw Error('Edit smart-object contents before painting its copied pixels.');for(const stroke of layer.strokes||[])nativeStroke(stroke,{depth,brushAssets});}
 for(const layer of [...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[])])validateVectorMaskActions(layer.vectorMasks,layer.moves?.length||layer.transforms?.length||0);
 if(graph.nativeEdits){
  if(!Array.isArray(graph.nativeEdits)||graph.nativeEdits.length>4096)throw Error('Keep an imported edit history of at most 4096 actions.');
  const seen=new Set(),copyIds=new Set();let baseConverted=false;for(const action of graph.nativeEdits){
   if(['paint','mask'].includes(action.kind)){const key=action.kind+':'+action.id,stroke=(action.kind==='paint'?graph.strokes:graph.mask)?.find(stroke=>stroke.id===action.id);if(typeof action.id!=='string'||!stroke||seen.has(key)||!(stroke.nativeLayer==='base'||Number.isSafeInteger(stroke.nativeLayer)))throw Error('Restore each imported edit stroke and its original layer exactly once.');if(action.kind==='paint'&&stroke.nativeLayer==='base'&&baseConverted)throw Error('Edit smart-object contents before painting its original pixels.');seen.add(key);}
   else if(action.kind==='duplicate'){
    if(action.independentContents!==undefined&&typeof action.independentContents!=='boolean'||!(Number.isSafeInteger(action.layer)||action.nativeCopySource&&typeof action.layer==='string'&&/^(pixel|vector):/.test(action.layer)&&subtreeRootKey(action.layer)===action.layer)||typeof action.name!=='string'||!action.name.length||action.name.length>10000||!Array.isArray(action.members)||(!action.members.length||action.members[0].source!==action.layer)&&typeof action.layer!=='string'||action.members.length>4096)throw Error('Restore a complete named imported layer copy.');
    const ids=new Set(),sources=new Set();for(const member of action.members){if(!Number.isSafeInteger(member.source)||member.source<0&&!copyIds.has(member.source)||!Number.isSafeInteger(member.id)||member.id>=0||copyIds.has(member.id)||ids.has(member.id)||sources.has(member.source))throw Error('Restore unique copied layer identities and existing source members.');ids.add(member.id);sources.add(member.source);}if(action.nativeCopySource!==undefined||action.copyMetadata!==undefined||action.generatedMembers!==undefined){const mapping=subtreeCopyMapping(action);if(action.independentContents&&(action.copyMetadata.members.length!==1||action.copyMetadata.members[0].kind!=='Smart Object'))throw Error('Keep independent immutable copies on one declared Smart root.');for(const member of action.generatedMembers){if(copyIds.has(member.id)||ids.has(member.id))throw Error('Retain unique copied generated identities.');ids.add(member.id);}}for(const id of ids)copyIds.add(id);if(copyIds.size>4096)throw Error('Keep at most 4096 copied imported layer identities.');
   }
   else if(action.kind==='groupSources'){
    if(!graph.replay&&!filterMarkers||!Number.isSafeInteger(action.id)||action.id>=0||copyIds.has(action.id)||typeof action.name!=='string'||!action.name.trim()||action.name.length>120||typeof action.all!=='boolean'||!Array.isArray(action.members)||!action.members.length||action.members.length>4096||Object.keys(action).some(key=>!['kind','id','name','members','all','sourceVisible'].includes(key)))throw Error('Retain the typed complete-image filter source and a fresh native wrapper.');
    const members=new Set();for(const member of action.members){const key=member?.kind+':'+(member?.id??'');if(!member||Object.keys(member).some(key=>!['kind','id'].includes(key))||members.has(key)||(member.kind==='base'?member.id!==undefined:member.kind==='native'?!Number.isSafeInteger(member.id)||member.id<0&&!copyIds.has(member.id):!['pixel','vector','adjustment'].includes(member.kind)||typeof member.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(member.id)))throw Error('Restore each exact complete-image filter source identity once.');members.add(key);if(member.kind==='base')baseConverted=true;}
    if(!action.all&&(action.members.length!==1||action.members[0].kind!=='base'||typeof action.sourceVisible!=='boolean')||action.all&&action.sourceVisible!==undefined)throw Error('Keep original-only and complete-image filter grouping explicit.');copyIds.add(action.id);if(copyIds.size>4096)throw Error('Keep at most 4096 created native filter identities.');
   }
   else if(action.kind==='group'){
    if(action.appearance!==undefined){if(!graph.replay&&!filterMarkers||typeof action.appearance.visible!=='boolean'||!Number.isFinite(action.appearance.opacity)||action.appearance.opacity<0||action.appearance.opacity>1||Object.keys(action.appearance).some(key=>!['visible','opacity','blend'].includes(key)))throw Error('Retain the typed native filter source appearance.');photoLayerBlend(action.appearance.blend);}
    if(!Number.isSafeInteger(action.layer)||action.layer<0&&!copyIds.has(action.layer)||!Number.isSafeInteger(action.id)||action.id>=0||copyIds.has(action.id)||typeof action.name!=='string'||!action.name.trim()||action.name!==action.name.trim()||action.name.length>120)throw Error('Restore a unique imported group identity, existing source and name of 1–120 characters.');
    copyIds.add(action.id);if(copyIds.size>4096)throw Error('Keep at most 4096 created imported layer identities.');
   }
   else if(action.kind==='embedSmart'){if(action.layer!=='base'&&!Number.isSafeInteger(action.layer))throw Error('Choose a retained smart object before embedding contents.');}
   else if(action.kind==='resetSmart'){if(action.layer!=='base'&&!Number.isSafeInteger(action.layer))throw Error('Choose a retained smart object before resetting its transform.');}
   else if(action.kind==='convertSmart'){
    if(action.appearanceVersion!==undefined&&action.appearanceVersion!==1)throw Error('Restore a supported Type conversion appearance version.');
    if(!(action.layer==='base'&&!graph.nativeSource||Number.isSafeInteger(action.layer))||!Array.isArray(action.masks)||action.masks.length>4096||new Set(action.masks.map(m=>m?.layer)).size!==action.masks.length||action.masks.some(m=>!(m?.layer==='base'&&action.layer==='base'||Number.isSafeInteger(m?.layer))||typeof m.enabled!=='boolean'))throw Error('Restore the retained smart-object conversion and mask states.');if(action.layer==='base'){if(baseConverted)throw Error('Convert the original image only once.');baseConverted=true;}
   }
   else if(action.kind==='ungroup'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained imported group before ungrouping.');}
   else if(action.kind==='replaceContents'){if(action.linked!==undefined&&typeof action.linked!=='boolean')throw Error('Choose an explicit local-source link state.');const ref=action.nativeSource;if(!(action.layer==='base'||Number.isSafeInteger(action.layer))||!ref||typeof ref.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(ref.id)||typeof ref.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(ref.sourceHash))throw Error('Restore a retained local smart-object replacement reference.');}
   else if(action.kind==='reparent'){if(!Number.isSafeInteger(action.layer)||action.parent!==null&&!Number.isSafeInteger(action.parent))throw Error('Choose a retained layer and a parent group or image root.');}
   else if(action.kind==='move'){nativeMoveTarget(action);if(action.anchor!==undefined&&!graph.replay&&!filterMarkers)throw Error('Retain generated sibling anchors only at their explicit chronological move event.');}
   else if(action.kind==='moveComponent'){if(action.layer!=='base'&&!Number.isSafeInteger(action.layer))throw Error('Choose a retained raster for this recorded component move.');componentMoveParams(action.component,action.dx,action.dy);}
   else if(action.kind==='transform'){if(!(action.layer==='base'||Number.isSafeInteger(action.layer)))throw Error('Choose a retained layer for the imported transform.');try{transformParams(action);}catch(error){throw Error('Invalid imported transform: '+error.message);}}
   else if(action.kind==='fill'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained Fill identity.');fillPatch(action.patch);}
   else if(action.kind==='patternFill'){if(!Number.isSafeInteger(action.layer)||!Object.keys(patternFillPatch(action.patch)).length)throw Error('Change a retained Pattern Fill placement field.');}
   else if(action.kind==='adjustment'){if(Object.keys(action).some(key=>!['kind','layer','adjustmentKind','patch'].includes(key)))throw Error('Use only the exact retained Adjustment target, kind and parameters.');if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained native Adjustment target.');nativeAdjustmentPatch(action.adjustmentKind,action.patch);}
   else if(action.kind==='type'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained native text target.');if(!Object.keys(nativeTypePatch(action.patch)).length)throw Error('Change a text field before saving this edit.');}
   else if(action.kind==='shape'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained native shape target.');if(!Object.keys(nativeShapeEdit(action.patch)).length)throw Error('Change a shape appearance field before saving this edit.');}
   else if(action.kind==='vectorMask'){if(!(action.layer==='base'||Number.isSafeInteger(action.layer)))throw Error('Choose a retained vector mask layer.');if(action.mask!==null)vectorMaskParams(action.mask);}
   else if(action.kind==='delete'){if(!Number.isSafeInteger(action.layer))throw Error('Choose a retained imported layer to delete.');}
   else if(action.kind==='props'){const patch=action.patch;if(patch&&Object.hasOwn(patch,'blend'))photoLayerBlend(patch.blend,{group:true});if(!Number.isSafeInteger(action.layer)||!patch||Object.entries(patch).some(([key,value])=>key==='blend'?false:key==='name'?typeof value!=='string'||!value.trim()||value!==value.trim()||value.length>120:key==='opacity'?typeof value!=='number'||!Number.isFinite(value)||value<0||value>1:!['visible','locked'].includes(key)||typeof value!=='boolean'))throw Error('Use a name of 1–120 characters and valid appearance or lock values for the imported edit.');}
   else throw Error('Restore a supported imported edit action.');
  }
 }
 for(const stroke of [...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])])if((stroke.variant||stroke.tool)==='colorReplacement'&&depth===32)throw Error('Color replacement requires 8-bit or 16-bit processing. Choose it explicitly in Image → Image color and depth; the float source is retained.');
 for(const operation of graph.operations||[])if(operation.nativeDepthSource!==undefined){lensDepthReference(operation.nativeDepthSource);if(operation.label!=='Lens blur')throw Error('Bind immutable scalar depth only to its declared Lens filter.');}
 for(const operation of graph.operations||[])if(operation.enabled!==false&&operation.label!=='Image color and depth'&&operation.label!=='Image size and resampling'){if(operation.label==='Layer styles')nativeStyle(operation,{inspectPattern});else if(operation.tool==='gradient'&&operation.label==='Gradient')nativeGradient(operation);else nativeFilter(operation);}
 if(graph.opacity!==undefined&&(typeof graph.opacity!=='number'||!Number.isFinite(graph.opacity)||graph.opacity<0||graph.opacity>100))throw Error('Use image opacity between 0 and 100.');
 if(graph.blend&&graph.blend!=='normal')throw Error('Keep the Photo image-stack blend mode Normal; the design object retains its own blend setting.');
 for(const owner of [graph,...(graph.pixelLayers||[]),...(graph.vectorLayers||[])])if(owner.nativeMaskSource!==undefined)throw Error('Use a captured native mask baseline only on its declared Adjustment owner; nested native-mask strokes keep their separate retained source.');
 for(const adjustment of graph.adjustments||[]){
  if(adjustment.nativeMaskSource!==undefined)adjustmentMaskReference(adjustment.nativeMaskSource);
  if(adjustment.nativeIdentity!==undefined&&adjustment.nativeIdentity!==1)throw Error('Restore the stable generated adjustment native identity.');
  if(adjustment.enabled===false&&adjustment.nativeIdentity!==1)continue;
  nativeAdjustment(adjustment);
 }
 if(graph.crop&&['x','y','w','h'].some(key=>!Number.isFinite(graph.crop[key])||graph.crop[key]<(['w','h'].includes(key)?1:0)))throw Error('Use a crop with finite positive dimensions inside the source image.');
 for(const change of graph.nativeLayerChanges||[])for(const key of ['maskPresent','maskEnabled'])if(change[key]!==undefined&&typeof change[key]!=='boolean')throw Error('Choose an explicit imported layer mask state.');
 for(const layer of [graph,...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[])]){for(const key of ['maskPresent','maskEnabled'])if(layer[key]!==undefined&&typeof layer[key]!=='boolean')throw Error('Choose an explicit layer mask '+key+' state.');if(layer.mask!==undefined&&(!Array.isArray(layer.mask)||layer.mask.length>10000))throw Error('Keep at most ten thousand mask strokes on each layer.');for(const stroke of layer.mask||[])if(stroke.kind==='native-mask')layerReference(stroke.nativeMaskSource);else nativeMaskStroke(stroke,{brushAssets});}
 for(const row of [...(graph.vectorLayers||[]),...(graph.adjustments||[])])if(row.nativePlacement)validatePhotoPlacement(row.nativePlacement);
 const strokes=[...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[]),...(graph.mask||[]),...(graph.pixelLayers||[]).flatMap(l=>l.mask||[]),...(graph.adjustments||[]).flatMap(a=>a.mask||[]),...(graph.vectorLayers||[]).flatMap(a=>a.mask||[]),...(graph.channels||[]).flatMap(c=>c.strokes||[])];
 for(const stroke of strokes){if(stroke.kind==='native-mask')continue;coverageBinding(stroke,'selectionSource');if(stroke.selectionSource&&(!/^data:image\/png;base64,/.test(stroke.selectionSource)||stroke.selectionSource.length>24*1024*1024))throw Error('Use an embedded PNG selection mask below 18 MiB.');if(!Array.isArray(stroke.points)||!stroke.points.length||stroke.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Keep the image open and replace the invalid mask stroke.');}
}
const {GraphSourceCache}=require('./graph-source-cache.cjs');
class GraphRenderer{
 constructor({engine,root,store,upscaler,jobs,fontRoot=path.resolve(__dirname,'../../vendor/designcraft/assets/fonts')}){this.engine=engine;this.jobs=jobs;this.root=root;this.store=store;this.coverage=new NativeCoverage({engine,root,store,jobs});this.upscaler=upscaler;this.sourceFrames=new Map();this.pendingCoverage=new Map();this.pendingSmartCopies=new Map();this.pendingSubtreeCopies=new Map();const reset=()=>{this.sourceCache=new GraphSourceCache({engine,root,store,jobs});this.fonts=new NativeFonts({engine,root,resources:fontRoot});this.brushAssets=new NativeBrushAssets({engine,root});};reset();if(jobs)jobs.onGeneration=reset;}
 async operatorCanvas(width,height,sourceHash){
  if(![width,height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=12000)||width*height>24000000)throw Error('Keep the native editing canvas within 12000 pixels per side and 24 million pixels.');
  if(Math.max(width,height)<=4096&&width*height<=16000000)return false;
  if(!this.jobs)throw Error('Open the retained original in Photo before editing this full-sized native canvas.');
  await this.engine.request('session.list');
  const scratch=this.jobs.native?.scratchOwner;
  if(!scratch?.configured||scratch.jobs!==this.jobs||scratch.native!==this.jobs.native||this.jobs.native.failure||this.jobs.native.cleanupPending)throw Error('Recover the original native Photo worker before editing this full-sized canvas.');
  scratch.checkWorker();
  if(sourceHash!==undefined)await this.coverageContext({sourceHash,width,height});
  else if(![...this.sourceFrames.values()].some(frame=>frame.width===width&&frame.height===height))throw Error('Preview the retained original before editing its full-sized native path.');
  return true;
 }
 async preparePath(input){await recoverHistoryReads(this.historyReads);await recoverMaskPaintState(this.maskPaintCleanups);return this.jobs?this.jobs.within(()=>this.preparePathOwned(input)):this.preparePathOwned(input);}
 async preparePathOwned({width,height,paths,operation,params={}}){
  await this.operatorCanvas(width,height);
  const combine=['combine','subtract','intersect','exclude'].includes(operation),edits={moveAnchors:['anchors','move','curvature'],moveHandle:['subpath','knot','handle','to','independent'],addAnchor:['subpath','knot','t'],deleteAnchor:['subpath','knot','segments'],convertPoint:['subpath','knot','out','curvature'],transform:['matrix'],setOperation:['subpaths','op']};
  if(!combine&&!Object.hasOwn(edits,operation))throw Error('Choose a listed native path operation.');
  if(!Array.isArray(paths)||paths.length<(combine?2:1)||paths.length>(combine?32:1))throw Error(combine?'Choose 2–32 paths in component order.':'Choose one retained path to edit.');
  const outlines=paths.map(input=>outlinePath(input,{minimum:2,closed:input.closed??false}));if(!params||typeof params!=='object'||Array.isArray(params)||Object.keys(params).some(key=>!(edits[operation]||[]).includes(key)))throw Error('Use only the listed parameters for this path edit.');
  const previous=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,previous),execute=(command,params={})=>this.engine.request('engine.execute',{command,params});let primaryError,closed=false;
  const cleanup=async()=>{if(closed)return;if(!await this.jobs?.skipNativeCleanup())await closeFileDocument(this.engine,owner,primaryError);closed=true;this.jobs?.forget(cleanup);};this.jobs?.track(cleanup,cleanup);
  try{const opened=await this.engine.request('doc.new',{width,height,mode:'rgb',depth:32,background:'transparent'});await confirmFileDocument(this.engine,owner,{index:opened.document,identity:opened.identity});const current=await this.engine.request('session.list');if(this.engine.child!==owner.child)throw Error('Restore the original owned native worker before editing its path.');if(current.documents[current.active]?.identity!==owner.identity)throw Error('Keep the newly owned path document active before editing; the current document remains unchanged.');
   await execute('path.set',{name:'canvas-work',path:outlines[0]});
   if(combine)for(const path of outlines.slice(1))await execute('path.set',{name:'canvas-work',path,op:operation});else await execute('path.'+operation,{...params,name:'canvas-work'});
   const result=await execute('path.info',{name:'canvas-work'});return {nativePath:validateNativePath(result.path)};
  }catch(error){primaryError=error;throw error;}finally{try{await cleanup();}catch(error){if(this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([primaryError,error].filter(Boolean),'Path editing cleanup needs recovery. Preserve its exact native worker and document instances.');failure.retryCleanup=cleanup;throw failure;}}
 }
 async pendingCoverageSources(){
  for(const receipt of await this.coverage.preparations())if(!this.pendingCoverage.has(receipt.token))this.pendingCoverage.set(receipt.token,receipt);
  const result=[];for(const [token,receipt]of this.pendingCoverage){const record=await this.coverage.preparationRecord(receipt);result.push({token,coverageSource:record?{version:1,id:record.id,sourceHash:record.sourceHash,checkpointHash:record.checkpointHash,width:record.width,height:record.height}:null,phase:record?'ready':'preparing'});}return result;
 }
 async retainCoverageResult(context){
  await this.pendingCoverageSources();if(this.pendingCoverage.size>=8)throw Error('Finish pending coverage results before preparing another selection.');let retained;
  const cleanup=async()=>{if(retained&&this.pendingCoverage.has(retained.token)){const saved=await this.store.read('state',this.coverage.preparationKey(retained.token));await this.coverage.finishPreparation(retained,false,saved||retained);this.pendingCoverage.delete(retained.token);}};
  try{const coverageSource=await this.coverage.capture(context,{
   prepare:async(initial,rollback)=>{retained=await this.coverage.prepared(initial);this.pendingCoverage.set(retained.token,retained);this.jobs?.forget(rollback);this.jobs?.track('coverage-pending:'+retained.token,cleanup);await this.store.write('state',this.coverage.preparationKey(retained.token),retained);},
   published:async(record)=>{retained={...retained,phase:'ready',record};this.pendingCoverage.set(retained.token,retained);await this.store.write('state',this.coverage.preparationKey(retained.token),retained);}
  }),preview=await this.coverage.preview(coverageSource,context);return {coverageToken:coverageSource.id,coverageSource,width:context.width,height:context.height,preview};}
  catch(error){if(retained&&!this.jobs)try{await cleanup();}catch(cleanupError){throw new AggregateError([error,cleanupError],'Coverage preview and retained-source cleanup need recovery.');}throw error;}
 }
 async finishCoverage(token,keep){
  await this.pendingCoverageSources();let receipt=this.pendingCoverage.get(token);if(!receipt||typeof keep!=='boolean')throw Error('Finish an active coverage result with an explicit keep choice.');
  if(!keep&&this.jobs?.recovery)throw Error('Finish owned native cleanup before releasing retained coverage.');
  const saved=await this.store.read('state',this.coverage.preparationKey(token));if(saved&&receipt.phase==='preparing'&&saved.phase==='ready'){this.coverage.validatePreparation(saved);for(const key of ['token','ownerSession','nativePid','sourceHash','width','height','checkpoint'])if(saved[key]!==receipt[key])throw Error('Preserve changed coverage preparation ownership before finishing.');receipt=saved;}
  await this.coverage.finishPreparation(receipt,keep,saved||receipt);this.pendingCoverage.delete(token);this.jobs?.forget('coverage-pending:'+token);return {finished:true};
 }
 async coverageContext({sourceHash,width,height,graph}){
  if(graph?.nativeSource){sourceReference(graph.nativeSource);const imported=await this.store.read('imports',graph.nativeSource.id);if(!imported||!imported.acceptedWarnings||imported.sourceHash!==graph.nativeSource.sourceHash)throw Error('Review the retained original before loading its immutable coverage.');const actual=imported.rawDecode?.stage==='preview'?createHash('sha256').update(imported.sourceHash+'\0raw-preview').digest('hex'):imported.rawDecode&&imported.rawDecode.demosaic!=='ahd'?createHash('sha256').update(imported.sourceHash+'\0demosaic:'+imported.rawDecode.demosaic).digest('hex'):imported.sourceHash;if(actual!==sourceHash||imported.width!==width||imported.height!==height)throw Error('Restore coverage matching the exact retained original canvas.');return {sourceHash,width,height};}
  if(graph?.source){validateGraph(graph);const bytes=Buffer.from(graph.source.slice(graph.source.indexOf(',')+1),'base64');if(createHash('sha256').update(bytes).digest('hex')!==sourceHash)throw Error('Restore coverage matching the exact embedded original.');
   if(graph.source.startsWith('data:image/png;')){if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height)throw Error('Restore coverage at its embedded original PNG dimensions.');return {sourceHash,width,height};}
   if(graph.nativeWidth===width&&graph.nativeHeight===height)return {sourceHash,width,height};
  }
  const frame=this.sourceFrames.get(sourceHash);if(!frame||frame.width!==width||frame.height!==height)throw Error('Wait for the original native image preview before preparing or displaying retained coverage.');return frame;
 }
 async coveragePreview({coverageSource,graph}){await recoverHistoryReads(this.historyReads);await recoverMaskPaintState(this.maskPaintCleanups);const context=await this.coverageContext({...coverageSource,graph});return this.jobs?this.jobs.within(()=>this.coverage.preview(coverageSource,context)):this.coverage.preview(coverageSource,context);}
 async prepareSelection(input){await recoverHistoryReads(this.historyReads);await recoverMaskPaintState(this.maskPaintCleanups);return this.jobs?this.jobs.within(()=>this.prepareSelectionOwned(input)):this.prepareSelectionOwned(input);}
 async prepareSelectionOwned({width,height,shape,settings={},existingSource,existingCoverageSource,sourceHash,retainCoverage=false}){
  const largeCanvas=await this.operatorCanvas(width,height,sourceHash);if(largeCanvas&&!retainCoverage)throw Error('Retain the native selection source when editing this full-sized image.');
  if(typeof retainCoverage!=='boolean')throw Error('Choose explicitly whether to retain immutable scalar coverage.');const retainedContext=retainCoverage||existingCoverageSource?await this.coverageContext({sourceHash,width,height}):null;const previousCoverage=coverageBinding({source:existingSource,coverageSource:existingCoverageSource});
  if(!shape||!['rect','ellipse','lasso','path','modify'].includes(shape.kind))throw Error('Choose a geometric selection or a listed mask modifier.');
  const mode=shape.mode||'replace';if(!['replace','add','subtract','intersect'].includes(mode))throw Error('Choose a supported selection combination.');
  const feather=number(settings.feather,0,0,250,'selection feather');if(settings.antiAlias!==undefined&&typeof settings.antiAlias!=='boolean')throw Error('Choose an explicit anti-alias setting.');
  let command,workPath,params={mode,feather,antiAlias:settings.antiAlias??true};
  if(shape.kind==='modify'){const limits={expand:[1,500],contract:[1,500],feather:[0.1,1000],smooth:[1,500],border:[1,200]};if(shape.operation!=='inverse'&&!Object.hasOwn(limits,shape.operation))throw Error('Choose Inverse, Expand, Contract, Feather, Smooth or Border.');command=shape.operation==='inverse'?'select.inverse':'select.modify.'+shape.operation;params=shape.operation==='inverse'?{}:{radius:number(settings.amount,5,...limits[shape.operation],'selection radius'),applyAtCanvasBounds:settings.applyAtCanvasBounds??false};if(params.applyAtCanvasBounds!==undefined&&typeof params.applyAtCanvasBounds!=='boolean')throw Error('Choose an explicit canvas-boundary setting.');if(!previousCoverage)throw Error('Retain a selection before modifying its mask.');}
  else if(shape.kind==='path'){
   workPath=outlinePath(shape.path);command='path.toSelection';params.name='work';
  }
  else if(shape.kind==='lasso'){if(!Array.isArray(shape.points)||shape.points.length<3||shape.points.length>10000)throw Error('Keep a lasso between three and ten thousand points.');command='select.lasso';params={...params,points:shape.points.map(p=>[number(p.x,undefined,-100000,100000,'lasso X'),number(p.y,undefined,-100000,100000,'lasso Y')]),polygonal:settings.polygonal??false};if(typeof params.polygonal!=='boolean')throw Error('Choose an explicit polygonal-lasso setting.');}
  else{const rect=shape.rect||{};command='select.rect';params={...params,x:Math.round(number(rect.x,undefined,-100000,100000,'selection X')),y:Math.round(number(rect.y,undefined,-100000,100000,'selection Y')),width:Math.round(number(rect.w,undefined,0,100000,'selection width')),height:Math.round(number(rect.h,undefined,0,100000,'selection height')),ellipse:shape.kind==='ellipse'};if(settings.line!==undefined){if(!['row','column'].includes(settings.line))throw Error('Choose a single row or column selection.');params.line=settings.line;}}
  let maskFile,maskBytes;
  if(existingSource&&(mode!=='replace'||shape.kind==='modify')){if(typeof existingSource!=='string'||!/^data:image\/png;base64,/.test(existingSource)||existingSource.length>24*1024*1024)throw Error('Use an embedded PNG selection mask below 18 MiB.');const bytes=Buffer.from(existingSource.split(',')[1],'base64');if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height)throw Error('The existing selection must match the original image dimensions.');maskBytes=bytes;}
  const previous=await this.engine.request('session.list'),execute=(command,params={})=>this.engine.request('engine.execute',{command,params}),owner=randomUUID(),name='Canvas selection '+owner,directory=path.join(this.root,'selections',owner);
  let document,primaryError,handle,directoryOwned=false,nativeReleased=false,nativeStopped=false;
  const closeNative=async()=>{
   if(await this.jobs?.skipNativeCleanup()){nativeReleased=true;nativeStopped=true;}
   if(!nativeReleased&&document!==undefined){
    const current=await this.engine.request('session.list');
    if(current.documents.length===previous.documents.length&&JSON.stringify(current.documents)===JSON.stringify(previous.documents))nativeReleased=true;
    else{
     if(document!==previous.documents.length||current.documents.length!==document+1||current.documents[document]?.name!==name||JSON.stringify(current.documents.slice(0,document))!==JSON.stringify(previous.documents))throw Error('Preserve the selection staging file: its native document ownership changed. Restore the session before retrying cleanup.');
     await this.engine.request('doc.close',{index:document});nativeReleased=true;
    }
   }
   if(!nativeStopped&&previous.active!==null&&previous.active!==undefined)await execute('document.activate',{document:previous.active});
  };
  const cleanup=async()=>{
   await closeNative();
   if(handle){await handle.close();handle=null;}
   if(directoryOwned){
    try{await fs.unlink(maskFile);}catch(error){if(error.code!=='ENOENT')throw error;}
    await fs.rmdir(directory);directoryOwned=false;
   }
  };
  this.jobs?.track(cleanup,cleanup);
  try{
   if(maskBytes){
    await fs.mkdir(path.dirname(directory),{recursive:true,mode:0o700});await fs.mkdir(directory,{mode:0o700});directoryOwned=true;maskFile=path.join(directory,'coverage.png');
    handle=await fs.open(maskFile,'wx',0o600);await handle.writeFile(maskBytes);await handle.sync();await handle.close();handle=null;
   }
   const created=await this.engine.request('doc.new',{width,height,name,mode:'rgb',depth:32,background:'transparent'});document=created.document;if(!Number.isInteger(document))throw Error('The native selection document did not return its identity.');
   const base=(await this.engine.request('doc.inspect')).activeLayer;
   if(existingCoverageSource&&(mode!=='replace'||shape.kind==='modify'))await this.coverage.load(existingCoverageSource,retainedContext);
   if(maskFile){const placed=await this.engine.request('doc.place',{path:maskFile});if(placed.scale!==100||placed.bounds.some((value,index)=>value!==[0,0,width,height][index]))throw Error('Restore an unscaled selection mask at the original dimensions.');await execute('select.loadSelection',{channel:'transparency',layer:placed.layer});await execute('layer.delete',{layer:placed.layer});await execute('layer.select',{layer:base});}
   if(workPath)await execute('path.set',{name:'work',path:workPath});
   if(shape.kind!=='modify'||shape.operation==='inverse'||(await this.engine.request('doc.inspect')).hasSelection)await execute(command,params);
   if(shape.kind==='modify'&&settings.crop){const c=settings.crop;for(const key of ['x','y','w','h'])number(c[key],undefined,['w','h'].includes(key)?1:0,['x','w'].includes(key)?width:height,'selection crop '+key);if(c.x+c.w>width||c.y+c.h>height)throw Error('Keep selection crop bounds within the retained original.');if((await this.engine.request('doc.inspect')).hasSelection)await execute('select.rect',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),mode:'intersect'});}
   const selected=(await this.engine.request('doc.inspect')).hasSelection;if(typeof selected!=='boolean')throw Error('The native selection did not report its coverage. Preserve the mask and retry.');
   if(retainCoverage)return {...await this.retainCoverageResult(retainedContext),empty:!selected};
   if(!selected)return {width,height,mime:'image/png',base64:Buffer.from(encode({width,height,data:new Uint8Array(width*height*4),channels:4})).toString('base64'),empty:true};
   await execute('edit.fill',{layer:base,target:'pixels',contents:'white',opacity:100,mode:'normal'});return {...await this.engine.request('canvas.render',{maxSide:4096}),empty:false};
  }catch(error){primaryError=error;throw error;}finally{
   try{await cleanup();this.jobs?.forget(cleanup);}
   catch(error){
    if(document!==undefined&&!nativeReleased&&this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;
    const failure=new AggregateError([primaryError,error].filter(Boolean),'Selection preparation cleanup needs recovery. Preserve its owned staging file and retry cleanup before another operation.');
    failure.retryCleanup=cleanup;throw failure;
   }
  }
 }
 async capture({id,graph,name}){
  if(typeof name!=='string'||!name.trim()||name.trim().length>120)throw Error('Enter a history snapshot name between 1 and 120 characters.');
  return this.render({id,graph,historyCapture:name.trim()});
 }
 async captureSubtree({id,graph,layer}){
  if(this.pendingSubtreeCopies.size>=8)throw Error('Finish pending subtree copies before preparing another.');
  if(!graph?.replay||typeof layer==='string'&&!/^(pixel|vector|adjustment):/.test(layer))throw Error('Choose one retained chronological Smart root before copying.');if(typeof layer==='string'&&layer.startsWith('adjustment:')){if(!/^adjustment:[-a-zA-Z0-9_]{1,100}$/.test(layer))throw Error('Choose one stable Adjustment mask source.');}else subtreeRootKey(layer);
  const result=await this.render({id,graph,subtreeCapture:layer});this.pendingSubtreeCopies.set(result.token,path.join(this.root,'history',result.reference.id+'.pcraft'));this.jobs?.track('subtree:'+result.token,async()=>{this.pendingSubtreeCopies.delete(result.token);});return result;
 }
 async captureLensDepth({id,graph,operation,source}){
  lensDepthSelector(source);if(!graph?.replay||typeof operation!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(operation))throw Error('Choose an existing chronological Lens operation before retaining new scalar depth.');
  if(this.pendingSubtreeCopies.size>=8)throw Error('Finish pending immutable sources before capturing another Lens depth.');
  const result=await this.render({id,graph,lensDepthCapture:{operation,source}});
  this.pendingSubtreeCopies.set(result.token,path.join(this.root,'history',result.reference.id+'.pcraft'));this.jobs?.track('subtree:'+result.token,async()=>{this.pendingSubtreeCopies.delete(result.token);});return result;
 }
 async finishSubtree(token,keep){
  const checkpoint=this.pendingSubtreeCopies.get(token);if(!checkpoint||typeof keep!=='boolean')throw Error('Finish an active subtree copy with an explicit keep choice.');
  if(!keep&&this.jobs?.recovery)throw Error('Finish owned native cleanup before releasing this retained source.');
  if(!keep){await this.store.remove('history',token);await fs.rm(checkpoint,{force:true});}this.pendingSubtreeCopies.delete(token);return {finished:true};
 }
 async captureOriginalSmart({id,graph}){
  if(this.pendingSmartCopies.size>=8)throw Error('Finish pending original smart-object copies before preparing another.');
  if(!baseIsSmart(graph)||graph.locked)throw Error('Choose an unlocked converted original image before copying it.');
  const result=await this.render({id,graph,originalSmartCapture:true});this.pendingSmartCopies.set(result.token,path.join(this.root,'history',result.reference.id+'.pcraft'));this.jobs?.track('smart:'+result.token,async()=>{this.pendingSmartCopies.delete(result.token);});return result;
 }
 async finishOriginalSmart(token,keep){
  const checkpoint=this.pendingSmartCopies.get(token);if(!checkpoint||typeof keep!=='boolean')throw Error('Finish an active original smart-object copy with an explicit keep choice.');
  if(!keep&&this.jobs?.recovery)throw Error('Finish owned native cleanup before releasing this retained source.');
  if(!keep){await this.store.remove('history',token);await fs.rm(checkpoint,{force:true});}this.pendingSmartCopies.delete(token);return {finished:true};
 }
 async captureSampling({id,graph,target,sample}){
  if(!['current layer','current and below','all layers'].includes(sample))throw Error('Choose a listed retouch sampling scope.');
  if(!target||!['base','native','pixel'].includes(target.kind))throw Error('Choose a retained pixel target before preparing retouch.');
  return this.render({id,graph,samplingCapture:{target,sample}});
 }
 async resample(engine,settings){if(settings.resample==='realesrgan'){if(!this.upscaler)throw Error('Open Canvas Local models and explicitly import the pinned Real-ESRGAN package before upscaling.');const job=this.jobs?.active,running=this.upscaler.apply(engine,settings),owned=this.upscaler.active;if(job&&owned)job.cancelNested=()=>this.upscaler.active===owned?this.upscaler.cancel():undefined;try{return await running;}finally{if(job)job.cancelNested=null;}}return engine.request('engine.execute',{command:'image.imageSize',params:settings});}
 async captureScene({id,graph}){return this.render({id,graph,sceneCapture:true});}
 async render(input){await recoverHistoryReads(this.historyReads);await recoverMaskPaintState(this.maskPaintCleanups);return this.jobs?this.jobs.within(()=>this.renderOwned(input)):this.renderOwned(input);}
 async renderOwned({id,graph,preview:ephemeral=false,retainCoverage=false,fillSample,historyCapture,samplingCapture,subtreeCapture,lensDepthCapture,sceneCapture=false,originalSmartCapture=false,adjustmentInspect,shapeInspect,typeInspect,patternFillInspect,fillInspect,selectionStroke,selectionSample,channelView,colorSample}){
  if(channelView!==undefined&&(typeof channelView!=='string'||!graph?.channels?.some(c=>c.id===channelView&&!c.deleted)))throw Error('Choose an existing saved alpha channel for this view.');
  if(typeof retainCoverage!=='boolean'||retainCoverage&&!selectionSample&&!fillSample)throw Error('Retain scalar coverage only through an explicit selection or fill preparation.');
  const smart=selectionSample?smartSelection(selectionSample):null;if(smart&&(!ephemeral||fillSample||historyCapture||lensDepthCapture!==undefined||subtreeCapture!==undefined||samplingCapture||originalSmartCapture||(adjustmentInspect!==undefined||shapeInspect!==undefined||typeInspect!==undefined||patternFillInspect!==undefined||fillInspect!==undefined)||selectionStroke))throw Error('Prepare smart selections through their read-only request.');
  if(selectionStroke!==undefined&&(!ephemeral||typeof selectionStroke!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(selectionStroke)))throw Error('Request the resulting selection through a named region preview.');
  if((historyCapture||lensDepthCapture!==undefined||subtreeCapture!==undefined||samplingCapture||sceneCapture||originalSmartCapture||(adjustmentInspect!==undefined||shapeInspect!==undefined||typeInspect!==undefined||patternFillInspect!==undefined||fillInspect!==undefined))&&(ephemeral||fillSample))throw Error('Capture a history source through its explicit save operation.');
  if(fillSample&&!ephemeral)throw Error('Prepare a bucket region through the read-only sampling operation.');
  if(colorSample!==undefined){if(!ephemeral||!colorSample||typeof colorSample!=='object'||Array.isArray(colorSample)||Object.keys(colorSample).some(key=>!['x','y','size','sample','target'].includes(key))||![colorSample.x,colorSample.y].every(Number.isFinite)||![1,3,5,11,31].includes(colorSample.size)||!['current layer','all layers'].includes(colorSample.sample)||fillSample||selectionSample||selectionStroke||channelView!==undefined)throw Error('Sample the edited photo through an explicit point, sample size and layer choice.');}
  const channelSelections=new Map(),patternChecks=new Map(),inspectPattern=source=>{if(!patternChecks.has(source))patternChecks.set(source,patternTile(source));return patternChecks.get(source);};
  if(typeof id!=='string'||!id)throw Error('Use a stable image-session identity before applying Photo.');validateGraph(graph,{inspectPattern,channelSelections,placementEvents:!!graph.replay});
  const requestedGraph=graph,program=compilePhotoReplay(graph,{styles:true,filters:true,channels:true,depthSources:true}),resources=replayResourceGraph(graph,program);
  if(program){
   for(const operation of program.styleChecks)nativeStyle(operation,{inspectPattern});
   for(const operation of program.gradientChecks)nativeGradient(operation);
   for(const operation of program.globalOperationChecks)validateGraph({source:graph.source,nativeSource:graph.nativeSource,operations:[operation]},{inspectPattern,channelSelections});
   for(const operation of program.filterChecks)nativeFilter(operation);
   for(const adjustment of program.adjustmentChecks)nativeAdjustment(adjustment);
   validateGraph(program.originalInitial,{inspectPattern,channelSelections});validateGraph(program.initial,{inspectPattern,channelSelections});for(const source of program.sourceChecks)validateGraph({source:graph.source,nativeSource:graph.nativeSource,localTypeFaces:graph.localTypeFaces,vectorLayers:[source]});const checked=new Set(),checkPiece=(piece,options={})=>validateGraph({source:graph.source,brushAssets:graph.brushAssets,nativeSource:graph.nativeSource,operations:graph.operations,...piece},{inspectPattern,filterMarkers:true,...options});
   const channelBrushAssets=new Map((graph.brushAssets||[]).map(asset=>[asset.hash,'Canvas Brush '+asset.hash]));for(const channel of program.channelChecks)validateChannels([channel],{nativeSource:graph.nativeSource,depth:workingDepth(graph),brushAssets:channelBrushAssets,selectionChecks:channelSelections});for(const stroke of program.channelPaintChecks){coverageBinding(stroke,'selectionSource');nativeAlphaStroke(stroke,{depth:workingDepth(graph),channel:0,brushAssets:channelBrushAssets});}for(const action of program.channelTransformChecks)transformParams(action);
   const historicalNative=[...(program.originalInitial.nativeEdits||[])],detachedPaths=new Set();
   for(const {event,value}of program.originalEvents){if(event.kind==='pathDetach')detachedPaths.add(event.target.id);if(event.kind==='native')historicalNative.push(value.action);else if(event.kind==='filterCreate'&&value.preparation.group)historicalNative.push(value.preparation.group,value.preparation.convert.action);if(checked.has(event.payload))continue;checked.add(event.payload);
    if(['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind)){const field={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'}[event.target.kind];checkPiece({[field]:[value.layer],...(event.target.kind==='vector'?{localTypeFaces:graph.localTypeFaces}:{})});}
    else if(event.kind==='filterCreate'&&value.preparation.group)checkPiece({nativeEdits:historicalNative,operations:[value.operation]});
    else if(event.kind==='paint')checkPiece({strokes:[value]});
    else if(event.kind==='mask')checkPiece({mask:[value]});
    else if(event.kind==='transform'){
     // The reducer proves the real prior conversion; this prefix is isolated schema context only.
     const vector=event.target.kind==='vector',laterSmart=value.kind&&value.kind!=='convertSmart',conversion={kind:'convertSmart',afterMask:0,maskPresent:false,maskEnabled:true,...(!vector?{after:0}:{})},actions=[...(laterSmart?[conversion]:[]),{...value,afterMask:0,...(!vector?{after:0}:{})}];
     if(vector){const row={...resources.vectorLayers.find(row=>row.id===event.target.id)};if(detachedPaths.has(event.target.id))delete row.sourcePath;checkPiece({vectorLayers:[{...row,mask:[],vectorMasks:[],transforms:actions}],localTypeFaces:graph.localTypeFaces});}else checkPiece({pixelLayers:[{id:event.target.id,strokes:[],mask:[],moves:actions}]});
    }
    else if(event.kind==='vectorMask')checkPiece({pixelLayers:[{id:event.target.id,strokes:[],mask:[],moves:[],vectorMasks:[{...value,after:0}]}]});
    else if(event.kind==='props')checkPiece({pixelLayers:[{id:event.target.id,strokes:[],...value}]});
    else if(event.kind==='place'){if(event.target.kind!=='pixel'){if(value.placement!==null)validatePhotoPlacement(value.placement);continue;}const row=program.initial.pixelLayers?.find(row=>row.id===event.target.id)||graph.pixelLayers?.find(row=>row.id===event.target.id)||resources.pixelLayers.find(row=>row.id===event.target.id);checkPiece({pixelLayers:[{...row,strokes:[],mask:[],moves:[],vectorMasks:[],nativePlacement:value.placement??undefined}]},{placementEvents:true});}
   }
  }
  graph=resources;
  if(!ephemeral&&requestedGraph.vectorLayers?.some(layer=>layer.typeMask))throw Error('Create the type selection or keep it as a regular text layer before applying or exporting Photo. Your editable text remains saved.');
  const imported=graph.nativeSource?await this.store.read('imports',graph.nativeSource.id):null;if(graph.nativeSource&&(!imported||imported.sourceHash!==graph.nativeSource.sourceHash||!imported.acceptedWarnings))throw Error('Review and accept the retained native import before applying it.');
  const key=createHash('sha256').update(id).digest('hex'),comma=imported?-1:graph.source.indexOf(','),bytes=imported?null:Buffer.from(graph.source.slice(comma+1),'base64'),sourceHash=imported?imported.rawDecode?.stage==='preview'?createHash('sha256').update(imported.sourceHash+'\0raw-preview').digest('hex'):imported.rawDecode&&imported.rawDecode.demosaic!=='ahd'?createHash('sha256').update(imported.sourceHash+'\0demosaic:'+imported.rawDecode.demosaic).digest('hex'):imported.sourceHash:createHash('sha256').update(bytes).digest('hex'),extension=imported?null:graph.source.slice(11,comma).split(';')[0],source=imported?null:path.join(this.root,'originals',sourceHash+'.'+extension);
  if(program&&program.sourceHash!==sourceHash)throw Error('Restore the original source matching this chronological edit program.');
  if((requestedGraph.nativeEdits||[]).some(action=>action.nativeCopySource)&&(!program||(program.originalInitial.nativeEdits||[]).some(action=>action.nativeCopySource)))throw Error('Keep immutable subtree copies at their explicit chronological event positions.');
  for(const [index,{event,value}]of (program?.originalEvents||[]).entries())if(event.kind==='adjustmentMaskCopy'){
   const ref=adjustmentMaskReference(value.layer.nativeMaskSource),record=await this.store.read('history',ref.id);
   if(!record||record.kind!=='subtree'||ref.sourceHash!==sourceHash||record.sourceHash!==sourceHash||record.contextHash!==ref.contextHash||record.checkpointHash!==ref.checkpointHash||record.width!==ref.width||record.height!==ref.height)throw Error('Restore the exact retained Adjustment mask record before opening its source.');
   const metadata=subtreeMetadata(record.copyMetadata),member=metadata.members[1];if(metadata.members.length!==2||metadata.root!==ref.layer||member.key!==ref.member||member.kind!=='Adjustment'||member.hasMask!==ref.pixel||member.hasVectorMask!==ref.vector)throw Error('Restore the declared immutable Adjustment mask member.');
   await checkpointHash(this.root,record.checkpoint,ref.checkpointHash,{store:this.store,id:ref.id,jobs:this.jobs,pending:this.historyReads||=new Set()});
   if(ref.contextHash!==await subtreeContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,target:ref.member,eventCount:index,maskOnly:true}))throw Error('Restore the exact chronological prefix of these copied Adjustment masks.');
  }
  if(resources.adjustments?.some(layer=>layer.nativeMaskSource&&!program?.originalEvents.some(({event,value})=>event.kind==='adjustmentMaskCopy'&&value.layer.id===layer.id&&JSON.stringify(value.layer.nativeMaskSource)===JSON.stringify(layer.nativeMaskSource))))throw Error('Keep captured Adjustment masks at their explicit copy event.');
  const lensRecords=new Map();
  for(const operation of resources.operations||[])if(operation.nativeDepthSource){
   const ref=lensDepthReference(operation.nativeDepthSource),record=await this.store.read('history',ref.id);lensDepthRecord(ref,record);
   if(ref.sourceHash!==sourceHash)throw Error('Restore Lens scalar depth bound to this exact original source.');
   await checkpointHash(this.root,record.checkpoint,ref.checkpointHash,{store:this.store,id:ref.id,jobs:this.jobs,pending:this.historyReads||=new Set()});lensRecords.set(ref.id,record);
  }
  for(const [index,{event,value}]of (program?.originalEvents||[]).entries())if(event.kind==='filterDepthSource'&&value.operation.nativeDepthSource){
   const ref=value.operation.nativeDepthSource,captureIndex=value.sourceEvent===undefined?index:program.originalEvents.findIndex(row=>row.event.id===value.sourceEvent),capture=program.originalEvents[captureIndex],creation=program.originalEvents.find(row=>row.event.kind==='filterCreate'&&row.value.operation.id===capture?.value.id);
   if(!creation||ref.contextHash!==await lensDepthContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,operation:capture.value.id,target:filterSourceKey(creation.value),source:ref.source,sourceOrigin:ref.sourceOrigin,eventCount:captureIndex}))throw Error('Restore the exact chronological prefix and declared scalar source of this Lens depth event.');
  }
  if((resources.operations||[]).some(operation=>operation.nativeDepthSource&&!program?.originalEvents.some(({event,value})=>event.kind==='filterDepthSource'&&JSON.stringify(value.operation.nativeDepthSource)===JSON.stringify(operation.nativeDepthSource))))throw Error('Keep immutable Lens depth artifacts at their explicit source-capture events.');
  const copiedFilterRecords=new Map(),copiedFilterSelections=new Map();
  for(const [index,{event,value}]of (program?.originalEvents||[]).entries())if(event.kind==='native'&&value.action.nativeCopySource){
   const action=value.action,ref=action.nativeCopySource,record=await this.store.read('history',ref.id);subtreeCopyMapping(action);
   if(ref.sourceHash!==sourceHash||!record||record.kind!=='subtree'||record.sourceHash!==sourceHash||record.checkpointHash!==ref.checkpointHash||record.contextHash!==ref.contextHash||JSON.stringify(record.copyMetadata)!==JSON.stringify(action.copyMetadata))throw Error('Restore the exact immutable source record for this copied subtree.');
   validateSubtreeFilters(record);copiedFilterRecords.set(event.id,record);
   await checkpointHash(this.root,record.checkpoint,ref.checkpointHash,{store:this.store,id:ref.id,jobs:this.jobs,pending:this.historyReads||=new Set()});
   if(ref.contextHash!==await subtreeContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,target:subtreeRootKey(action.layer),eventCount:index}))throw Error('Restore the exact chronological source prefix of this copied subtree.');
  }
  for(const row of program?.events||[])if(row.event.kind==='filterCreate'&&row.value.preparation.retainedCopy){
   const raw=program.originalEvents.find(item=>item.event.id===row.event.id).value,copy=raw.preparation.retainedCopy,record=copiedFilterRecords.get(copy.event),member=record?.copyMetadata.members.find(member=>member.key===copy.member);
   if(!member?.smartFilterHash)throw Error('Restore one captured native filter at its independent copied wrapper.');
   const operation=row.value.operation;copiedFilterSelections.set(row.event.id,raw.operation.settings?.useSelection===true);
   if(!!operation.settings?.useSelection!==!!raw.operation.settings?.useSelection&&(!raw.operation.settings?.useSelection||copy.index!==0||!coverageBinding(raw.operation.selection)))throw Error('Keep this copied filter mask unchanged: retain one captured masked wrapper before independently toggling its saved selection.');
   if(operation.label==='Lens blur'&&['channel','layerMask'].includes(operation.settings?.depth)&&operation.enabled!==false&&raw.operation.enabled===false)throw Error('Keep the copied Lens disabled until its original depth has a retained snapshot. Capture an enabled Lens before making its independently editable copy.');
   if(operation.label==='Lens blur'&&JSON.stringify([operation.settings?.depth,operation.settings?.depthChannel])!==JSON.stringify([raw.operation.settings?.depth,raw.operation.settings?.depthChannel]))throw Error('Keep the immutable copied Lens depth source; depth retargeting needs its own retained snapshot.');
  }
  const metadataStates=new Map((imported?.layerStates||[]).map(row=>[row.id,row]));validateNativeStyleTargets(program,imported?nativeLayers(imported.layers).map(row=>({...row,blend:metadataStates.get(row.id)?.blend??row.blend})):[]);validateNativeAdjustmentTargets(program,imported?nativeLayers(imported.layers).map(row=>({...row,locked:metadataStates.get(row.id)?.locked??row.locked})):[],graph);if(program)photoPlacementStack({...graph,importedLayers:imported?nativeLayers(imported.layers).map(row=>({...row,locked:metadataStates.get(row.id)?.locked??row.locked})):[]});
  if(!imported){if(this.jobs)await this.sourceCache.ensureSource(source,bytes,sourceHash);else await writeAtomicFile(source,bytes);}
  // Persist the exact requested graph before touching the engine; failed work stays recoverable.
  const brushAssets=await this.brushAssets.prepare(resources.brushAssets,brushAssetStrokes(resources));
  await this.fonts.prepareGraph(graph);
  const sourceCacheKey=this.jobs?await this.sourceCache.sourceKey(imported?.checkpoint||source,{sourceHash,imported}):null;
  const purePreview=ephemeral&&!fillSample&&!historyCapture&&!samplingCapture&&!subtreeCapture&&lensDepthCapture===undefined&&!sceneCapture&&!originalSmartCapture&&adjustmentInspect===undefined&&shapeInspect===undefined&&typeInspect===undefined&&patternFillInspect===undefined&&fillInspect===undefined&&!selectionStroke&&!selectionSample&&channelView===undefined&&colorSample===undefined&&outputResample(graph)?.resample!=='realesrgan';
  let previewCacheKey;
  if(this.jobs&&purePreview){
   previewCacheKey=await this.sourceCache.previewKey(requestedGraph,sourceCacheKey,id,[[...this.fonts.ready].sort(),[...this.fonts.local.entries()].sort(([a],[b])=>a.localeCompare(b))]);
   // Only a completed result with this exact graph, original and resource witness can hit.
   const cachedPreview=await this.sourceCache.get(previewCacheKey);if(cachedPreview)return cachedPreview;
  }
  const color=(graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Image color and depth').at(-1)?.settings||{},intent={'perceptual':'perceptual','relative colorimetric':'relative','saturation':'saturation','absolute colorimetric':'absolute'}[color.intent||'relative colorimetric'];if(!intent)throw Error('Choose a supported rendering intent.');const depth=workingDepth(graph),profile=workingProfiles.get(color.profile||'sRGB');
  const workingSourceKey=this.sourceCache.workingKey(sourceCacheKey,{profile,depth,intent,bpc:color.bpc??true});
  const previousSession=await this.engine.request('session.list');let document,primaryError,regionSelection,capturedSource,candidateRecord,candidateCheckpoint,publicationPrevious,previewCacheCandidate;const mapDocuments=new Map(),ownedMaps=[],ownedPatterns=[],ownedLensDepths=[];
  const maskDirectory=path.join(this.root,'selections',randomUUID()),maskFiles=new Map();let maskDirectoryOwned=false,maskHandle,maskNativeReleased=false;
  const cleanupMasks=async()=>{
   await recoverAtomicCleanup(primaryError);
   if(!maskDirectoryOwned&&!maskHandle)return;
   if(!maskNativeReleased&&!await this.jobs?.skipNativeCleanup())throw Error('Confirm the owned render document is closed or stopped before releasing selection files.');
   if(maskHandle){await maskHandle.close();maskHandle=null;}
   for(const file of maskFiles.values())try{await fs.unlink(file);}catch(error){if(error.code!=='ENOENT')throw error;}
   if(maskDirectoryOwned){await fs.rmdir(maskDirectory);maskDirectoryOwned=false;}
  };

  try{
   const sources=[...new Set((resources.operations||[]).filter(o=>o.label==='Displace').map(o=>o.settings.mapSource))];if(sources.length>4)throw Error('Use at most four distinct displacement maps in one photo.');
   for(const source of sources){const map=displacementMap(source),file=path.join(this.root,'originals','displace-'+map.hash+'.png');await writeAtomicFile(file,map.bytes);const before=await this.engine.request('session.list'),opened=await this.engine.request('doc.open',{path:file});if(opened.index!==before.documents.length)throw Error('Preserve the photo: the displacement map did not append its owned document.');ownedMaps.push(opened.index);mapDocuments.set(source,opened.index);const info=await this.engine.request('doc.inspect');if(info.width!==map.width||info.height!==map.height)throw Error('Restore matching native displacement-map dimensions.');}
   const cachedSource=this.jobs?await this.sourceCache.clone(workingSourceKey):null,opened=cachedSource||await (this.jobs?this.sourceCache.open(sourceCacheKey,imported?.checkpoint||source):this.engine.request('doc.open',{path:imported?.checkpoint||source}));document=opened.index;if(opened.warnings?.length)throw Error('Review native import warnings before applying Photo: '+opened.warnings.join('; '));if(!Number.isSafeInteger(opened.width)||!Number.isSafeInteger(opened.height)||opened.width<1||opened.height<1||Math.max(opened.width,opened.height)>12000||opened.width*opened.height>24000000)throw Error('Keep this isolated large-source render within 12000 pixels per side and 24 million pixels. The original remains retained.');if(Math.max(opened.width,opened.height)>4096||opened.width*opened.height>16000000){const scratch=this.jobs?.native?.scratchOwner;if(!scratch?.configured||scratch.jobs!==this.jobs||scratch.native!==this.jobs.native||this.jobs.native.failure||this.jobs.native.cleanupPending)throw Error('Configure the exact healthy owned scratch worker before rendering this large retained source.');scratch.checkWorker();}
   const initialGeometry=await this.engine.request('doc.inspect');sourceFrame(initialGeometry.width,initialGeometry.height,initialGeometry.sourceBounds);
   this.sourceFrames.delete(sourceHash);this.sourceFrames.set(sourceHash,{sourceHash,width:opened.width,height:opened.height});if(this.sourceFrames.size>128)this.sourceFrames.delete(this.sourceFrames.keys().next().value);
   const coverageContext={sourceHash,width:opened.width,height:opened.height},checkedCoverage=new Map(),coverageContexts=new Map([[requestedGraph,coverageContext]]);
   for(const {ref,graph:owner}of coverageGraphBindings({canvasPhoto:{graph:requestedGraph}})){
    let context=coverageContexts.get(owner);if(!context){context=await this.coverageContext({sourceHash:ref.sourceHash,width:ref.width,height:ref.height,graph:owner});coverageContexts.set(owner,context);}
    if(ref.sourceHash!==context.sourceHash||ref.width!==context.width||ref.height!==context.height)throw Error('Restore coverage bound to its own original image, including retained model originals.');
    const identity=JSON.stringify([ref.sourceHash,ref.checkpointHash,ref.width,ref.height]);if(checkedCoverage.has(ref.id)&&checkedCoverage.get(ref.id)!==identity)throw Error('Restore one immutable coverage identity across all image contexts.');if(!checkedCoverage.has(ref.id)){checkedCoverage.set(ref.id,identity);await this.coverage.validate(ref,context);}
   }
   const execute=async(command,params={})=>{try{return await this.engine.request('engine.execute',{command,params});}catch(error){throw Error(command+': '+error.message,{cause:error});}};
   if(!cachedSource){await restoreImportedClipping(this.engine,imported);
    if(initialGeometry.mode==='Rgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});else{await execute('image.mode.bits32');await execute('edit.convertToProfile',{profile:'srgb',intent,bpc:color.bpc??true});if(depth!==32)await execute('image.mode.bits'+depth);if(profile!=='srgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});}
    if(workingSourceKey)await this.sourceCache.retain(workingSourceKey);
   }
   let workingColor=(value,sampleDepth=depth,encoding='native')=>nativeColor(value,encoding==='encoded'?8:sampleDepth);
   if(profile!=='srgb'){
    const retained=new Set(),collect=(value,sampleDepth=depth)=>{retained.add(value);return nativeColor(value,sampleDepth);};
    for(const value of ['#243d2d','#ffffff','#000000'])collect(value);
    for(const stroke of [...(graph.strokes||[]),...(graph.pixelLayers||[]).flatMap(l=>l.strokes||[])]){collect(stroke.color||'#243d2d');nativeStroke(stroke,{depth,colors:collect,brushAssets});}
    for(const vector of graph.vectorLayers||[])nativeVector(vector,{depth,colors:collect});
    for(const action of graph.nativeEdits||[])if(action.kind==='shape')nativeShapeEdit(action.patch,{depth,colors:collect});
    for(const action of graph.nativeEdits||[])if(action.kind==='type'){const style=action.patch.format?.style;if(style?.color)collect(style.color);for(const [,color]of style?.gradient?.stops||[])collect(color);}
    for(const action of graph.nativeEdits||[])if(action.kind==='fill'){if(action.patch.solid?.color)collect(action.patch.solid.color);for(const [,color]of action.patch.gradient?.stops||[])collect(color);}
    for(const operation of graph.operations||[]){if(operation.label==='Layer styles'){nativeStyle(operation,{depth,colors:collect,inspectPattern});continue;}if(operation.tool==='gradient'&&operation.label==='Gradient'){nativeGradient(operation,{depth,colors:collect});continue;}if(operation.enabled===false)continue;else if(operation.label==='Halftone')nativeFilter(operation,{depth,colors:collect});}
    for(const adjustment of graph.adjustments||[])if(adjustment.enabled!==false)nativeAdjustment(adjustment,{color:value=>collect(value)});
    if(smart?.params.color)collect(smart.params.color);
    const keys=[...retained],result=await this.engine.request('canvas.rgbSwatches',{colors:keys});
    for(const values of [result.colors,result.encoded])if(!Array.isArray(values)||values.length!==keys.length||values.some(c=>!Array.isArray(c)||c.length!==4||c.some(v=>!Number.isFinite(v))))throw Error('Keep the Photo graph: native RGB swatches did not return complete finite colors.');
    const palette=new Map(keys.map((key,i)=>[key,result.colors[i]])),encoded=new Map(keys.map((key,i)=>[key,result.encoded[i]]));
    workingColor=(value,sampleDepth=depth,encoding='native')=>{if(sampleDepth!==depth||!palette.has(value)||!['native','encoded'].includes(encoding))throw Error('Prepare this RGB swatch at the current working depth before painting.');return [...(encoding==='encoded'?encoded:palette).get(value)];};
   }
   if(imported||graph.strokes?.length||graph.maskPresent||graph.maskCoverage||graph.coverageSource||graph.mask?.length||graph.nativeEdits?.length||graph.operations?.some(o=>o.enabled!==false&&o.label!=='Image color and depth'))await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});
   for(const state of imported?.layerStates||[])if(state.locked)await execute('layer.setProps',{layer:state.id,locked:true});
   await execute('channel.target',{channel:'composite'});
   if(program)graph=program.initial;
   const original=await this.engine.request('doc.inspect');if(graph.baseVisible!==undefined&&typeof graph.baseVisible!=='boolean')throw Error('Choose an explicit original-layer visibility.');let baseLayer=graph.nativeTarget<0?original.activeLayer:graph.nativeTarget??original.activeLayer;if(!nativeLayers(original.layers).some(layer=>layer.id===baseLayer))throw Error('Choose a retained native layer before painting.');await execute('layer.select',{layer:baseLayer});
   for(const change of (graph.nativeEdits?graph.nativeBaselineChanges:graph.nativeLayerChanges)||[]){if(!imported||!nativeLayers(imported.layers).some(layer=>layer.id===change.id))throw Error('Choose an imported native layer before changing it.');const target=nativeLayers(original.layers).find(layer=>layer.id===change.id);if(change.blend!==undefined)photoLayerBlend(change.blend,{group:target.kind==='Group'});await execute('layer.setProps',{layer:change.id,visible:change.visible,opacity:change.opacity,locked:change.locked,blend:change.blend,name:change.name});}
   const maskStrokes=[...(resources.mask||[]),...[...(resources.pixelLayers||[]),...(resources.vectorLayers||[]),...(resources.adjustments||[])].flatMap(layer=>layer.mask||[])],historyStrokes=[...(resources.strokes||[]),...(resources.pixelLayers||[]).flatMap(l=>l.strokes||[]),...maskStrokes].some(s=>['historyBrush','artHistoryBrush'].includes(s.variant||s.tool));
   const originalHistory=historyStrokes?(await execute('history.newSnapshot',{name:'Saved original'})).snapshot:null,originalLayers=new Map([['base',baseLayer],...nativeLayers(original.layers).map(l=>['native:'+l.id,l.id])]),boundHistory=new Map();
   const originalMaskIds=new Set(nativeLayers(original.layers).filter(layer=>layer.hasMask).map(layer=>layer.id)),originalMaskLayers=new Map([...originalLayers].filter(([,id])=>originalMaskIds.has(id)));
   const knownNative=new Set(imported?nativeLayers(original.layers).map(layer=>layer.id):[]),deletedLayers=new Set(),remapped=new Map(),resolveLayer=id=>{while(remapped.has(id))id=remapped.get(id);return id;};
   const smartLinkPeers=async layer=>{const states=await this.engine.request('canvas.layerStates'),contents=states.find(state=>state.id===layer)?.smartContentsId;if(typeof contents!=='string')throw Error('Restore exact smart-object contents identities before linking sources.');const ids=new Set(states.filter(state=>state.smartContentsId===contents).map(state=>state.id));return [...layerIds].filter(([key,id])=>(key.startsWith('native:')||key.startsWith('pixel:')||key.startsWith('vector:')||key==='base'&&baseIsSmart(graph))&&ids.has(resolveLayer(id))).map(([key])=>key);};
   let selectionActive=original.hasSelection;
   const clearSelection=async()=>{if(selectionActive){if((await this.engine.request('doc.inspect')).hasSelection)await execute('select.deselect');selectionActive=false;}};
   const placeMask=async(source,origin=[0,0])=>{
    if(!/^data:image\/png;base64,/.test(source)||source.length>24*1024*1024)throw Error('Use an embedded PNG selection mask below 18 MiB.');
    const bytes=Buffer.from(source.split(',')[1],'base64');if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(16)!==opened.width||bytes.readUInt32BE(20)!==opened.height)throw Error('The saved selection mask must match the original image dimensions exactly.');
    const hash=createHash('sha256').update(bytes).digest('hex');let file=maskFiles.get(hash);
    if(!file){this.jobs?.track(cleanupMasks,cleanupMasks);if(!maskDirectoryOwned){await fs.mkdir(path.dirname(maskDirectory),{recursive:true,mode:0o700});await fs.mkdir(maskDirectory,{mode:0o700});maskDirectoryOwned=true;}file=path.join(maskDirectory,hash+'.png');maskFiles.set(hash,file);maskHandle=await fs.open(file,'wx',0o600);await maskHandle.writeFile(bytes);await maskHandle.sync();await maskHandle.close();maskHandle=null;}

    const placed=await this.engine.request('doc.place',{path:file,fit:false,scale:100,center:[opened.width/2-origin[0],opened.height/2-origin[1]]});
    if(placed.scale!==100||placed.bounds[0]!==-origin[0]||placed.bounds[1]!==-origin[1]||placed.bounds[2]!==opened.width-origin[0]||placed.bounds[3]!==opened.height-origin[1])throw Error('The saved selection mask must match the original image dimensions exactly.');
    return placed.layer;
   };
   const selection=async(source,layer,origin=[0,0])=>{await clearSelection();if(!source)return true;let loaded;if(typeof source==='object'){const target=await this.engine.request('doc.inspect'),crop=origin[0]||origin[1]||target.width!==opened.width||target.height!==opened.height?{x:origin[0],y:origin[1],w:target.width,h:target.height}:undefined;loaded=await this.coverage.load(source,coverageContext,{crop});}else{const placed=await placeMask(source,origin);loaded=await execute('select.loadSelection',{channel:'transparency',layer:placed});await execute('layer.delete',{layer:placed});}if(typeof loaded.selected!=='boolean')throw Error('The native selection did not report its coverage. Preserve the image and retry.');selectionActive=loaded.selected;await execute('layer.select',{layer});return loaded.selected;};
   const maskLayers=new Set(),ensureMask=async layer=>{layer=resolveLayer(layer);await execute('layer.select',{layer});if(!nativeLayers((await this.engine.request('doc.inspect')).layers).find(l=>l.id===layer)?.hasMask)await execute('layer.layerMask.revealAll',{layer});maskLayers.add(layer);};
   const paintMask=async(layer,strokes,importedTargets=false)=>{if(!strokes?.length)return;for(const stroke of strokes){const target=resolveLayer(importedTargets?(stroke.nativeLayer==='base'?baseLayer:stroke.nativeLayer??layer):layer);if(importedTargets&&stroke.nativeLayer!==undefined&&stroke.nativeLayer!=='base'&&!knownNative.has(stroke.nativeLayer))throw Error('Choose a retained imported layer for this mask stroke.');if(stroke.kind==='native-mask'){await clearSelection();await execute('layer.select',{layer:target});await copyRetainedLayer({engine:this.engine,store:this.store,sourceHash,width:opened.width,height:opened.height,profile,depth},stroke.nativeMaskSource,target);maskLayers.add(target);continue;}await ensureMask(target);if(!await selection(coverageBinding(stroke,'selectionSource'),target))continue;const operation=nativeMaskStroke(stroke,{brushAssets});if(operation.historySource){const ref=operation.historySource,record=ref.kind==='snapshot'?await this.store.read('history',ref.id):null;let members;if(record){members=historyMaskRecord(record);if(record.sourceHash!==sourceHash||record.width!==opened.width||record.height!==opened.height)throw Error('Restore the exact original-frame history snapshot before painting its mask.');}else if(ref.kind==='snapshot')throw Error('Restore the captured native mask history snapshot before painting.');const sourceLayer=record?members[ref.layer]:originalMaskLayers.get(ref.layer);if(!Number.isSafeInteger(sourceLayer))throw Error('This layer had no mask in that history source. Capture a snapshot containing its mask and choose Latest snapshot.');const key=['mask',ref.kind,ref.id||'',sourceLayer,target].join(':');if(!boundHistory.has(key)){let result;if(record){this.historyReads||=new Set();await readHistoryCheckpoint({root:this.root,store:this.store,id:ref.id,jobs:this.jobs,pending:this.historyReads},record.checkpoint,{expectedSourceHash:record.maskCheckpointHash,onVerified:async identity=>{this.jobs?.check();result=await this.engine.request('canvas.historySource',{path:record.checkpoint,sourceLayer,targetLayer:target,target:'mask',identity:{version:1,...Object.fromEntries(Object.entries(identity).map(([key,value])=>[key,String(value)]))}});this.jobs?.check();}});}else result=await this.engine.request('canvas.historySource',{snapshot:originalHistory,sourceLayer,targetLayer:target,target:'mask'});if(!Number.isSafeInteger(result?.snapshot)||result.snapshot<0)throw Error('Restore the exact native mask-history snapshot identity.');boundHistory.set(key,result.snapshot);}operation.params.snapshot=boundHistory.get(key);}if(operation.command==='paint.patternStamp'){const key=operation.params.pattern;if(key==='__canvas_custom__'){operation.params.pattern=scalarPatterns.get(stroke.settings.patternSource);if(!operation.params.pattern)throw Error('Restore the raw scalar mask pattern tile before painting.');}else{if(!scalarPatterns.has(key)){const identity='CanvasCustom-MaskScalar-'+randomUUID(),retained=await this.engine.request('canvas.retainPattern',{pattern:key,identity,name:'Canvas mask scalar '+key,builtinRaw:true});if(retained.pattern!==identity)throw Error('Restore the exact fresh bundled scalar mask pattern.');scalarPatterns.set(key,identity);}operation.params.pattern=scalarPatterns.get(key);}}this.maskPaintCleanups||=new Set();await withMaskPaintState({engine:this.engine,jobs:this.jobs,pending:this.maskPaintCleanups},operation,()=>execute(operation.command,operation.params));}await clearSelection();};
   const patternAssets=(resources.nativeEdits||[]).flatMap(e=>e.kind==='shape'?[e.patch.fill,e.patch.stroke?.paint].filter(p=>p?.source):e.kind==='type'&&e.patch.format?.style.pattern?.source?[e.patch.format.style.pattern]:e.kind==='patternFill'&&e.patch.asset?[{source:e.patch.asset.source,pattern:e.patch.asset.name}]:[]);
   const patternStrokes=[...(resources.strokes||[]),...(resources.pixelLayers||[]).flatMap(l=>l.strokes||[])].filter(s=>s.settings?.pattern==='custom'&&((s.variant||s.tool)==='patternStamp'||(s.variant||s.tool)==='paintBucket'&&s.settings.contents==='pattern')),customPatterns=new Map(),patternSources=[...new Set([...patternAssets.map(p=>p.source),...patternStrokes.map(s=>s.settings.patternSource),...(resources.operations||[]).filter(o=>o.label==='Layer styles'&&(o.settings?.effect==='pattern overlay'&&o.settings.pattern==='custom'||o.settings?.effect==='stroke'&&o.settings.strokeFill==='pattern'&&o.settings.pattern==='custom'||o.settings?.effect==='bevel and emboss'&&o.settings.texture==='custom')).map(o=>o.settings.patternSource)])];const maskPatternStrokes=maskStrokes.filter(stroke=>(stroke.variant||stroke.tool)==='patternStamp'),scalarSources=[...new Set(maskPatternStrokes.filter(stroke=>stroke.settings?.pattern==='custom').map(stroke=>stroke.settings.patternSource))],scalarPatterns=new Map();if(new Set([...patternSources,...scalarSources]).size>4)throw Error('Use at most four distinct custom pattern tiles in one photo.');
   const libraryPatterns=new Set(patternSources.length?(await execute('pattern.list')).filter(p=>p.inLibrary).map(p=>p.id):[]);
   for(const source of patternSources){const tile=inspectPattern(source),file=path.join(this.root,'originals','pattern-'+tile.hash+'.png');await writeAtomicFile(file,tile.bytes);const before=await this.engine.request('session.list'),opened=await this.engine.request('doc.open',{path:file});if(opened.index!==before.documents.length)throw Error('Preserve the photo: the pattern tile did not append its owned document.');
    try{if(opened.warnings?.length)throw Error('Review pattern tile warnings before applying: '+opened.warnings.join('; '));const info=await this.engine.request('doc.inspect');if(info.width!==tile.width||info.height!==tile.height)throw Error('Restore matching native pattern tile dimensions.');if(info.mode==='Rgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});else{await execute('image.mode.bits32');await execute('edit.convertToProfile',{profile:'srgb',intent,bpc:color.bpc??true});if(depth!==32)await execute('image.mode.bits'+depth);if(profile!=='srgb')await this.engine.request('canvas.convertRgbProfile',{profile,depth,intent,bpc:color.bpc??true});}const defined=await execute('edit.definePattern',{name:'Canvas custom '+tile.hash});if(typeof defined.pattern!=='string'||!defined.pattern)throw Error('Restore a valid native pattern identity.');if(!libraryPatterns.has(defined.pattern)){ownedPatterns.push(defined.pattern);libraryPatterns.add(defined.pattern);}customPatterns.set(source,defined.pattern);}
    finally{const state=await this.engine.request('session.list');if(state.documents.length!==opened.index+1)throw Error('Preserve the photo: the owned pattern document is no longer the session tail.');await this.engine.request('doc.close',{index:opened.index});await execute('document.activate',{document});}
   }
   for(const source of scalarSources){const tile=inspectPattern(source),file=path.join(this.root,'originals','mask-pattern-'+tile.hash+'.png');await writeAtomicFile(file,tile.bytes);const before=await this.engine.request('session.list'),opened=await this.engine.request('doc.open',{path:file});if(opened.index!==before.documents.length)throw Error('Preserve the photo: the scalar tile did not append its owned document.');
    try{if(opened.warnings?.length)throw Error('Review scalar pattern warnings before applying: '+opened.warnings.join('; '));const info=await this.engine.request('doc.inspect');if(info.width!==tile.width||info.height!==tile.height||info.mode!=='Rgb'||info.depth!==8)throw Error('Restore the original raw RGBA8 mask pattern tile without working-colour conversion.');const defined=await execute('edit.definePattern',{name:'Canvas mask scalar '+tile.hash+' '+randomUUID()});if(typeof defined.pattern!=='string'||!defined.pattern)throw Error('Restore a fresh native scalar pattern identity.');ownedPatterns.push(defined.pattern);scalarPatterns.set(source,defined.pattern);}
    finally{const state=await this.engine.request('session.list');if(state.documents.length!==opened.index+1)throw Error('Preserve the photo: the owned scalar pattern document is no longer the session tail.');await this.engine.request('doc.close',{index:opened.index});await execute('document.activate',{document});}
   }
   for(const source of new Set(patternAssets.map(p=>p.source))){const tile=patternTile(source),identity='CanvasCustom-'+tile.hash+'-'+profile+'-'+depth;const retained=await this.engine.request('canvas.retainPattern',{pattern:customPatterns.get(source),identity,name:patternAssets.find(p=>p.source===source).pattern});if(retained.pattern!==identity)throw Error('Restore the stable custom shape pattern identity.');customPatterns.set(source,identity);}
   const paintTargets=new Map(),paintTarget=async layer=>{layer=resolveLayer(layer);if(!paintTargets.has(layer)){const target=await this.engine.request('canvas.paintTarget',{layer});if(!Number.isSafeInteger(target.layer))throw Error('Restore the native pixel target before painting.');paintTargets.set(layer,target.layer);}return paintTargets.get(layer);};
   const paintPixels=async(layer,strokes)=>{await execute('layer.select',{layer:resolveLayer(layer)});for(const stroke of strokes||[]){const target=await paintTarget(stroke.nativeLayer==='base'?baseLayer:stroke.nativeLayer??layer);if(stroke.nativeLayer!==undefined&&stroke.nativeLayer!=='base'&&!knownNative.has(stroke.nativeLayer))throw Error('Choose a retained imported layer for this stroke.');await execute('layer.select',{layer:target});const operation=nativeStroke(stroke,{depth,colors:workingColor,brushAssets});let coverage=coverageBinding(stroke,'selectionSource');
    if(operation.selectionOpacity!==undefined&&operation.selectionOpacity!==1){if(typeof coverage==='object')coverage=await this.coverage.png(coverage,coverageContext);const mask=coverage?decode(Buffer.from(coverage.split(',')[1],'base64')):null;if(mask&&(mask.width!==opened.width||mask.height!==opened.height||mask.channels!==4||mask.depth!==8))throw Error('Restore this eraser selection as an RGBA 8-bit PNG at the original dimensions.');const data=new Uint8Array(opened.width*opened.height*4);for(let i=0;i<data.length;i+=4)data.set([255,255,255,Math.round((mask?.data[i+3]??255)*operation.selectionOpacity)],i);coverage='data:image/png;base64,'+Buffer.from(encode({width:opened.width,height:opened.height,data,channels:4})).toString('base64');}
    if(!await selection(coverage,target))continue;
    if(operation.historySource){const ref=operation.historySource,record=ref.kind==='snapshot'?await this.store.read('history',ref.id):null;if(ref.kind==='snapshot'&&(!record||record.sourceHash!==sourceHash))throw Error('Restore the retained history snapshot for this image before painting.');const sourceLayer=record?record.layers?.[ref.layer]:originalLayers.get(ref.layer);if(!Number.isSafeInteger(sourceLayer))throw Error('This layer did not exist in the history source. Capture a snapshot containing it and choose Latest snapshot.');const key=[ref.kind,ref.id||'',sourceLayer,target].join(':');if(!boundHistory.has(key)){const result=await this.engine.request('canvas.historySource',{...(record?{path:record.checkpoint}:{snapshot:originalHistory}),sourceLayer,targetLayer:target});boundHistory.set(key,result.snapshot);}operation.params.snapshot=boundHistory.get(key);}
    if(operation.params.contents==='pattern'||operation.command==='paint.patternStamp')operation.params.pattern=stroke.settings?.pattern==='custom'?customPatterns.get(stroke.settings.patternSource):(await this.engine.request('canvas.pattern',{name:operation.params.pattern,depth})).pattern;await execute('tools.setColors',{foreground:workingColor(stroke.color||'#243d2d',depth),background:operation.backgroundColor||workingColor('#ffffff',depth)});const dispatch=async()=>{if(stroke.sampleSource){const record=await this.store.read('history',stroke.sampleSource.id);if(!record||record.kind!=='retouch'||record.sourceHash!==sourceHash||record.scope!==(stroke.settings?.sample||'current and below'))throw Error('Restore the retained sampling source for this stroke before replaying it.');const result=await this.engine.request('canvas.retouchStroke',{path:record.checkpoint,scope:record.scope,sourceLayer:record.layers[record.targetKey],targetLayer:target,crop:record.crop,command:operation.command,options:operation.params,returnSelection:!!selectionStroke&&stroke.id===selectionStroke});if(selectionStroke&&stroke.id===selectionStroke)regionSelection={stroke:stroke.id,...result.selection};}else await execute(operation.command,operation.params);};if(operation.brushState){const previous=await execute('brush.get');try{if(operation.brushPreset){await execute('tools.setBrush',{reset:true});await execute('tools.setBrush',{preset:operation.brushPreset,brush:operation.brushState});}else await execute('tools.setBrush',{reset:true,...operation.brushState});await dispatch();}finally{await execute('tools.setBrush',{reset:true,...previous});}}else await dispatch();}await clearSelection();};
   const transformLayer=async(layer,action,captureMatrix=false,reference=null,captureSmart=false)=>{
    layer=resolveLayer(layer);await clearSelection();const mode=action.settings?.transform||'free transform';let frame,smartWarpTarget=false,convertedSource=false;
    if(mode!=='free transform'){
     const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),target=tree.find(item=>item.id===layer);if(!target)throw Error('Restore the retained transform target.');
     const states=await this.engine.request('canvas.layerStates');for(const item of nativeLayers([target]))if(states.find(state=>state.id===item.id)?.positionLocked)throw Error('Unlock '+item.name+' before transforming it.');
     if(captureMatrix&&mode==='warp'&&target.kind==='Smart Object'){if(!captureSmart)throw Error('Restore the original linked conversion frame before editing its stored Smart Warp.');smartWarpTarget=true;}if(action.smartWarpFrame&&!smartWarpTarget)throw Error('Keep a frozen Smart Warp frame on its original retained Smart source.');
     if(mode==='puppet warp'&&target.kind!=='Smart Object'){
      convertedSource=true;const lensMembers=collectLensScopes(new Set(nativeLayers([target]).map(row=>row.id)));await execute('layer.select',{layer});const wrapped=await execute('layer.smartObjects.convertToSmartObject',{layer});await execute('layer.setProps',{layer:wrapped.layer,name:target.name});await bindLensScopes(lensMembers,wrapped.layer);remapped.set(layer,wrapped.layer);if(baseLayer===layer)baseLayer=wrapped.layer;for(const [key,id]of layerIds)if(id===layer)layerIds.set(key,wrapped.layer);
     }
     const presetText=mode==='warp'&&!['custom','cylinder'].includes(action.settings?.warpStyle);
     if(mode!=='puppet warp'&&(!presetText||target.kind!=='Type'))for(const item of nativeLayers([target]).filter(item=>item.kind==='Type')){
      await execute('layer.select',{layer:item.id});const wrapped=await execute('layer.smartObjects.convertToSmartObject',{layer:item.id});await execute('layer.setProps',{layer:wrapped.layer,name:item.name});remapped.set(item.id,wrapped.layer);if(baseLayer===item.id)baseLayer=wrapped.layer;for(const [key,id]of layerIds)if(id===item.id)layerIds.set(key,wrapped.layer);
     }
     layer=resolveLayer(layer);frame=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds;
    }
    if(!frame&&reference&&action.settings)frame=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds;if(reference&&frame){transformInputs[reference[0]]||=[];transformInputs[reference[0]][reference[1]]=[...frame];}const {command='edit.transform',...params}=transformParams(action,frame);let matrix=captureMatrix&&params.quad?{projective:{rect:params.rect,quad:params.quad},matrix:projectiveFromQuad({rect:params.rect,quad:params.quad})}:null;if(captureMatrix&&(params.matrix||mode==='free transform'))matrix=relativeAffine(params,params.matrix?null:frame||(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer)?.bounds);const capturedWarp=captureMatrix&&command==='edit.transform.warp'?await this.engine.request('canvas.pathWarp',{params,frame:params.rect||frame}):null;if(capturedWarp&&action.warpFrame&&(JSON.stringify(capturedWarp.warp)!==JSON.stringify(action.warpFrame.warp)||capturedWarp.shapeIdentity!==action.warpFrame.shapeIdentity))throw Error('Restore the exact pinned Warp controls before replaying this frozen path frame.');await execute('layer.select',{layer});await execute(command,{...(command==='edit.transform'?{layers:[layer]}:{layer}),...(params.matrix?{rect:[0,0,opened.width,opened.height]}:{}),...params});if(captureMatrix&&command==='edit.puppetWarp'){const current=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===resolveLayer(layer)),index=current?.smartFilters?.length-1;if(!Number.isSafeInteger(index)||index<0)throw Error('Restore the native Puppet filter index before linking its work path.');return {puppet:{index,...(captureSmart&&convertedSource?{source:await this.engine.request('canvas.smartWarpState',{layer:resolveLayer(layer)})}:{})}};}if(smartWarpTarget)return {smartWarp:{document:capturedWarp,state:await this.engine.request('canvas.smartWarpState',{layer:resolveLayer(layer)})}};if(capturedWarp)return {warpFrame:{...capturedWarp,interpolation:params.interpolation}};return matrix;
   };
   let workPathMeshBytes=0;
   const unstyleable=new Set(nativeLayers(original.layers).filter(layer=>layer.kind==='Adjustment').map(layer=>layer.id)),layerIds=new Map([['base',baseLayer]]),gradientLayers=new Set(),smartLinks=new Map(),workPathTransforms=Object.create(null),transformInputs=Object.create(null),nativeTransformCounts=new Map(),retainedPathGeometry=new Map();if(imported)for(const layer of nativeLayers(original.layers))layerIds.set('native:'+layer.id,layer.id);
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
   const replaceSmartContents=async(layer,action)=>{await unlockedSmartContents(this.engine,layer);
      const replacement=await this.store.read('imports',action.nativeSource.id);if(!replacement||replacement.sourceHash!==action.nativeSource.sourceHash||!replacement.acceptedWarnings)throw Error('Import and explicitly review the retained replacement source before applying it.');
      const changed=await this.engine.request('doc.replaceSmartObject',{layer,path:replacement.checkpoint});if(changed.warnings?.length)throw Error('Replacement requires supported native filters: '+changed.warnings.join('; '));
      for(const key of await smartLinkPeers(layer)){if(action.linked)smartLinks.set(key,{id:action.nativeSource.id,sourceHash:action.nativeSource.sourceHash});else smartLinks.delete(key);}};
   const checkLocalRuns=async layer=>{if(!graph.localTypeFaces?.length)return;const info=await execute('type.info',{layer});for(const run of info.runs){const face=graph.localTypeFaces.find(face=>run.style.font_family==='CanvasPhoto_'+face.hash);if(face)await this.fonts.check(layer,localFontId(face.hash),[run.start,run.end]);}};
   const orderedPaint=new Set((graph.nativeEdits||[]).filter(e=>e.kind==='paint').map(e=>e.id)),orderedMask=new Set((graph.nativeEdits||[]).filter(e=>e.kind==='mask').map(e=>e.id));
   await paintPixels(baseLayer,(graph.strokes||[]).filter(stroke=>!orderedPaint.has(stroke.id)));
   const keepMask=stroke=>graph.maskEnabled!==false||graph.maskPresent||(graph.nativeLayerChanges||[]).some(change=>change.maskPresent&&change.id===stroke.nativeLayer);
   if(graph.maskPresent&&!baseIsSmart(graph))await ensureMask(baseLayer);
   await paintMask(baseLayer,(graph.mask||[]).filter(stroke=>!orderedMask.has(stroke.id)&&keepMask(stroke)),true);
   let activeReplayEvent=null,activeReplayEventIndex=null;
   const timedLensTargets=new Map();
   const collectLensScopes=ids=>{const locations=[...timedLensTargets.values()].filter(location=>ids.has(location.path[0]?.layer??location.layer));if(locations.some(location=>location.path.length>=16))throw Error('Keep Lens contents within sixteen explicit native conversion scopes.');return locations;};
   const bindLensScopes=async(locations,layer)=>{if(!locations.length)return;const contentsId=(await this.engine.request('canvas.layerStates')).find(row=>row.id===layer)?.smartContentsId;if(typeof contentsId!=='string'||!/^\d{1,20}$/.test(contentsId))throw Error('Restore the exact native shared contents identity of the converted Lens scope.');for(const location of locations)location.path.unshift({layer,contentsId});};
   const applyNativeAction=async action=>{    if(action.kind==='paint')await paintPixels(baseLayer,[graph.strokes.find(stroke=>stroke.id===action.id)]);
    else if(action.kind==='mask'){const stroke=graph.mask.find(stroke=>stroke.id===action.id);if(keepMask(stroke))await paintMask(baseLayer,[stroke],true);}
    else if(action.kind==='groupSources'){
     const info=await this.engine.request('doc.inspect'),tree=nativeLayers(info.layers),roots=info.layers||[],ids=[...action.members.map(member=>resolveLayer(layerIds.get(member.kind==='base'?'base':member.kind+':'+member.id))),...(action.all?[...gradientLayers].filter(id=>roots.some(row=>row.id===id)):[])],selected=new Set(ids);
     if(tree.length>=4096||knownNative.has(action.id)||ids.some(id=>!Number.isSafeInteger(id)||!roots.some(row=>row.id===id))||selected.size!==ids.length||action.all&&(selected.size!==roots.length||roots.some(row=>!selected.has(row.id))))throw Error('Restore the exact native root inventory before grouping the filter source.');
     const states=await this.engine.request('canvas.layerStates'),selectedMembers=new Set(roots.filter(root=>selected.has(root.id)).flatMap(root=>nativeLayers([root]).map(row=>row.id)));for(const row of tree)if(selectedMembers.has(row.id)&&states.find(state=>state.id===row.id)?.locked)throw Error('Unlock '+row.name+' before filtering the complete source.');
     await clearSelection();if(!action.all){const source=roots.find(row=>row.id===ids[0]),state=states.find(row=>row.id===ids[0]);if(source.visible!==action.sourceVisible||source.opacity!==1||state?.blend!=='normal')throw Error('Restore the original image visibility, opacity and blend before its filter wrapper.');await execute('layer.setProps',{layer:ids[0],visible:true});await execute('layer.select',{layer:ids[0]});}else await execute('select.allLayers');
     const group=(await execute('layer.groupLayers',{...(!action.all?{layer:ids[0]}:{}),name:action.name,mode:'normal'})).layer,row=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===group);
     if(row?.kind!=='Group'||row.parent!==null||row.children?.length!==ids.length||row.children.some(child=>!selected.has(child.id)))throw Error('Restore every declared source inside its exact filter wrapper.');
     knownNative.add(action.id);remapped.set(action.id,group);layerIds.set('native:'+action.id,group);
    }
    else{const logicalCopy=action.kind==='duplicate'&&action.nativeCopySource&&typeof action.layer==='string',layer=resolveLayer(logicalCopy?layerIds.get(subtreeRootKey(action.layer)):action.layer==='base'?baseLayer:action.layer);if(!Number.isSafeInteger(layer)||!logicalCopy&&action.layer!=='base'&&!knownNative.has(action.layer))throw Error('Restore the retained native layer for this imported edit.');
     await clearSelection();if(action.kind!=='delete')await execute('layer.select',{layer});
     if(action.kind==='adjustment'){const target=resolveLayer(layerIds.get('native:'+action.layer)),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===target);if(item?.kind!=='Adjustment'||item.adjustment?.unsupported||item.adjustment?.kind!==action.adjustmentKind)throw Error('Restore the exact retained Adjustment kind before editing its parameters.');await execute('layer.setAdjustment',{layer:target,...nativeAdjustmentPatch(action.adjustmentKind,action.patch,item.adjustment.params)});}
     else if(action.kind==='shape'){const target=layerIds.get('native:'+action.layer),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===target);if(item?.kind!=='Shape')throw Error('Open smart-object contents before editing this shape source.');await execute('shape.edit',{layer:target,...nativeShapeEdit(action.patch,{depth,colors:workingColor,patterns:customPatterns})});}
     else if(action.kind==='fill'){const target=layerIds.get('native:'+action.layer),state=(await this.engine.request('canvas.layerStates')).find(item=>item.id===target),patch=fillPatch(action.patch);if(patch.solid){if(state?.fillKind!=='solid')throw Error('Choose a retained Solid Color Fill source.');const original=await this.engine.request('canvas.solidFillInfo',{layer:target}),color=patch.solid.color?workingColor(patch.solid.color,depth):null,stored=color?{mode:'Rgb',c:[color[0],color[1],color[2],0],alpha:original.color.alpha}:original.color;if(patch.solid.opacity!==undefined)stored.alpha=patch.solid.opacity/100;await execute('layer.fill.solidColor.set',{layer:target,color:stored});}else{if(state?.fillKind!=='gradient')throw Error('Choose a retained Gradient Fill source.');const g=patch.gradient,params={...g};if(g.offset)params.offset=g.offset.map(n=>n*100);if(g.stops)params.stops=g.stops.map(([t,c])=>[t,workingColor(c,depth)]);if(g.opacityStops){params.transparency=g.opacityStops;delete params.opacityStops;}await execute('gradient.fill.set',{layer:target,...params});}}
     else if(action.kind==='patternFill'){const target=layerIds.get('native:'+action.layer),state=(await this.engine.request('canvas.layerStates')).find(item=>item.id===target);if(state?.fillKind!=='pattern')throw Error('Choose a retained Pattern Fill source before editing placement.');const {asset,...patch}=patternFillPatch(action.patch);if(asset){patch.pattern=customPatterns.get(asset.source);if(!patch.pattern)throw Error('Restore the explicitly imported Pattern Fill tile.');}await execute('layer.fill.pattern.set',{layer:target,...patch});}
     else if(action.kind==='type'){const target=layerIds.get('native:'+action.layer),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===target);if(item?.kind!=='Type')throw Error('Open smart-object contents before editing this text source.');const {format,...content}=nativeTypePatch(action.patch);if(Object.keys(content).length)await execute('type.edit',{layer:target,name:item.name,...content});if(format){const info=await execute('type.info',{layer:target});if(format.range&&format.range[1]>Array.from(info.text).length)throw Error('Restore the text range before replaying formatting.');const {color:paint,opacity,gradient,gradientEdit,pattern,patternEdit,...style}=format.style;
      const gradientPaint=gradient===undefined?undefined:gradient===null?null:{Gradient:{stops:gradient.stops.map(([t,c])=>{const rgba=workingColor(c,depth);return [t,{mode:'Rgb',c:[...rgba.slice(0,3),0],alpha:rgba[3]}];}),angle:gradient.angle,scale:gradient.scale/100,style:gradient.style[0].toUpperCase()+gradient.style.slice(1),reverse:gradient.reverse,opacity_stops:gradient.opacityStops.map(([t,a])=>[t,a/100]),midpoints:gradient.midpoints,offset:gradient.offset,dither:gradient.dither,align:true}};
      let patternPaint;if(pattern!==undefined){if(pattern===null)patternPaint=null;else{const id=pattern.source?customPatterns.get(pattern.source):pattern.id;if(!id)throw Error('Restore the retained text pattern identity before applying.');patternPaint={Pattern:{name:pattern.pattern,id,scale:pattern.scale/100,angle:pattern.angle,link:pattern.link,phase:pattern.phase}};}}
      if(style.font)Object.assign(style,await this.fonts.style(style.font),Object.fromEntries(['fauxBold','fauxItalic'].filter(k=>Object.hasOwn(format.style,k)).map(k=>[k,format.style[k]])));if(Object.keys(style).length)await execute('type.setStyle',{layer:target,...(format.range?{range:format.range}:{}),...style});if(format.style.font)await this.fonts.check(target,format.style.font,format.range);if(paint!==undefined||opacity!==undefined||gradient!==undefined||gradientEdit!==undefined||pattern!==undefined||patternEdit!==undefined){const [start,end]=format.range||[0,Array.from(info.text).length],rgba=paint===undefined?null:workingColor(paint,depth),runs=info.runs.map(run=>({run,start:Math.max(start,run.start),end:Math.min(end,run.end)})).filter(span=>span.end>span.start).map(({run,start,end})=>{let retained=gradientPaint===undefined?(paint===undefined?run.style.gradient??null:null):gradientPaint;
       if(gradientEdit){if(!retained?.Gradient)throw Error('Select only retained gradient characters before changing gradient parameters.');retained=structuredClone(retained);const g=retained.Gradient;for(const [key,value]of Object.entries(gradientEdit)){if(key==='style')g.style=value[0].toUpperCase()+value.slice(1);else if(key==='scale')g.scale=value/100;else if(key==='offsetX'||key==='offsetY')g.offset[key==='offsetX'?0:1]=value;else g[key]=value;}}
       let retainedPattern=patternPaint===undefined?(paint!==undefined||gradientPaint!==undefined&&gradientPaint!==null?null:run.style.pattern??null):patternPaint;
       if(patternEdit){if(!retainedPattern?.Pattern)throw Error('Select only retained pattern characters before changing pattern placement.');retainedPattern=structuredClone(retainedPattern);const p=retainedPattern.Pattern;for(const [key,value]of Object.entries(patternEdit)){if(key==='scale')p.scale=value/100;else if(key==='offsetX'||key==='offsetY')p.phase[key==='offsetX'?0:1]=value;else p[key]=value;}}
       const changed={start,end,gradient:patternPaint?null:retained,pattern:retainedPattern};if(paint!==undefined||opacity!==undefined){if(run.style.color.mode!=='Rgb'||!Array.isArray(run.style.color.c)||run.style.color.c.slice(0,3).some(v=>!Number.isFinite(v))||!Number.isFinite(run.style.color.alpha))throw Error('Restore RGB text-run colors before changing retained paint.');changed.color=[...(rgba||run.style.color.c).slice(0,3),opacity===undefined?run.style.color.alpha:opacity/100];}return changed;});if(!runs.length)throw Error('Enter text characters before changing retained text paint.');await execute('type.edit',{layer:target,name:item.name,runs});}}await checkLocalRuns(target);}
     else if(action.kind==='duplicate'){
      const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer);if(!source)throw Error('Restore the source layer before duplicating it.');
      const members=nativeLayers([source]),memberIds=new Set(members.map(item=>item.id)),expected=[...knownNative].filter(id=>memberIds.has(resolveLayer(id)));
      if(action.nativeCopySource){
       if(!program||!activeReplayEvent)throw Error('Restore a chronological content-bound subtree-copy event.');
       const mapping=subtreeCopyMapping(action),declaredNative=action.members.map(row=>row.source);
       if(tree.length+action.copyMetadata.members.length>4096||declaredNative.length!==expected.length||declaredNative.some(id=>!expected.includes(id))||[...mapping.values()].some(id=>knownNative.has(id)))throw Error('Restore exactly the declared copied native subtree identities.');
       const count=activeReplayEventIndex,context=await subtreeContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,target:subtreeRootKey(action.layer),eventCount:count});
       if(context!==action.nativeCopySource.contextHash)throw Error('Restore the exact chronological source prefix of this copied subtree.');
       const restored=await copyRetainedSubtree({engine:this.engine,jobs:this.jobs,store:this.store,root:this.root,sourceHash,width:opened.width,height:opened.height},action.nativeCopySource,{original:layer,metadata:action.copyMetadata,independent:action.independentContents===true});
       // The scoped native bind preserves locks while placing the copy beside its source.
       await execute('layer.setProps',{layer:restored.root,name:action.name});
       for(const [key,id]of mapping){const actual=restored.layers.get(key),member=action.copyMetadata.members.find(row=>row.key===key);if(!Number.isSafeInteger(actual))throw Error('Restore every copied editable native identity.');knownNative.add(id);remapped.set(id,actual);layerIds.set('native:'+id,actual);if(member.hasMask)maskLayers.add(actual);if(member.kind==='Adjustment')unstyleable.add(actual);if(key.startsWith('native:')&&smartLinks.has(key))smartLinks.set('native:'+id,smartLinks.get(key));}
       const copied=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===restored.root);if(copied?.parent!==source.parent)throw Error('Preserve the copied subtree sibling placement.');return;
      }
      if([...layerIds].some(([key,id])=>/^(pixel|vector|adjustment):/.test(key)&&memberIds.has(resolveLayer(id))))throw Error('Convert this mixed group to a smart object before duplicating it; copied refinement identities are not connected yet.');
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
      if((graph.operations||[]).some(op=>!(program?.styles&&op.label==='Layer styles')&&!(program?.filters&&program.originalEvents.some(({event,value})=>event.kind==='filterCreate'&&value.operation.id===op.id))&&op.target?.kind==='native'&&hidden.has(resolveLayer(op.target.id))))throw Error('Keep the group to retain operations targeting its children.');
      const generatedMembers=[...layerIds].filter(([key,id])=>/^(pixel|vector|adjustment):/.test(key)&&ids.has(resolveLayer(id))).map(([key])=>key).sort();
      if(generatedMembers.length){const consumed=(activeReplayEvent?.consumed||[]).map(target=>target.kind+':'+target.id).sort();if(!activeReplayEvent||JSON.stringify(consumed)!==JSON.stringify(generatedMembers))throw Error('Record every generated child in the chronological conversion before converting this group.');}
      if(!activeReplayEvent)for(const pixel of graph.pixelLayers||[]){const anchor=retainedPixelAnchor(graph,pixel);if(anchor?.kind==='native'&&(hidden.has(resolveLayer(anchor.id))||resolveLayer(anchor.id)===layer&&anchor.position==='into'))throw Error('Move refinements outside this group before converting.');}
      for(const mask of action.masks){const target=resolveLayer(mask.layer==='base'?baseLayer:mask.layer);if(!ids.has(target))throw Error('Restore masks belonging to the converted layer subtree.');await ensureMask(target);await execute('layer.layerMask.enabled',{layer:target,enabled:mask.enabled});}
      if(action.appearanceVersion===1&&source.kind!=='Type')throw Error('Use Type appearance preservation only for retained text.');const lensMembers=collectLensScopes(ids);const converted=await execute('layer.smartObjects.convertToSmartObject',{layer,preserveTypeAppearance:action.appearanceVersion===1});if(!Number.isSafeInteger(converted.layer))throw Error('The native smart object did not return a stable layer identity.');
      const after=nativeLayers((await this.engine.request('doc.inspect')).layers),created=after.find(item=>item.id===converted.layer);
      if(created?.kind!=='Smart Object'||created.parent!==source.parent||after.some(item=>ids.has(item.id)))throw Error('Restore the retained layer: conversion did not preserve its parent and embedded subtree.');
      await bindLensScopes(lensMembers,converted.layer);
      for(const id of knownNative)if(hidden.has(resolveLayer(id)))knownNative.delete(id);for(const [key,id]of layerIds)if(hidden.has(resolveLayer(id)))layerIds.delete(key);for(const id of ids)maskLayers.delete(id);if(action.appearanceVersion===1&&created.hasMask)maskLayers.add(converted.layer);
      if(ids.has(baseLayer)){baseLayer=converted.layer;layerIds.set('base',converted.layer);}remapped.set(layer,converted.layer);for(const [key,id]of layerIds)if(id===layer)layerIds.set(key,converted.layer);await execute('layer.setProps',{layer:converted.layer,name:source.name});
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
      await replaceSmartContents(layer,action);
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
      const anchor=nativeMoveTarget(action),reference=action.anchor?resolveLayer(layerIds.get(anchor.kind+':'+anchor.id)):resolveLayer(action.target),tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(item=>item.id===layer),target=tree.find(item=>item.id===reference);
      if(!source||!target||!action.anchor&&!knownNative.has(action.target)||source?.parent!==target?.parent||action.anchor&&source.parent!==(action.parent===null?null:resolveLayer(action.parent)))throw Error('Choose live retained siblings in their exact declared native parent before arranging them.');
      const states=await this.engine.request('canvas.layerStates');for(let item=source;item;item=tree.find(l=>l.id===item.parent))if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before arranging it.');
      await execute('layer.moveTo',{layer,target:target.id,position:action.position});
     }
     else if(action.kind==='moveComponent')await this.engine.request('canvas.moveComponent',{layer,component:componentIndex(action.component),dx:action.dx,dy:action.dy});
     else if(action.kind==='vectorMask')await applyVectorMask(layer,action.mask);
     else if(action.kind==='delete'){
      const doc=await this.engine.request('doc.inspect'),target=nativeLayers(doc.layers).find(item=>item.id===layer);if(!target)throw Error('Restore the retained layer before deleting it; it may already be deleted.');
      const subtree=nativeLayers([target]),states=await this.engine.request('canvas.layerStates');for(const item of subtree)if(states.find(state=>state.id===item.id)?.locked)throw Error('Unlock '+item.name+' before deleting it.');
      if(doc.layers.length===1&&doc.layers[0].id===layer){const empty=await execute('layer.new.layer',{name:'Empty image'});await execute('layer.moveTo',{layer:empty.layer,target:layer,position:'above'});}
      await execute('layer.delete',{layer});const ids=new Set(subtree.map(item=>item.id));for(const id of ids)deletedLayers.add(id);for(const id of knownNative)if(ids.has(resolveLayer(id)))knownNative.delete(id);for(const [key,id]of layerIds)if(ids.has(resolveLayer(id)))layerIds.delete(key);
      if(ids.has(baseLayer)){baseLayer=(await this.engine.request('doc.inspect')).activeLayer;layerIds.set('base',baseLayer);}
     }else if(action.kind==='props'){if(Object.hasOwn(action.patch,'blend'))photoLayerBlend(action.patch.blend,{group:nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===layer)?.kind==='Group'});await execute('layer.setProps',{layer,...action.patch});}
     else{const key=action.layer==='base'?'base':'native:'+action.layer,index=nativeTransformCounts.get(key)||0;nativeTransformCounts.set(key,index+1);await transformLayer(layer,action,false,[key,index]);}
    }
   };
   for(const action of graph.nativeEdits||[])await applyNativeAction(action);
   if(graph.nativeTarget<0){if(!knownNative.has(graph.nativeTarget))throw Error('Select a retained copied layer before rendering.');baseLayer=resolveLayer(graph.nativeTarget);layerIds.set('base',baseLayer);await execute('layer.select',{layer:baseLayer});}
   if(graph.maskPresent&&baseIsSmart(graph))await ensureMask(baseLayer);
   if(graph.maskPresent)for(const layer of maskLayers){if(deletedLayers.has(resolveLayer(layer)))continue;await execute('layer.select',{layer:resolveLayer(layer)});await execute('layer.layerMask.enabled',{layer:resolveLayer(layer),enabled:graph.maskEnabled!==false});}
   for(const change of graph.nativeLayerChanges||[])if(change.maskPresent){if(deletedLayers.has(resolveLayer(change.id)))continue;if(!knownNative.has(change.id))throw Error('Restore the imported mask target before applying.');const layer=resolveLayer(change.id);await ensureMask(layer);await execute('layer.layerMask.enabled',{layer,enabled:change.maskEnabled!==false});}
   const placeOnTop=async layer=>{const doc=await this.engine.request('doc.inspect');if(doc.layers[0].id!==layer)await execute('layer.moveTo',{layer,target:doc.layers[0].id,position:'above'});};
   const placementTops=new Map();
   const inspectRetained=async()=>{
   if(fillInspect!==undefined){if(!Number.isSafeInteger(fillInspect))throw Error('Choose a retained Fill identity.');const target=layerIds.get('native:'+fillInspect),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===target),state=(await this.engine.request('canvas.layerStates')).find(item=>item.id===target);if(item?.kind==='Smart Object')return {smart:true,name:item.name};if(!['solid','gradient'].includes(state?.fillKind))throw Error('Choose a retained solid or gradient Fill source.');await this.engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:8,intent,bpc:color.bpc??true});const fill=state.fillKind==='solid'?(await this.engine.request('canvas.solidFillInfo',{layer:target})).hex:await execute('gradient.fill.get',{layer:target});return {name:item.name,fillLayer:state.fillKind,fill:state.fillKind==='solid'?fill:{gradient:{stops:fill.stops,opacityStops:fill.transparency.map(([t,a])=>[t,a/100]),midpoints:fill.midpoints,style:fill.style,angle:fill.angle,scale:fill.scale,offset:fill.offset.map(n=>n/100),reverse:fill.reverse,dither:fill.dither,align:fill.align}},stroke:null};}
   if(patternFillInspect!==undefined){if(!Number.isSafeInteger(patternFillInspect))throw Error('Choose a retained Pattern Fill target.');const target=layerIds.get('native:'+patternFillInspect),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===target),state=(await this.engine.request('canvas.layerStates')).find(item=>item.id===target);if(item?.kind==='Smart Object')return {smart:true,name:item.name};if(state?.fillKind!=='pattern')throw Error('Choose a retained Pattern Fill source.');return await this.engine.request('canvas.patternFillInfo',{layer:target});}
   if(adjustmentInspect!==undefined){if(!Number.isSafeInteger(adjustmentInspect))throw Error('Choose a retained native Adjustment target.');const target=resolveLayer(layerIds.get('native:'+adjustmentInspect)),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===target);if(item?.kind!=='Adjustment')throw Error('Choose a retained Adjustment, or open Smart contents before editing its source.');if(item.adjustment?.unsupported)throw Error('This imported Adjustment remains retained; its unsupported native parameters cannot be edited.');return {name:item.name,adjustment:structuredClone(item.adjustment)};}
   if(typeInspect!==undefined){if(!Number.isSafeInteger(typeInspect))throw Error('Choose a retained native text target.');const direct=layerIds.get('native:'+typeInspect),tree=nativeLayers((await this.engine.request('doc.inspect')).layers),item=tree.find(item=>item.id===direct)||tree.find(item=>item.id===resolveLayer(direct));if(item?.kind==='Smart Object')return {smart:true,name:item.name};if(item?.kind!=='Type')throw Error('Choose retained editable text before opening its contents.');const info=await execute('type.info',{layer:item.id});return {name:item.name,text:info.text,antialias:info.antialias,runs:info.runs,paragraphs:info.paragraphs,localFonts:localTypeFaces(graph).map(face=>[localFontId(face.hash),face.name]),warnings:info.warnings};}
   if(shapeInspect!==undefined){if(!Number.isSafeInteger(shapeInspect))throw Error('Choose a retained native shape target.');const direct=layerIds.get('native:'+shapeInspect),tree=nativeLayers((await this.engine.request('doc.inspect')).layers),item=tree.find(item=>item.id===direct)||tree.find(item=>item.id===resolveLayer(direct));if(item?.kind==='Smart Object')return {smart:true,name:item.name};if(item?.kind!=='Shape')throw Error('Choose a retained editable shape before opening its appearance.');await this.engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:8,intent,bpc:color.bpc??true});const info=await execute('shape.info',{layer:item.id});return {name:info.name,kind:info.kind,fill:info.fill,stroke:info.stroke};}
   };
   const inspecting=adjustmentInspect!==undefined||fillInspect!==undefined||patternFillInspect!==undefined||typeInspect!==undefined||shapeInspect!==undefined;
   if(inspecting&&!program)return await inspectRetained();
   if(graph.baseVisible===false&&!imported)for(const layer of original.layers)await execute('layer.setProps',{layer:resolveLayer(layer.id),visible:false});
   const generatedSmartAction=async(initial,key,action)=>{if(action.kind==='convertSmart'){const source=resolveLayer(initial);if(action.maskPresent){await ensureMask(source);await execute('layer.layerMask.enabled',{layer:source,enabled:action.maskEnabled});}await execute('layer.select',{layer:source});const converted=await execute('layer.smartObjects.convertToSmartObject',{layer:source,preserveTypeAppearance:action.appearanceVersion===1});if(!Number.isSafeInteger(converted.layer))throw Error('Restore the generated smart-object identity before continuing.');if(source!==converted.layer)remapped.set(source,converted.layer);layerIds.set(key,converted.layer);maskLayers.delete(source);if(action.appearanceVersion===1&&action.maskPresent)maskLayers.add(converted.layer);}else if(action.kind==='replaceContents')await replaceSmartContents(resolveLayer(initial),action);else if(action.kind==='resetSmart'){await unlockedSmartContents(this.engine,resolveLayer(initial));await this.engine.request('canvas.smartObjectAction',{layer:resolveLayer(initial),action:'reset-transform'});}else if(action.kind==='embedSmart'){const target=resolveLayer(initial);await unlockedSmartContents(this.engine,target);const peers=await smartLinkPeers(target);const embedded=await this.engine.request('canvas.smartObjectAction',{layer:target,action:'embed'});if(embedded.warnings?.length)throw Error('Embedding requires supported native filters: '+embedded.warnings.join('; '));for(const key of peers)smartLinks.delete(key);}else return false;return true;};
   const checkReplayParent=async(pixel,anchor,position)=>{if(!Object.hasOwn(pixel.nativePlacement,'parent'))return;const expected=pixel.nativePlacement.parent===null?null:resolveLayer(pixel.nativePlacement.parent),item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===anchor),actual=position==='into'?anchor:item?.parent??null;if(expected!==actual)throw Error('Restore the recorded refinement parent or explicitly reparent its placement before creating it.');};
   const createGenerated=async(entry,incremental=false)=>{
   if(entry.kind==='pixel'){const pixel=entry.layer,above=incremental&&pixel.nativePlacement?{...pixel.nativePlacement.above,...(pixel.nativePlacement.position?{position:pixel.nativePlacement.position}:{})}:retainedPixelAnchor(graph,pixel),placementKey=above?photoPlacementKey(above):null;let placementAnchor,placementPosition;if(pixel.nativePlacement){const previous=incremental?undefined:placementTops.get(placementKey);placementPosition=previous?'above':above.position||'above';const anchor=previous??(above.kind==='root'?(await this.engine.request('doc.inspect')).layers.at(-1)?.id:layerIds.get(above.kind+':'+above.id));placementAnchor=resolveLayer(anchor);if(!Number.isSafeInteger(anchor))throw Error('Restore or reparent the refinement layer before rendering its imported group.');if(incremental)await checkReplayParent(pixel,placementAnchor,placementPosition);await execute('layer.select',{layer:placementAnchor});}const layer=pixel.nativeSmartSource?{layer:await copyRetainedLayer({engine:this.engine,store:this.store,sourceHash,width:opened.width,height:opened.height,profile,depth},pixel.nativeSmartSource,undefined,{smart:true})}:pixel.nativeLayerSource?{layer:await copyRetainedLayer({engine:this.engine,store:this.store,sourceHash,width:opened.width,height:opened.height,profile,depth},pixel.nativeLayerSource)}:await execute('layer.new.layer',{name:pixel.name||'Paint layer',opacity:(pixel.opacity??100)/100});if(!pixel.nativePlacement)await placeOnTop(layer.layer);else await execute('layer.moveTo',{layer:layer.layer,target:placementAnchor,position:placementPosition});await execute('layer.setProps',{layer:layer.layer,name:pixel.name||'Paint layer',opacity:(pixel.opacity??100)/100,...(pixel.blend!==undefined?{blend:photoLayerBlend(pixel.blend)}:{})});if(pixel.id)layerIds.set('pixel:'+pixel.id,layer.layer);if(pixel.maskPresent&&!pixelIsSmart(pixel))await ensureMask(layer.layer);await vectorMaskStage(layer.layer,pixel.vectorMasks,0);let cursor=0,maskCursor=0;for(const [moveIndex,move] of (pixel.moves||[]).entries()){await paintPixels(layer.layer,(pixel.strokes||[]).slice(cursor,move.after));await paintMask(layer.layer,(pixel.mask||[]).slice(maskCursor,move.afterMask??0));if(await generatedSmartAction(layer.layer,'pixel:'+pixel.id,move)){}else if(move.component!==undefined)await this.engine.request('canvas.moveComponent',{layer:resolveLayer(layer.layer),component:componentIndex(move.component),dx:move.dx,dy:move.dy});else if((pixel.nativeSmartSource||pixel.nativeLayerSource||move.after>0||(move.afterMask??0)>0||pixel.vectorMasks?.length)&&(move.settings||move.matrix||move.dx||move.dy))await transformLayer(layer.layer,move,false,['pixel:'+pixel.id,moveIndex]);await vectorMaskStage(layer.layer,pixel.vectorMasks,moveIndex+1);cursor=move.after;maskCursor=move.afterMask??0;}await paintPixels(layer.layer,(pixel.strokes||[]).slice(cursor));await paintMask(layer.layer,(pixel.mask||[]).slice(maskCursor));if(pixel.maskPresent||(pixel.mask?.length||0)>(pixel.moves?.find(move=>move.kind==='convertSmart')?.afterMask??0)){if(pixelIsSmart(pixel))await ensureMask(layer.layer);await execute('layer.layerMask.enabled',{layer:resolveLayer(layer.layer),enabled:pixel.maskEnabled!==false});}await execute('layer.setProps',{layer:resolveLayer(layer.layer),visible:pixel.visible!==false,locked:!!pixel.locked,...(pixel.blend!==undefined?{blend:photoLayerBlend(pixel.blend)}:{})});if(placementKey)placementTops.set(placementKey,resolveLayer(layer.layer));}
   else if(entry.kind==='vector'){
    const vector=entry.layer,operation=nativeVector(vector,{depth,colors:workingColor});
    if(operation.text){Object.assign(operation.params,await this.fonts.style(operation.font));const dpi=number(original.resolution,72,1,9600,'document resolution');operation.params.size=operation.size*72/dpi;operation.params.leading=number(operation.leading*72/dpi,undefined,.01,5000,'text leading in points');}
    const created=await execute(operation.text?'type.create':'shape.create',operation.params);
    if(operation.text)await this.fonts.check(created.layer,operation.font);
    if(vector.nativePlacement){const p=vector.nativePlacement,anchor=p.above.kind==='root'?(await this.engine.request('doc.inspect')).layers.at(-1)?.id:layerIds.get(p.above.kind+':'+p.above.id);if(!Number.isSafeInteger(anchor))throw Error('Restore the generated vector placement anchor.');if(incremental)await checkReplayParent(vector,resolveLayer(anchor),p.position||'above');await execute('layer.moveTo',{layer:created.layer,target:resolveLayer(anchor),position:p.position||'above'});}else await placeOnTop(created.layer);
    if(vector.id)layerIds.set('vector:'+vector.id,created.layer);if(created.warnings?.length)throw Error('Review native type warnings before applying: '+created.warnings.join('; '));
    await execute(operation.text?'type.edit':'shape.edit',{layer:created.layer,transform:operation.transform});
    if(vector.maskPresent&&!vectorIsSmart(vector))await ensureMask(created.layer);await vectorMaskStage(created.layer,vector.vectorMasks,0);
    const linkedPath=vector.type==='path'&&vector.sourcePath;let matrix=operation.transform,projective=null,matrices=[],maskCursor=0,hasWarp=false,hasSmartWarp=false,conversion=null,conversionGeometry=null,smartSupport=null,inverseError=null,sourceGeometry=linkedPath?(await execute('shape.info',{layer:created.layer})).path:null,smartPath=false;
    const puppetSteps=[],geoActions=[],firstPuppet=(vector.transforms||[]).findIndex(a=>a.settings?.transform==='puppet warp'),captureSmart=!!linkedPath&&firstPuppet>=0&&(vector.transforms||[]).some((a,i)=>i>firstPuppet&&a.settings?.transform==='warp');
    const mapGeometry=step=>{const h=step.projective?step.matrix:affineProjective(step);for(const sub of sourceGeometry.subpaths)for(const knot of sub.knots)for(const key of ['anchor','in','out'])if(knot[key]){const p=pointProjective(h,{x:knot[key][0],y:knot[key][1]});knot[key]=[p.x,p.y];}};
    for(const [moveIndex,action]of (vector.transforms||[]).entries()){
     await paintMask(created.layer,(vector.mask||[]).slice(maskCursor,action.afterMask??0));
     if(linkedPath&&action.settings?.transform==='puppet warp'&&!matrix&&!projective&&!hasWarp&&!hasSmartWarp)throw Error('Restore the supported source placement before adding Puppet Warp to this linked path.');
     if(linkedPath&&action.settings?.transform==='puppet warp'&&!smartPath)sourceGeometry=(await execute('shape.info',{layer:created.layer})).path;
     if(await generatedSmartAction(created.layer,'vector:'+vector.id,action)){
      if(linkedPath){if(action.kind!=='convertSmart')throw Error('Keep linked Puppet paths on their original generated contents.');smartPath=true;matrices[moveIndex]={identity:true};}
     }else{
      const step=await transformLayer(created.layer,action,!!linkedPath&&!!(matrix||projective||hasWarp||hasSmartWarp),['vector:'+vector.id,moveIndex],captureSmart);
      if(linkedPath){
       matrices[moveIndex]=step;
       if(step?.puppet){puppetSteps.push({moveIndex,index:step.puppet.index,action});if(step.puppet.source&&!conversion){conversion={placement:step.puppet.source.placement,sourceBounds:step.puppet.source.sourceBounds,index:moveIndex};conversionGeometry=structuredClone(sourceGeometry);}smartPath=true;}
       else if(step?.smartWarp){
        if(!conversion)throw Error('Capture the original native conversion placement before editing its Smart Warp.');
        const binding={vector:vector.id,path:vector.sourcePath,index:moveIndex},frozen=action.smartWarpFrame;
        if(frozen){if(frozen.binding?.vector!==vector.id||frozen.binding?.path!==vector.sourcePath||frozen.binding?.index!==moveIndex)throw Error('Keep this frozen Smart Warp on its original linked source and operation.');smartSupport=smartWarpSourceMatches(frozen,step.smartWarp.state,conversion);}else smartSupport=step.smartWarp.state.sourceBounds;
        const record=frozen||canonicalSmartWarp(step.smartWarp.document,step.smartWarp.state,conversion,action.settings,binding);
        matrices[moveIndex]={smartWarpFrame:record};hasSmartWarp=true;matrix=null;projective=null;
       }
       else if(step?.warpFrame){
        const record={...step.warpFrame,settings:structuredClone(action.settings),binding:{vector:vector.id,path:vector.sourcePath,index:moveIndex}};
        if(action.warpFrame&&(action.warpFrame.binding.vector!==vector.id||action.warpFrame.binding.path!==vector.sourcePath||action.warpFrame.binding.index!==moveIndex))throw Error('Restore this frozen Warp on its original linked source and transform.');
        matrices[moveIndex]={warpFrame:record};geoActions.push(moveIndex);hasWarp=true;matrix=null;projective=null;
        try{warpFrame(record);}catch(error){inverseError||=error.message;}
        sourceGeometry=(await execute('shape.info',{layer:created.layer})).path;
       }
       else if(step){
        geoActions.push(moveIndex);
        if(smartPath&&!captureSmart&&sourceGeometry.subpaths.some(sub=>sub.knots.some(k=>['in','out'].some(key=>k[key]&&(k[key][0]!==k.anchor[0]||k[key][1]!==k.anchor[1]))))&&step.projective)throw Error('Preserve curved Puppet source tangents before adding a later perspective placement.');
        if(!captureSmart||!smartPath)mapGeometry(step);
        if(!hasWarp&&!hasSmartWarp){if(step.projective){projective=composeProjective(step.matrix,projective||affineProjective(matrix));matrix=null;}
        else if(projective)projective=composeProjective(affineProjective(step),projective);else if(matrix)matrix=composeAffine(step,matrix);}
       }else{matrix=null;projective=null;}
      }
     }
     await vectorMaskStage(created.layer,vector.vectorMasks,moveIndex+1);maskCursor=action.afterMask??0;
    }
    await paintMask(created.layer,(vector.mask||[]).slice(maskCursor));
    if(linkedPath){
     if(hasWarp&&!puppetSteps.length)sourceGeometry=(await execute('shape.info',{layer:created.layer})).path;
     let smartPose;
     if(hasSmartWarp){
      const inverse=inverseProjective(conversion.placement),path=structuredClone(conversionGeometry);
      if([0,4,8].some(i=>Math.abs(conversion.placement[i]-1)>1e-8)||[1,3,6,7].some(i=>Math.abs(conversion.placement[i])>1e-8))throw Error('Keep the linked conversion source frame as its exact native origin translation.');
      for(const sub of path.subpaths)for(const knot of sub.knots)for(const key of ['anchor','in','out'])if(knot[key]){const q=pointProjective(inverse,{x:knot[key][0],y:knot[key][1]});knot[key]=[q.x,q.y];}
      const state=await this.engine.request('canvas.smartWarpState',{layer:resolveLayer(created.layer),path});smartWarpFrame(state,smartSupport);sourceGeometry=state.nativePath;delete state.nativePath;
      smartPose={state,conversion,support:smartSupport};matrix=null;projective=null;
     }
     const meshActions=[];let meshBytes=0;
     for(const {moveIndex,index,action}of puppetSteps){
      const captured=await this.engine.request('canvas.puppetMesh',{layer:resolveLayer(created.layer),index}),frozen=action.puppetFrame;
      if(frozen&&(frozen.binding.vector!==vector.id||frozen.binding.path!==vector.sourcePath||frozen.binding.index!==moveIndex||!puppetPlacementMatches(frozen.binding.placement,captured.placement,!!smartPose)))throw Error('Restore this frozen Puppet mesh on its original linked path, action and source placement.');
      await execute('layer.smartFilter.setParams',{layer:resolveLayer(created.layer),index,params:captured.params,replace:true});
      const frame={version:1,params:captured.params,settings:structuredClone(action.settings),binding:{vector:vector.id,path:vector.sourcePath,index:moveIndex,placement:captured.placement}};
      meshBytes+=Buffer.byteLength(JSON.stringify(frame));if(meshBytes>8*1024*1024||workPathMeshBytes+meshBytes>16*1024*1024)throw Error('Keep each linked Puppet pose within eight MiB and all path poses within sixteen MiB.');
      matrices[moveIndex]={puppetFrame:frame};meshActions.push(moveIndex);
      sourceGeometry=nativePathPuppet(puppetMeshFrame(captured.params.mesh),sourceGeometry);
     }
     const pose={matrix,...(projective?{projective}:{}),actions:matrices,...(hasWarp||hasSmartWarp?{baseMatrix:operation.transform,geoActions:hasSmartWarp?geoActions.filter(i=>i<conversion.index):geoActions,nativePath:sourceGeometry}:{}),...(smartPose?{smartWarp:smartPose}:{}),...(inverseError?{inverseError}:{}),...(meshActions.length?{meshActions,nativePath:sourceGeometry}:{})};
     if(!pose.nativePath)pose.nativePath=(await execute('shape.info',{layer:created.layer})).path;
     const bytes=Buffer.byteLength(JSON.stringify(pose));workPathMeshBytes+=bytes;if(bytes>8*1024*1024||workPathMeshBytes>16*1024*1024)throw Error('Keep each linked path pose within eight MiB and the complete retained pose graph within sixteen MiB.');
     workPathTransforms[vector.id]=pose;
     if(!ephemeral)retainedPathGeometry.set(vector.sourcePath,puppetSteps.length||hasWarp?sourceGeometry:(await execute('shape.info',{layer:created.layer})).path);
    }
    if(vector.maskPresent||(vector.mask?.length||0)>(vector.transforms?.find(action=>action.kind==='convertSmart')?.afterMask??0)){if(vectorIsSmart(vector))await ensureMask(created.layer);await execute('layer.layerMask.enabled',{layer:resolveLayer(created.layer),enabled:vector.maskEnabled!==false});}
    await execute('layer.setProps',{layer:resolveLayer(created.layer),opacity:operation.opacity,visible:operation.visible,locked:operation.locked,blend:photoLayerBlend(vector.blend)});
   }
   else if(entry.kind==='adjustment'){const adjustment=entry.layer;if(adjustment.enabled===false&&adjustment.nativeIdentity!==1)return;const operation=nativeAdjustment(adjustment,{color:(value,encoding)=>workingColor(value,depth,encoding)}),layer=await execute(operation.command,operation.params);if(adjustment.nativePlacement){const p=adjustment.nativePlacement,anchor=p.above.kind==='root'?(await this.engine.request('doc.inspect')).layers.at(-1)?.id:layerIds.get(p.above.kind+':'+p.above.id);if(!Number.isSafeInteger(anchor))throw Error('Restore the generated adjustment placement anchor.');if(incremental)await checkReplayParent(adjustment,resolveLayer(anchor),p.position||'above');await execute('layer.moveTo',{layer:layer.layer,target:resolveLayer(anchor),position:p.position||'above'});}else await placeOnTop(layer.layer);await execute('layer.setProps',{layer:layer.layer,blend:photoLayerBlend(adjustment.blend)});unstyleable.add(layer.layer);if(adjustment.id)layerIds.set('adjustment:'+adjustment.id,layer.layer);if(adjustment.nativeMaskSource){await restoreAdjustmentMasks({engine:this.engine,jobs:this.jobs,store:this.store,root:this.root,sourceHash,width:opened.width,height:opened.height},adjustment.nativeMaskSource,layer.layer);if(adjustment.nativeMaskSource.pixel)maskLayers.add(layer.layer);}await vectorMaskStage(layer.layer,adjustment.vectorMasks,0);if(adjustment.maskPresent)await ensureMask(layer.layer);await paintMask(layer.layer,adjustment.mask);if(adjustment.maskPresent||adjustment.mask?.length)await execute('layer.layerMask.enabled',{layer:layer.layer,enabled:adjustment.maskEnabled!==false});await execute('layer.setProps',{layer:layer.layer,visible:adjustment.enabled!==false,locked:adjustment.locked===true});}
   };
   const applyStyle=async operation=>{
    if(operation.enabled===false||operation.label!=='Layer styles')return;
    const target=operation.target||{kind:'base'},key=target.kind==='base'?'base':target.kind+':'+target.id,layer=resolveLayer(layerIds.get(key));
    if(!Number.isSafeInteger(layer))throw Error('Restore the original style target at its chronological source position.');
    if(unstyleable.has(layer))throw Error('Choose drawable pixels, text, shapes or groups before applying a style.');
    const style=nativeStyle(operation,{depth,colors:workingColor,inspectPattern});
    if(style.command==='layer.layerStyle.patternOverlay'||style.command==='layer.layerStyle.stroke'&&style.params.pattern){style.params.pattern=operation.settings?.pattern==='custom'?customPatterns.get(operation.settings.patternSource):(await this.engine.request('canvas.pattern',{name:style.params.pattern||'Checkerboard',depth})).pattern;if(!style.params.pattern)throw Error('Restore the retained custom style pattern before applying it.');}
    if(style.command==='layer.layerStyle.bevelEmboss'&&style.params.texture){style.params.texture=operation.settings?.texture==='custom'?customPatterns.get(operation.settings.patternSource):(await this.engine.request('canvas.pattern',{name:style.params.texture,depth})).pattern;if(!style.params.texture)throw Error('Restore the retained bevel texture before applying it.');}
    await execute(style.command,{...style.params,layer});
   };
   for(const entry of photoLayers(graph))await createGenerated(entry);
   if(program?.styles)for(const operation of graph.operations||[])await applyStyle(operation);

   const channelIndices=new Map(),originalChannels=original.channels?.alpha||[],originalChannelIndices=new Map(originalChannels.map(channel=>[channel.index,channel.index]));let channelsPrepared=false;
   const deleteChannelIndex=async index=>{
    await clearSelection();await execute('channel.delete',{channel:index});
    for(const indices of [channelIndices,originalChannelIndices])for(const [key,value]of indices){if(value===index)indices.delete(key);else if(value>index)indices.set(key,value-1);}
   };
   const channelIndex=id=>{const index=channelIndices.get(id);if(!Number.isSafeInteger(index))throw Error('Restore the live native saved-channel identity before applying its chronological edit.');return index;};
   const paintSavedChannel=async(index,strokes)=>{
    for(const stroke of strokes){await execute('channel.target',{channel:'composite'});const layer=(await this.engine.request('doc.inspect')).activeLayer;if(!await selection(coverageBinding(stroke,'selectionSource'),layer))continue;await execute('channel.target',{channel:index});const operation=nativeAlphaStroke(stroke,{depth,channel:index,brushAssets});await execute('tools.setColors',{foreground:nativeColor(stroke.color||'#243d2d',depth),background:nativeColor('#ffffff',depth)});await execute(operation.command,operation.params);await clearSelection();}await execute('channel.target',{channel:'composite'});
   };
   const transformSavedChannel=async(index,action)=>{await clearSelection();const {command='edit.transform',...params}=transformParams(action,[0,0,opened.width,opened.height]);if(command==='edit.transform.warp')await this.engine.request('canvas.alphaWarp',{...params,channel:index});else if(command==='edit.puppetWarp')await this.engine.request('canvas.alphaPuppet',{...params,rect:[0,0,opened.width,opened.height],channel:index});else await execute(command,{...params,target:{channel:index}});};
   const replaceSavedChannel=async(index,coverage)=>{if(coverage.width!==opened.width||coverage.height!==opened.height)throw Error('Restore saved-channel coverage at the original image dimensions.');const target=(await this.engine.request('doc.inspect')).activeLayer,selected=await selection(coverageBinding(coverage),target);if(selected)await execute('select.saveSelection',{channel:index,operation:'replace'});else await execute('edit.fill',{target:{channel:index},contents:'black',opacity:100,mode:'normal'});await clearSelection();};
   const savedChannelProps=async(index,channel)=>{if(channel.name!==undefined)await execute('channel.rename',{channel:index,name:channel.name});if(channel.spot)await execute('channel.options',{channel:index,indicates:'spot',color:channel.spot.color,solidity:channel.spot.solidity});};
   const replayChannelRecipe=async(index,channel)=>{await clearSelection();let cursor=0;for(const action of validateChannelTransforms(channel)){await paintSavedChannel(index,(channel.strokes||[]).slice(cursor,action.after));await transformSavedChannel(index,action);cursor=action.after;}await paintSavedChannel(index,(channel.strokes||[]).slice(cursor));await execute('channel.target',{channel:'composite'});};
   const rebuildSavedChannel=async channel=>{
    let index=channelIndex(channel.id);await clearSelection();await execute('channel.target',{channel:'composite'});
    if(channel.selection)await replaceSavedChannel(index,channel.selection);
    else{
     if(!imported?.checkpoint||channel.nativeIndex===undefined)throw Error('Restore the immutable original channel source before revising its transforms.');
     const copied=await duplicateOriginalChannel(this.engine,this.jobs,{checkpoint:imported.checkpoint,channel:channel.nativeIndex,destination:document,width:opened.width,height:opened.height,original:originalChannels[channel.nativeIndex]});
     const count=(await this.engine.request('doc.inspect')).channels.alpha.length;if(copied!==count-1)throw Error('Preserve the appended original alpha plane before restoring channel order.');
     await deleteChannelIndex(index);await execute('channel.move',{channel:copied-1,to:index});
     for(const indices of [channelIndices,originalChannelIndices])for(const [key,value]of indices)if(value>=index&&value<copied-1)indices.set(key,value+1);
     channelIndices.set(channel.id,index);originalChannelIndices.set(channel.nativeIndex,index);
    }
    await savedChannelProps(index,channel);await replayChannelRecipe(index,channel);
   };
   const createSavedChannel=async channel=>{
    const imported=channel.nativeIndex!==undefined;let index;
    if(imported){const retained=originalChannels[channel.nativeIndex];if(!retained||!!retained.spot!==!!channel.spot||retained.name!==channel.originalName||!originalChannelIndices.has(channel.nativeIndex))throw Error('Restore the original imported channel identity and alpha or spot type before editing.');index=originalChannelIndices.get(channel.nativeIndex);await execute('channel.rename',{channel:index,name:channel.name});if(channel.selection)await replaceSavedChannel(index,channel.selection);}
    else{
     const names=(await this.engine.request('doc.inspect')).channels.alpha.map(row=>row.name.toLowerCase());if(names.includes(channel.name.toLowerCase()))throw Error('Rename the saved alpha channel to preserve the imported channel with that name.');
     if(channel.selection&&(channel.selection.width!==opened.width||channel.selection.height!==opened.height))throw Error('Restore alpha channel '+channel.name+' at the original image dimensions.');const target=(await this.engine.request('doc.inspect')).activeLayer,selected=await selection(coverageBinding(channel.selection),target),created=selected?await execute('select.saveSelection',{name:channel.name,channel:'new',operation:'new'}):await execute('channel.new',{name:channel.name,fill:'black'});index=created.channel;
    }
    if(!Number.isSafeInteger(index))throw Error('The native alpha channel did not return its retained index.');channelIndices.set(channel.id,index);if(channel.spot&&(!imported||JSON.stringify([channel.spot.color,channel.spot.solidity])!==JSON.stringify([originalChannels[channel.nativeIndex].spot.color,originalChannels[channel.nativeIndex].spot.solidity*100])))await savedChannelProps(index,{spot:channel.spot});
    await replayChannelRecipe(index,channel);
   };
   const prepareChannels=async()=>{if(channelsPrepared)return;channelsPrepared=true;const importedChannels=(graph.channels||[]).filter(channel=>channel.nativeIndex!==undefined);
    for(const channel of importedChannels){const retained=originalChannels[channel.nativeIndex];if(!retained||!!retained.spot!==!!channel.spot||retained.name!==channel.originalName)throw Error('Restore the original imported channel identity and its alpha or spot type before editing.');}
    const finalChannels=originalChannels.flatMap(channel=>{const change=importedChannels.find(item=>item.nativeIndex===channel.index);return change?.deleted?[]:[{index:channel.index,name:change?.name??channel.name}];});for(const channel of importedChannels.filter(channel=>!channel.deleted&&channel.name!==channel.originalName))if(finalChannels.some(other=>other.index!==channel.nativeIndex&&other.name.toLowerCase()===channel.name.toLowerCase()))throw Error('Choose a unique imported alpha channel name; retain the other alpha and spot inks.');
    for(const index of importedChannels.filter(channel=>channel.deleted).map(channel=>channel.nativeIndex).sort((a,b)=>b-a))await deleteChannelIndex(originalChannelIndices.get(index));
    for(const channel of graph.channels||[])if(!channel.deleted)await createSavedChannel(channel);await execute('channel.target',{channel:'composite'});
   };
   const filterTargets=new Map(),timedLensDepths=new Map();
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
   const withLensTarget=async(id,mutate,rootSpace,apply)=>{
    const location=timedLensTargets.get(id);if(!location)throw Error('Restore the original live Lens wrapper before editing its scalar source.');
    const frames=[],origin=[0,0];let failure,result;
    const release=async frame=>{if(frame.closed)return;if(!await this.jobs?.skipNativeCleanup())await closeFileDocument(this.engine,frame.owner,failure);frame.closed=true;this.jobs?.forget(frame.cleanup);};
    try{
     for(const step of location.path){
      const rows=nativeLayers((await this.engine.request('doc.inspect')).layers),row=rows.find(row=>row.id===step.layer);if(row?.kind!=='Smart Object')throw Error('Restore the exact containing Smart Object before editing its Lens contents.');
      await unlockedSmartContents(this.engine,step.layer);const scope=await this.engine.request('canvas.lensScopeInfo',{layer:step.layer});
      if(scope.contentsId!==step.contentsId)throw Error('Preserve the original Lens scope: replacement or independent contents need their own declared filter identities.');
      if(rootSpace){if(!Array.isArray(scope.origin)||scope.origin.length!==2||!scope.origin.every(Number.isSafeInteger))throw Error('Refresh root-channel Lens depth only through exact integer-translated contents; transformed root fields require native projection.');for(let i=0;i<2;i++){origin[i]+=scope.origin[i];if(Math.abs(origin[i])>100000)throw Error('Keep the composed Lens source scope within one hundred thousand pixels.');}}
      const previous=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,previous),frame={owner,closed:false};frame.cleanup=()=>release(frame);frames.push(frame);this.jobs?.track(frame.cleanup,frame.cleanup);
      const opened=await execute('layer.smartObjects.editContents',{layer:step.layer});await confirmFileDocument(this.engine,owner,{index:opened.document,identity:opened.identity});
     }
     const row=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===location.layer);if(row?.kind!=='Smart Object')throw Error('Restore the retained Lens wrapper in its exact declared contents source.');
     await unlockedSmartContents(this.engine,location.layer);result=await apply({layer:location.layer,origin});
     for(const frame of frames.slice().reverse()){if(mutate&&(await execute('layer.smartObjects.saveContents')).updated!==true)throw Error('Confirm the edited Lens contents before saving its parent.');await release(frame);}
    }catch(error){failure=error;}
    const errors=[];for(const frame of frames.reverse())try{await release(frame);}catch(error){errors.push(error);}
    if(errors.length){if(this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;const error=new AggregateError([failure,...errors].filter(Boolean),'Lens contents cleanup needs recovery. Preserve its exact native scope and source.');error.retryCleanup=async()=>{for(const frame of frames)await release(frame);};throw error;}if(failure)throw failure;return result;
   };
   let smartLayer,smartLayerMasked=false;
   const lensDepths=new Map(),lensMasks=new Map(),appliedDepthRefs=new Set();let depthBytes=0;
   const captureScalar=async params=>{const source=await captureEphemeralLensDepth({engine:this.engine,jobs:this.jobs,root:this.root,params});ownedLensDepths.push(source);return source;};
   const admitScalar=source=>{depthBytes+=Math.ceil(source.width*source.height*4/3)*4;if(depthBytes>24*1024*1024)throw Error('Keep embedded Lens Blur depth data below 24 MiB per photo; reduce the depth image or retained depth filters.');};

   const prepareLegacyLens=async()=>{
   for(const operation of (graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Lens blur'&&o.settings?.depth==='channel')){const id=operation.settings.depthChannel,channel=(graph.channels||[]).find(c=>c.id===id&&!c.deleted&&!c.spot),index=channelIndices.get(id);if(!channel||!Number.isSafeInteger(index))throw Error('Restore the selected saved alpha channel before applying Lens Blur.');if(!lensDepths.has(id))lensDepths.set(id,await captureScalar({channel:index}));const snapshot=lensDepths.get(id);admitScalar(snapshot);}
   for(const operation of (graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Lens blur'&&o.settings?.depth==='layerMask')){const t=operation.target;if(!t)throw Error('Choose one retained layer with a pixel mask for Lens Blur depth.');const key=t.kind==='base'?'base':t.kind+':'+t.id,location=filterTargets.get(key);if(!location)throw Error('Restore the Lens Blur mask target.');if(!lensMasks.has(key))lensMasks.set(key,await captureScalar({layer:location.layer}));const snapshot=lensMasks.get(key);admitScalar(snapshot);}
   };
   const lensSnapshot=operation=>timedLensDepths.has(operation.id)?timedLensDepths.get(operation.id):operation.settings?.depth==='layerMask'?lensMasks.get(operation.target?.kind==='base'?'base':operation.target?.kind+':'+operation.target?.id):lensDepths.get(operation.settings?.depthChannel);
   const createFilter=async(operation,filter,layer,origin=[0,0])=>{const source=lensSnapshot(operation);return source?source.create({layer,params:filter.params,origin}):execute(filter.command,filter.params);};
   const applyFilter=async(operation,{prepared=false}={})=>{
    if(operation.enabled===false||operation.label==='Image color and depth'||operation.label==='Layer styles'||operation.label==='Image size and resampling')return;if(operation.tool==='gradient'&&operation.label==='Gradient'){const gradient=nativeGradient(operation,{depth,colors:workingColor}),layer=await execute('layer.new.layer',{name:operation.label||'Gradient',opacity:gradient.opacity});gradientLayers.add(layer.layer);await placeOnTop(layer.layer);if(!await selection(coverageBinding(operation.selection),layer.layer))return;await execute(gradient.command,gradient.params);await clearSelection();smartLayer=null;smartLayerMasked=false;return;}const filter=nativeFilter(operation,{depth,colors:workingColor,mapDocument:mapDocuments.get(operation.settings?.mapSource),});
    if(prepared){
     const layer=resolveLayer(layerIds.get(operation.target.kind==='base'?'base':operation.target.kind+':'+operation.target.id)),row=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===layer);
     if(row?.kind!=='Smart Object')throw Error('Restore the explicit Smart filter wrapper before applying its original operation.');
     await execute('layer.select',{layer});
     if(await selection(operation.settings?.useSelection?coverageBinding(operation.selection):null,layer)){await createFilter(operation,filter,layer);await execute('layer.smartFilter.blendingOptions',{layer,opacity:filter.opacity});}await clearSelection();return;
    }
    if(operation.target){
     const t=operation.target,key=t.kind==='base'?'base':t.kind+':'+t.id,location=filterTargets.get(key);if(!location)throw Error('Restore the filter target layer before applying its effects.');
     await insideFilterTarget(location,async({scope,origin})=>{
      const layer=location.layer,current=nativeLayers((await this.engine.request('doc.inspect')).layers).find(item=>item.id===layer);
      if(!current)throw Error('Restore the retained filter target inside its native contents.');
      if(current.kind==='Adjustment')throw Error('Choose a drawable target layer for this smart filter; adjustment layers modify the layers beneath them.');
      const state=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer);if(state?.pixelsLocked)throw Error('Unlock '+current.name+' before applying a layer filter.');
      const selected=new Set(nativeLayers([current]).map(item=>item.id));await clearSelection();await execute('layer.setProps',{layer,visible:true,opacity:1,blend:state?.blend==='passThrough'?'passThrough':'normal'});await execute('layer.select',{layer});await execute('layer.groupLayers',{layer,name:current.name});
      const filtered=(await execute('layer.smartObjects.convertToSmartObject')).layer;await retainFilterContainer(filtered,scope,selected,layer);if(!scope.length)remapped.set(layer,filtered);
      if(operation.settings?.useSelection&&!coverageBinding(operation.selection))throw Error('Save a selection before applying a selection-masked smart filter.');
      const coverage=operation.settings?.useSelection?coverageBinding(operation.selection):null;
      if(await selection(coverage,filtered,origin)){const scopedFilter=nativeFilter(operation,{depth,colors:workingColor,origin,mapDocument:mapDocuments.get(operation.settings?.mapSource),});await createFilter(operation,scopedFilter,filtered,origin);await execute('layer.smartFilter.blendingOptions',{layer:filtered,opacity:filter.opacity});}await clearSelection();await execute('layer.setProps',{layer:filtered,visible:current.visible!==false,opacity:current.opacity,blend:state?.blend==='passThrough'?'normal':state?.blend??'normal'});
     });
     smartLayer=null;smartLayerMasked=false;return;
    }
    if(!smartLayer){await execute('select.allLayers');await execute('layer.groupLayers',{name:'Editable filter source'});smartLayer=(await execute('layer.smartObjects.convertToSmartObject')).layer;await retainFilterContainer(smartLayer);}
    else if(operation.settings?.useSelection||smartLayerMasked){await execute('layer.groupLayers',{layer:smartLayer,name:'Editable masked filter source'});smartLayer=(await execute('layer.smartObjects.convertToSmartObject')).layer;await retainFilterContainer(smartLayer);}
    if(!await selection(operation.settings?.useSelection?coverageBinding(operation.selection):null,smartLayer))return;
    if(operation.settings?.useSelection&&!coverageBinding(operation.selection))throw Error('Save a selection before applying a selection-masked smart filter.');
    await createFilter(operation,filter,smartLayer);smartLayerMasked=!!operation.settings?.useSelection;await execute('layer.smartFilter.blendingOptions',{layer:smartLayer,opacity:filter.opacity});await clearSelection();
   };

   const replayTarget=target=>{const id=layerIds.get(target.kind+':'+target.id);if(!Number.isSafeInteger(id))throw Error('Restore the chronological generated layer before applying this event.');return resolveLayer(id);};
   const placeGenerated=async target=>{const id=replayTarget(target),tree=nativeLayers((await this.engine.request('doc.inspect')).layers),states=await this.engine.request('canvas.layerStates');for(let row=tree.find(row=>row.id===id);row;row=tree.find(parent=>parent.id===row.parent))if(states.find(state=>state.id===row.id)?.locked)throw Error('Unlock '+row.name+' before arranging its Photo layer.');const pixel=graph[{pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'}[target.kind]]?.find(row=>row.id===target.id);if(pixel?.nativePlacement){const anchor={...pixel.nativePlacement.above,...(pixel.nativePlacement.position?{position:pixel.nativePlacement.position}:{})},key=photoPlacementKey(anchor),previous=undefined,reference=previous??(anchor.kind==='root'?(await this.engine.request('doc.inspect')).layers.at(-1)?.id:layerIds.get(anchor.kind+':'+anchor.id));if(!Number.isSafeInteger(reference))throw Error('Restore the chronological placement anchor.');await checkReplayParent(pixel,resolveLayer(reference),anchor.position||'above');if(resolveLayer(reference)!==id)await execute('layer.moveTo',{layer:id,target:resolveLayer(reference),position:previous?'above':anchor.position||'above'});placementTops.set(key,id);}else await placeOnTop(id);};
   const applyReplayProps=async(id,value,percent)=>{
    const {maskPresent,maskEnabled,maskLinked,baseVisible,enabled,...patch}=value;if(enabled!==undefined)patch.visible=enabled;if(baseVisible!==undefined)patch.visible=baseVisible;if(patch.blend!==undefined)photoLayerBlend(patch.blend,{group:nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===id)?.kind==='Group'});if(Object.keys(patch).length)await execute('layer.setProps',{layer:id,...patch,...(percent&&patch.opacity!==undefined?{opacity:patch.opacity/100}:{})});
    if(maskPresent!==undefined||maskEnabled!==undefined||maskLinked!==undefined){if(maskPresent)await ensureMask(id);let item=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===id);if(maskPresent===false&&item?.hasMask){await execute('layer.layerMask.delete',{layer:id});maskLayers.delete(id);item={...item,hasMask:false};}if(item?.hasMask){if(maskEnabled!==undefined)await execute('layer.layerMask.enabled',{layer:id,enabled:maskEnabled});if(maskLinked!==undefined)await execute('layer.layerMask.linked',{layer:id,linked:maskLinked});}}
   };
   if(program){
    for(const operation of graph.operations||[])if(operation.label==='Gradient')await applyFilter(operation);
    if(program.filters||program.channels)await prepareChannels();
    for(const step of program.steps){
     const maskWasEnabled=graph.maskEnabled!==false;graph=step.after;const {event,value}=step,target=event.target;
     if(['baseMaskCreate','baseMaskRevision','baseMaskReset'].includes(event.kind)){const enabled=value.mask.maskEnabled!==false;if(enabled!==maskWasEnabled)await applyReplayProps(resolveLayer(layerIds.get('base')),{maskEnabled:enabled},false);}
     else if(['globalOperationCreate','globalOperationRevision','globalOperationDelete','rootPaintClear','rootMaskClear'].includes(event.kind)){}
     else if(event.kind==='gradientCreate')await applyFilter(value.operation);
     else if(event.kind==='gradientRevision'||event.kind==='gradientDelete'){}
     else if(event.kind==='channelCreate')await createSavedChannel(value.channel);
     else if(event.kind==='channelDelete'){await deleteChannelIndex(channelIndex(target.id));await execute('channel.target',{channel:'composite'});}
     else if(event.kind==='channelReplace'){await replaceSavedChannel(channelIndex(target.id),value.selection);await execute('channel.target',{channel:'composite'});}
     else if(event.kind==='channelProps'){await savedChannelProps(channelIndex(target.id),value);await execute('channel.target',{channel:'composite'});}
     else if(event.kind==='channelPaint'){await paintSavedChannel(channelIndex(target.id),[value.stroke]);await execute('channel.target',{channel:'composite'});}
     else if(event.kind==='channelTransform'){await transformSavedChannel(channelIndex(target.id),value.action);await execute('channel.target',{channel:'composite'});}
     else if(event.kind==='channelTransformEdit'||event.kind==='channelTransformsReset')await rebuildSavedChannel(graph.channels.find(channel=>channel.id===target.id));
     else if(event.kind==='filterDepthSource'){
      const operation=value.operation,ref=operation.nativeDepthSource,filter=nativeFilter(operation,{depth,colors:workingColor});
      await withLensTarget(operation.id,true,ref?.source.kind==='channel',async({layer,origin})=>{
       const row=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===layer),filters=row.smartFilters||[],create=filters.length===0;
       if(create&&operation.enabled===false)return;
       if(create){
        if(!ref)throw Error('Capture external scalar depth before first enabling an empty Lens wrapper.');
        if(operation.settings?.useSelection&&!coverageBinding(operation.selection))throw Error('Save a selection before first enabling a selection-masked Lens.');
        await execute('layer.select',{layer});if(!await selection(operation.settings?.useSelection?coverageBinding(operation.selection):null,layer,origin)){await clearSelection();return;}
       }else if(filters.length!==1||filters[0].command!=='filter.blur.lensBlur')throw Error('Keep the declared Lens wrapper empty or bound to its one original Lens filter.');
       if(ref){const depthKey=operation.id+':'+ref.id;if(!appliedDepthRefs.has(depthKey)){depthBytes+=Math.ceil(ref.width*ref.height*4/3)*4;if(depthBytes>24*1024*1024)throw Error('Keep chronological Lens depth below 24 MiB per photo.');appliedDepthRefs.add(depthKey);}await applyLensDepthSource({engine:this.engine,jobs:this.jobs,root:this.root,reference:ref,record:lensRecords.get(ref.id),layer,params:filter.params,origin:ref.source.kind==='channel'?origin:[0,0],create});}else await this.engine.request('canvas.updateLensDepth',{layer,index:0,params:filter.params});
       await execute('layer.smartFilter.blendingOptions',{layer,index:0,opacity:filter.opacity});await execute('layer.smartFilter.setVisible',{layer,index:0,visible:operation.enabled!==false});if(create)await clearSelection();
      });
     }
     else if(event.kind==='filterCreate'){
      const {operation,preparation}=value;
      if(preparation.retainedCopy){
       const copy=preparation.retainedCopy,record=copiedFilterRecords.get(copy.event),layer=resolveLayer(layerIds.get('native:'+operation.target.id)),row=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===layer);
       if(row?.kind!=='Smart Object'||filterStateHash(filterState(row))!==record.copyMetadata.members.find(member=>member.key===copy.member).smartFilterHash)throw Error('Restore the exact captured copied filter state before adopting its independent operation.');
       const state=filterState(row);if(state.filters.length>1)throw Error('Restore one copied native filter per declared source wrapper.');
       const capturedSelection=copiedFilterSelections.get(event.id),maskChanged=!!operation.settings?.useSelection!==capturedSelection;if(maskChanged&&(state.filters.length!==1||copy.index!==0))throw Error('Toggle only one captured masked filter; preserve shared or missing native filter masks.');
       const original=state.filters[0];
       if(!original){if(operation.enabled!==false)await applyFilter(operation,{prepared:true});}
       else{
        const mapDocument=mapDocuments.get(operation.settings?.mapSource);if(operation.label==='Displace'&&!Number.isSafeInteger(mapDocument))throw Error('Restore the owned embedded displacement-map document before editing this copied filter.');
        const scalarLens=operation.label==='Lens blur'&&['channel','layerMask'].includes(operation.settings?.depth),filter=nativeFilter(operation,{depth,colors:workingColor,mapDocument,...(!scalarLens?{depthSnapshot:original.params.__canvasLensDepth}:{})});
        if(filter.command!==original.command)throw Error('Preserve the captured copied native filter command identity.');
        if(scalarLens)await this.engine.request('canvas.updateLensDepth',{layer,index:copy.index,params:filter.params});else await execute('layer.smartFilter.setParams',{layer,index:copy.index,params:filter.params,replace:true});
        await execute('layer.smartFilter.blendingOptions',{layer,index:copy.index,opacity:filter.opacity});await execute('layer.smartFilter.setVisible',{layer,index:copy.index,visible:operation.enabled!==false});
        if(capturedSelection){await execute('layer.select',{layer});await execute('layer.smartFilter.disableFilterMask',{layer,enabled:operation.settings?.useSelection===true});}
       }
       if(operation.label==='Lens blur')timedLensTargets.set(operation.id,{layer,path:[]});placementTops.clear();paintTargets.clear();continue;
      }
      const generated=preparation.generated,sourceKey=generated?generated.target.kind+':'+generated.target.id:preparation.group.kind==='groupSources'?'base':'native:'+preparation.group.layer;
      if(operation.enabled!==false&&operation.label==='Lens blur'){
       let snapshot;if(operation.settings?.depth==='layerMask'){const layer=resolveLayer(layerIds.get(sourceKey));if(!Number.isSafeInteger(layer))throw Error('Restore the original Lens mask target before converting its filter wrapper.');snapshot=await captureScalar({layer});}
       else if(operation.settings?.depth==='channel'){const channel=channelIndices.get(operation.settings.depthChannel),row=(graph.channels||[]).find(channel=>channel.id===operation.settings.depthChannel&&!channel.deleted&&!channel.spot);if(!row||!Number.isSafeInteger(channel))throw Error('Restore the retained alpha channel before applying chronological Lens Blur.');snapshot=await captureScalar({channel});}
       if(snapshot){admitScalar(snapshot);timedLensDepths.set(operation.id,snapshot);}
      }
      if(generated){
       const layer=resolveLayer(layerIds.get(sourceKey)),tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(row=>row.id===layer),states=await this.engine.request('canvas.layerStates'),state=states.find(row=>row.id===layer),parent=generated.parent===null?null:resolveLayer(layerIds.get('native:'+generated.parent));
       if(!source||source.kind==='Adjustment'||source.parent!==parent||!state)throw Error('Restore the generated filter source and its exact recorded native parent.');
       for(let row=source;row;row=tree.find(item=>item.id===row.parent))if(states.find(item=>item.id===row.id)?.locked)throw Error('Unlock '+row.name+' before filtering its generated source.');if(state.pixelsLocked)throw Error('Unlock '+source.name+' pixels before filtering it.');
       await clearSelection();await execute('layer.setProps',{layer,visible:true,opacity:1,blend:'normal'});
       const group=(await execute('layer.groupLayers',{layer,name:source.name,mode:'normal'})).layer,groupRow=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===group);
       if(groupRow?.kind!=='Group'||groupRow.parent!==parent||groupRow.children?.length!==1||groupRow.children[0].id!==layer)throw Error('Restore the exact generated filter source subtree before conversion.');
       const lensMembers=collectLensScopes(new Set(nativeLayers([groupRow]).map(row=>row.id))),smart=(await execute('layer.smartObjects.convertToSmartObject',{layer:group})).layer,after=nativeLayers((await this.engine.request('doc.inspect')).layers),wrapper=after.find(row=>row.id===smart);
       if(wrapper?.kind!=='Smart Object'||wrapper.parent!==parent||after.some(row=>row.id===layer||row.id===group))throw Error('Restore the generated Smart filter wrapper and its retained source.');
       await bindLensScopes(lensMembers,smart);
       await execute('layer.setProps',{layer:smart,name:source.name,visible:source.visible!==false,opacity:source.opacity,blend:state.blend??'normal'});remapped.set(layer,smart);layerIds.set(sourceKey,smart);maskLayers.delete(layer);
      }else{
      if(preparation.group.appearance){
       const layer=resolveLayer(layerIds.get('native:'+preparation.group.layer)),tree=nativeLayers((await this.engine.request('doc.inspect')).layers),source=tree.find(row=>row.id===layer),states=await this.engine.request('canvas.layerStates'),state=states.find(row=>row.id===layer),appearance=preparation.group.appearance;
       if(!source||source.visible!==appearance.visible||Math.abs(source.opacity-appearance.opacity)>1e-6||(state?.blend==='passThrough'?'normal':state?.blend)!==appearance.blend)throw Error('Restore the exact native filter source appearance before grouping it.');
       for(const member of nativeLayers([source]))for(let row=member;row;row=tree.find(item=>item.id===row.parent))if(states.find(item=>item.id===row.id)?.locked)throw Error('Unlock '+row.name+' before isolating its filter source.');if(state?.pixelsLocked)throw Error('Unlock '+source.name+' pixels before filtering it.');
       await execute('layer.setProps',{layer,visible:true,opacity:1,blend:state.blend==='passThrough'?'passThrough':'normal'});
      }
      await applyNativeAction(preparation.group);
      // This explicit filter source is isolated before Smart conversion; its original subtree stays embedded.
      await execute('layer.setProps',{layer:resolveLayer(layerIds.get('native:'+preparation.group.id)),blend:'normal'});
      const conversion=preparation.convert,target=resolveLayer(layerIds.get('native:'+preparation.group.id)),root=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===target),ids=new Set(nativeLayers(root?[root]:[]).map(row=>row.id)),members=[...layerIds].filter(([key,id])=>/^(pixel|vector|adjustment):/.test(key)&&ids.has(resolveLayer(id))).map(([key])=>key).sort();
      if(JSON.stringify(members)!==JSON.stringify(conversion.consumed.map(target=>target.kind+':'+target.id).sort()))throw Error('Retain exactly the generated descendants consumed by the filter source wrapper.');
      activeReplayEvent=conversion;activeReplayEventIndex=Number(event.id.slice(1))-1;try{await applyNativeAction(conversion.action);}finally{activeReplayEvent=null;activeReplayEventIndex=null;}
      }
      if(!generated&&preparation.group.appearance)await execute('layer.setProps',{layer:resolveLayer(layerIds.get('native:'+preparation.group.id)),...preparation.group.appearance});
      if(!generated&&preparation.group.kind==='groupSources'&&!preparation.group.all)await execute('layer.setProps',{layer:resolveLayer(layerIds.get('native:'+preparation.group.id)),visible:preparation.group.sourceVisible});
      await applyFilter(operation,{prepared:true});
      if(generated?.target.kind==='vector'){const vector=graph.vectorLayers.find(layer=>layer.id===generated.target.id);if(vector?.sourcePath){const pose=workPathTransforms[vector.id],index=vector.transforms.findIndex(action=>action.kind==='filterWrapper'&&action.operationId===operation.id);if(!pose||index<0)throw Error('Restore the exact linked path pose before retaining its filter wrapper.');pose.actions[index]={identity:true};}}if(operation.label==='Lens blur')timedLensTargets.set(operation.id,{layer:resolveLayer(layerIds.get(operation.target.kind==='base'?'base':operation.target.kind+':'+operation.target.id)),path:[]});timedLensDepths.delete(operation.id);placementTops.clear();paintTargets.clear();
     }
     else if(event.kind==='filterRevision'||event.kind==='filterDelete'){}
     else if(event.kind==='styleCreate')await applyStyle(value.operation);
     else if(event.kind==='styleRevision'||event.kind==='styleDelete'){}
     else if(event.kind==='native'){
      if(['convertSmart','delete'].includes(value.action.kind)){const target=resolveLayer(value.action.layer==='base'?baseLayer:value.action.layer),root=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===target),ids=new Set(nativeLayers(root?[root]:[]).map(row=>row.id)),members=[...layerIds].filter(([key,id])=>/^(pixel|vector|adjustment):/.test(key)&&ids.has(resolveLayer(id))).map(([key])=>key).sort(),consumed=(value.consumed||[]).map(target=>target.kind+':'+target.id).sort();if(JSON.stringify(members)!==JSON.stringify(consumed))throw Error('Retain exactly the generated descendants consumed by this chronological structural action.');}
      activeReplayEvent=value;activeReplayEventIndex=Number(event.id.slice(1))-1;try{if(!program.suppressedRootEvents.has(event.id))await applyNativeAction(value.action);}finally{activeReplayEvent=null;activeReplayEventIndex=null;}placementTops.clear();paintTargets.clear();
     }
     else if(event.kind==='create'||event.kind==='adjustmentCreate'||event.kind==='adjustmentMaskCopy')await createGenerated({kind:target.kind,layer:value.layer,key:target.kind+':'+target.id},true);
     else if(event.kind==='adjustmentActivate'){const key='adjustment:'+target.id;if(!layerIds.has(key))await createGenerated({kind:'adjustment',layer:graph.adjustments.find(layer=>layer.id===target.id),key},true);}
     else if(event.kind==='adjustmentRevision'){}
     else if(event.kind==='delete'){if(target.kind==='adjustment'&&!layerIds.has('adjustment:'+target.id))continue;const id=replayTarget(target);await execute('layer.delete',{layer:id});for(const [key,value]of layerIds)if(resolveLayer(value)===id)layerIds.delete(key);maskLayers.delete(id);placementTops.clear();}
     else if(event.kind==='paint')await paintPixels(replayTarget(target),[value]);
     else if(event.kind==='mask'){
      const id=replayTarget(target),hidden=target.kind==='adjustment'&&graph.adjustments.find(layer=>layer.id===target.id)?.enabled===false;
      if(!hidden)await paintMask(id,[value]);else{if((await this.engine.request('canvas.layerStates')).find(layer=>layer.id===id)?.locked)throw Error('Unlock the adjustment before painting its mask.');await execute('layer.setProps',{layer:id,visible:true});let primary;try{await paintMask(id,[value]);}catch(error){primary=error;throw error;}finally{try{await execute('layer.setProps',{layer:id,visible:false});}catch(error){throw new AggregateError([primary,error].filter(Boolean),'Adjustment mask painting could not restore its disabled visibility.');}}}
     }
     else if(event.kind==='vectorMask')await applyVectorMask(replayTarget(target),value.mask);
     else if(event.kind==='transform'){paintTargets.clear();const id=replayTarget(target);if(!await generatedSmartAction(id,target.kind+':'+target.id,value)){if(value.component!==undefined)await this.engine.request('canvas.moveComponent',{layer:id,component:componentIndex(value.component),dx:value.dx,dy:value.dy});else{const vector=target.kind==='vector',row=graph[vector?'vectorLayers':'pixelLayers'].find(row=>row.id===target.id);const index=(row[vector?'transforms':'moves']||[]).length-1,linked=vector&&row.sourcePath,step=await transformLayer(id,value,!!linked,[target.kind+':'+target.id,index]);if(linked){const pose=workPathTransforms[row.id];advanceLinkedAffine(pose,index,step,pose.nativePath);retainedPathGeometry.set(row.sourcePath,pose.nativePath);}}}}
     // Source parameters were already overlaid at their validated original creation event.
     else if(event.kind==='pathDetach'){
      const pose=workPathTransforms[target.id];if(!pose?.nativePath||value.nativePath&&!isDeepStrictEqual(JSON.parse(JSON.stringify(value.nativePath)),JSON.parse(JSON.stringify(pose.nativePath))))throw Error('Restore the exact current native path geometry before detaching its Smart conversion.');
      if(value.nativePath)retainedPathGeometry.set(value.path,structuredClone(value.nativePath));else{const remaining=(graph.vectorLayers||[]).filter(row=>row.sourcePath===value.path).map(row=>workPathTransforms[row.id]?.nativePath).map(path=>path&&JSON.parse(JSON.stringify(path)));if(!remaining.length||remaining.some(path=>!path||!isDeepStrictEqual(path,remaining[0])))throw Error('Keep one exact remaining saved-path frame before converting this shared linked source.');retainedPathGeometry.set(value.path,structuredClone(remaining[0]));}delete workPathTransforms[target.id];
     }
     else if(event.kind==='pathProps'){if(Object.hasOwn(value.patch,'points')||Object.hasOwn(value.patch,'nativePath'))retainedPathGeometry.delete(value.id);}
     else if(event.kind==='sourceRevision'||event.kind==='pathSourceRevision'||event.kind==='pathCreate'){}
     else if(event.kind==='pathDelete'){for(const id of value.detach)delete workPathTransforms[id];retainedPathGeometry.delete(value.id);}
     else if(event.kind==='props')await applyReplayProps(replayTarget(target),value,true);
     else if(event.kind==='nativeProps'){const id=target.kind==='base'?baseLayer:layerIds.get('native:'+target.id);if(!Number.isSafeInteger(id))throw Error('Restore the native chronological appearance target.');await applyReplayProps(resolveLayer(id),value,false);}
     else if(event.kind==='place'){placementTops.clear();await placeGenerated(target);}
     else if(event.kind==='order'){placementTops.clear();const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),previous=new Map();for(const entry of photoLayers(graph)){const id=replayTarget({kind:entry.kind,id:entry.layer.id}),parent=tree.find(row=>row.id===id)?.parent??null,anchor=previous.get(parent);if(anchor!==undefined)await execute('layer.moveTo',{layer:id,target:anchor,position:'above'});previous.set(parent,id);}}
    }
    const poseSizes=Object.values(workPathTransforms).map(pose=>Buffer.byteLength(JSON.stringify(pose)));if(poseSizes.some(bytes=>bytes>8*1024*1024)||poseSizes.reduce((a,b)=>a+b,0)>16*1024*1024)throw Error('Keep each chronological path pose within eight MiB and all poses within sixteen MiB.');
    graph=requestedGraph;
    if(inspecting)return await inspectRetained();
   }

   await prepareChannels();
   const saveSource=async(kind,name,extra={},map=layerIds,rawMap=false)=>{await clearSelection();const snapshotId=randomUUID(),checkpoint=path.join(this.root,'history',snapshotId+'.pcraft');capturedSource={id:snapshotId,checkpoint};this.jobs?.track('history:'+snapshotId,async()=>{await recoverHistoryReads(this.historyReads);await this.store.remove('history',snapshotId);await fs.rm(checkpoint,{force:true});});await fs.mkdir(path.dirname(checkpoint),{recursive:true,mode:0o700});const saved=await (this.jobs?withGeneratedSources({root:this.root,engine:this.engine,jobs:this.jobs},()=>this.engine.request('doc.save',{path:checkpoint,format:'pcraft'})):this.engine.request('doc.save',{path:checkpoint,format:'pcraft'}));if(saved.warnings?.length)throw Error('The native history checkpoint reported warnings: '+saved.warnings.join('; '));const result={id:snapshotId,name,createdAt:new Date().toISOString(),width:opened.width,height:opened.height,depth};await this.store.write('history',snapshotId,{schema:1,kind,...result,...extra,sourceHash,checkpoint,layers:Object.fromEntries([...map].map(([key,id])=>[key,rawMap?id:resolveLayer(id)]))});return result;};
   let samplingKey,samplingCrop,samplingLayers;
   if(samplingCapture){const t=samplingCapture.target;samplingKey=t.kind==='base'?'base':t.kind+':'+t.id;const id=await paintTarget(layerIds.get(samplingKey));samplingLayers=new Map(layerIds);samplingLayers.set(samplingKey,id);const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(l=>l.id===id);if(!layer||!['Pixel','Background'].includes(layer.kind))throw Error('Select a retained pixel layer before preparing retouch.');if((await this.engine.request('canvas.layerStates')).find(l=>l.id===id)?.pixelsLocked)throw Error('Unlock the selected pixel layer before preparing retouch.');samplingCrop=graph.crop?['x','y','w','h'].map(key=>Math.round(graph.crop[key])):null;}
   if(historyCapture){const historyLayers=new Map(layerIds),tree=nativeLayers((await this.engine.request('doc.inspect')).layers);for(const [key,layer]of layerIds){if(key!=='base'&&!key.startsWith('pixel:')&&!key.startsWith('native:'))continue;const id=resolveLayer(layer),kind=tree.find(item=>item.id===id)?.kind;if(paintTargets.has(id)||kind==='Smart Object')historyLayers.set(key,await paintTarget(id));}const maskIds=new Set(nativeLayers((await this.engine.request('doc.inspect')).layers).filter(layer=>layer.hasMask).map(layer=>layer.id)),maskLayers=Object.fromEntries([...layerIds].map(([key,id])=>[key,resolveLayer(id)]).filter(([,id])=>maskIds.has(id))),captured=await saveSource('history',historyCapture,{maskLayers},historyLayers),record=await this.store.read('history',captured.id);this.historyReads||=new Set();const verified=await readHistoryCheckpoint({root:this.root,store:this.store,id:captured.id,jobs:this.jobs,pending:this.historyReads},record.checkpoint);await this.store.write('history',captured.id,{...record,maskCheckpointHash:verified.sourceHash});return captured;}
   if(!program?.styles)for(const operation of graph.operations||[])await applyStyle(operation);
   if(samplingCapture&&samplingCapture.sample!=='all layers')return await saveSource('retouch','Retouch source',{scope:samplingCapture.sample,targetKey:samplingKey,crop:samplingCrop},samplingLayers);
   const vectorMasks={},hasVectorMasks=nativeLayers(original.layers).some(layer=>layer.hasVectorMask)||(graph.nativeEdits||[]).some(action=>action.kind==='vectorMask')||[...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[])].some(layer=>layer.vectorMasks?.length||layer.nativeLayerSource||layer.nativeSmartSource);
   if(hasVectorMasks){const tree=nativeLayers((await this.engine.request('doc.inspect')).layers),inspected=new Map();for(const [key,id]of layerIds){const layer=resolveLayer(id),state=tree.find(item=>item.id===layer);if(!state)throw Error('Restore the retained layer before inspecting its vector mask.');if(state.hasVectorMask){if(!inspected.has(layer)){const info=await execute('layer.vectorMask.info',{layer});if(!info.path||info.shape)throw Error('The native vector mask inventory did not match its path. Preserve the graph and retry.');inspected.set(layer,info);}vectorMasks[key]=inspected.get(layer);}}}
   const nativeBounds=await this.engine.request('canvas.layerStates'),layerBounds=Object.fromEntries([...layerIds].map(([key,id])=>[key,nativeBounds.find(state=>state.id===resolveLayer(id))?.bounds])),layerFillKinds=Object.fromEntries([...layerIds].map(([key,id])=>[key,nativeBounds.find(state=>state.id===id)?.fillKind])),layerMasks=Object.fromEntries([...layerIds].map(([key,id])=>[key,nativeBounds.find(state=>state.id===resolveLayer(id))?.mask]));
   const retainPreparedCoverage=async crop=>{
    if(graph.crop){const selected=(await this.engine.request('doc.inspect')).hasSelection,name='Canvas scoped coverage '+randomUUID();if(selected)await execute('select.saveSelection',{name,channel:'new',operation:'new'});await execute('image.crop',{x:-crop.x,y:-crop.y,width:opened.width,height:opened.height,deleteCroppedPixels:false});if(selected){await execute('select.loadSelection',{channel:name});await execute('channel.delete',{channel:name});}}
    return this.retainCoverageResult(coverageContext);
   };
   const prepareSmart=async()=>{
    if(opened.width*opened.height>16_000_000)throw Error('Use smart selection coverage up to 16 megapixels. The original remains retained.');
    const crop=graph.crop?{x:Math.round(graph.crop.x),y:Math.round(graph.crop.y),w:Math.round(graph.crop.w),h:Math.round(graph.crop.h)}:{x:0,y:0,w:opened.width,h:opened.height};
    if(crop.x+crop.w>opened.width||crop.y+crop.h>opened.height)throw Error('Keep the smart selection crop inside the retained original bounds.');
    await clearSelection();let prior,priorChannel;
    if(smart.existingCoverageSource){const loaded=await this.coverage.load(smart.existingCoverageSource,coverageContext);priorChannel='Canvas smart prior '+randomUUID();if(loaded.selected)await execute('select.saveSelection',{name:priorChannel,channel:'new',operation:'new'});else{await execute('channel.new',{name:priorChannel,fill:'black'});await execute('channel.target',{channel:'composite'});}await clearSelection();}
    else if(smart.existingSource){prior=await placeMask(smart.existingSource);await execute('layer.setProps',{layer:prior,visible:false});}
    const hasPrior=prior!==undefined||priorChannel!==undefined,loadPrior=(operation='replace')=>execute('select.loadSelection',{...(priorChannel?{channel:priorChannel}:{channel:'transparency',layer:prior}),operation});
    const t=smart.target||{},key=t.kind==='base'?'base':['pixel','native','vector'].includes(t.kind)?t.kind+':'+t.id:null,target=resolveLayer(layerIds.get(key));
    if(smart.kind==='type'){const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(layer=>layer.id===target);if(layer?.kind!=='Type')throw Error('Choose an editable native text layer for Type Mask; retain rasterized or grouped content.');}
    if(!smart.sampleAll){const layer=nativeLayers((await this.engine.request('doc.inspect')).layers).find(layer=>layer.id===target);if(!layer||!['Pixel','Background'].includes(layer.kind))throw Error('Select a retained pixel layer, or enable Sample all layers before smart selection.');await execute('layer.select',{layer:target});}
    if(graph.crop)await execute('image.crop',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,deleteCroppedPixels:false});
    const points=smart.points.map(([x,y])=>[x-crop.x,y-crop.y]),params={...smart.params,mode:'replace',sampleAllLayers:smart.sampleAll};
    if(smart.kind==='type')params.layer=target;
    if(smart.kind==='range'){if(smart.params.color)params.color=workingColor(smart.params.color,depth).slice(0,3);if(points.length)params.points=points;params.mode=smart.mode;}
    if(smart.kind==='object'){if(points.length===1)params.point=points[0];else{const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);params.rect=[Math.min(...xs),Math.min(...ys),Math.max(1,Math.max(...xs)-Math.min(...xs)),Math.max(1,Math.max(...ys)-Math.min(...ys))];}}
    else if(smart.kind==='wand'){params.x=points[0][0];params.y=points[0][1];}else if(['quick','magnetic'].includes(smart.kind))params.points=points;
    const seeded=smart.seedSelection||smart.kind==='range'&&hasPrior?await loadPrior():null;
    const result=seeded&&!seeded.selected&&(smart.seedSelection||smart.kind==='range'&&smart.mode!=='add')?{changed:false}:await execute(smart.command,params),regionSelected=(await this.engine.request('doc.inspect')).hasSelection,found=smart.kind==='type'||smart.kind==='range'||result?.changed!==false&&regionSelected;
    if(found&&regionSelected&&smart.feather)await execute('select.modify.feather',{radius:smart.feather});
    if(!found){if(hasPrior)await loadPrior();}
    else if(!smart.seedSelection&&smart.kind!=='range'&&smart.mode!=='replace'){
     if(hasPrior){if(smart.mode==='subtract'){if(priorChannel){const region='Canvas smart region '+randomUUID();if(regionSelected){await execute('select.saveSelection',{name:region,channel:'new',operation:'new'});await loadPrior();await execute('select.loadSelection',{channel:region,operation:'subtract'});await execute('channel.delete',{channel:region});}else await loadPrior();}else{const region=await execute('layer.new.layer',{name:'New smart region'});if(regionSelected)await execute('edit.fill',{layer:region.layer,target:'pixels',contents:'white',opacity:100,mode:'normal'});await loadPrior();await execute('select.loadSelection',{channel:'transparency',layer:region.layer,operation:'subtract'});}}else await loadPrior(smart.mode==='add'?'add':'intersect');}
     else if(smart.mode!=='add')await execute('select.deselect');
    }
    if(priorChannel)await execute('channel.delete',{channel:priorChannel});
    const selected=(await this.engine.request('doc.inspect')).hasSelection;
    if(retainCoverage)return {...await retainPreparedCoverage(crop),empty:!selected,matched:!!found};
    const data=new Uint8Array(opened.width*opened.height*4);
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
    await clearSelection();const active=(await this.engine.request('doc.inspect')).activeLayer;let clip,clipChannel;
    const clipBinding=coverageBinding(fillSample,'selectionSource');
    if(typeof clipBinding==='object'){const loaded=await this.coverage.load(clipBinding,coverageContext);if(!loaded.selected)return {empty:true};clipChannel='Canvas bucket clip '+randomUUID();await execute('select.saveSelection',{name:clipChannel,channel:'new',operation:'new'});await clearSelection();}
    else if(clipBinding){clip=await placeMask(clipBinding);await execute('layer.setProps',{layer:clip,visible:false});}
    await execute('layer.select',{layer:fillOptions.sampleAllLayers?active:fillTarget});
    if(graph.crop)await execute('image.crop',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,deleteCroppedPixels:false});
    const selected=await execute('select.magicWand',{x,y,tolerance:fillOptions.tolerance,contiguous:fillOptions.contiguous,antiAlias:fillOptions.antiAlias,sampleAllLayers:fillOptions.sampleAllLayers,mode:'replace'});selectionActive=selected.selected;if(!selected.selected)return {empty:true};
    if(fillOptions.feather)await execute('select.modify.feather',{radius:fillOptions.feather});
    if(clipChannel){await execute('select.loadSelection',{channel:clipChannel,operation:'intersect'});await execute('channel.delete',{channel:clipChannel});}
    else if(clip)await execute('select.loadSelection',{channel:'transparency',layer:clip,operation:'intersect'});
    if(retainCoverage){const sample=await this.engine.request('canvas.selectionSample',{x:Math.floor(x),y:Math.floor(y)});if(!Number.isInteger(sample.alpha)||sample.alpha<0||sample.alpha>255)throw Error('Restore the exact native selection seed byte before retaining bucket coverage.');if(!sample.alpha)return {empty:true};return retainPreparedCoverage(crop);}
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
   for(const [key,id]of layerIds)filterTargets.set(key,{layer:resolveLayer(id),path:[]});
   if(!program?.filters)await prepareLegacyLens();
   if(!program?.filters)for(const operation of graph.operations||[])if(!program||operation.label!=='Gradient')await applyFilter(operation);
   if(lensDepthCapture!==undefined){
    if(!program)throw Error('Retain chronological source history before capturing Lens scalar depth.');
    const {operation:id,source:selector}=lensDepthCapture;lensDepthSelector(selector);const operation=requestedGraph.operations?.find(row=>row.id===id),creation=program.originalEvents.find(row=>row.event.kind==='filterCreate'&&row.value.operation.id===id);
    if(operation?.label!=='Lens blur'||!creation)throw Error('Choose a live Lens wrapper in its exact native scope before capturing new depth.');
    return await withLensTarget(id,false,selector.kind==='channel',async({layer})=>{
     let params;if(selector.kind==='channel'){const channel=requestedGraph.channels?.find(row=>row.id===selector.id&&!row.deleted&&!row.spot),index=channelIndices.get(selector.id);if(!channel||!Number.isSafeInteger(index))throw Error('Capture an existing saved alpha channel before its later deletion or reindexing.');const state=await this.engine.request('session.list'),root=state.documents[document];if(!root)throw Error('Restore the exact root document before sampling its retained Lens channel.');await this.engine.request('canvas.activateOwnedDocument',{index:document,identity:root.identity,expectedActiveIdentity:state.documents[state.active]?.identity??null});params={channel:index};}
     else{const key=operation.target.kind==='base'?'base':operation.target.kind+':'+operation.target.id;if(selector.id!==key)throw Error('Capture the declared target layer mask for this Lens filter.');params={layer};}
     const sourceOrigin=[0,0],contextHash=await lensDepthContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,operation:id,target:filterSourceKey(creation.value),source:selector,sourceOrigin});
     const captured=await captureLensDepth({engine:this.engine,jobs:this.jobs,params,save:async info=>{if(depthBytes+Math.ceil(info.width*info.height*4/3)*4>24*1024*1024)throw Error('Keep chronological Lens depth below 24 MiB before retaining another scalar artifact.');const saved=await saveSource('lens-depth','Canvas Lens depth',{width:info.width,height:info.height,depth:32,source:selector,sourceOrigin,contextHash},new Map(),true);return {...saved,checkpoint:path.join(this.root,'history',saved.id+'.pcraft')};}});
     const record=await this.store.read('history',captured.id),digest=await checkpointHash(this.root,record.checkpoint,undefined,{store:this.store,id:captured.id,jobs:this.jobs,pending:this.historyReads||=new Set()});await this.store.write('history',captured.id,{...record,checkpointHash:digest});
     return {token:captured.id,reference:lensDepthReference({version:1,id:captured.id,role:'lens-depth',sourceHash,checkpointHash:digest,contextHash,width:captured.info.width,height:captured.info.height,source:selector,sourceOrigin})};
    });
   }
   if(typeof subtreeCapture==='string'&&subtreeCapture.startsWith('adjustment:')){
    if(!program)throw Error('Retain a chronological source before copying Adjustment masks.');
    const sourceId=resolveLayer(layerIds.get(subtreeCapture)),contextHash=await subtreeContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,target:subtreeCapture,maskOnly:true});
    const captured=await captureAdjustmentMasks({engine:this.engine,jobs:this.jobs,source:sourceId,width:opened.width,height:opened.height,depth,profile,member:subtreeCapture,save:async(metadata,map)=>{const captured=await saveSource('subtree','Editable Adjustment masks',{contextHash,copyMetadata:metadata},map,true);return {...captured,checkpoint:path.join(this.root,'history',captured.id+'.pcraft')};}});
    const record=await this.store.read('history',captured.id),digest=await checkpointHash(this.root,record.checkpoint,undefined,{store:this.store,id:captured.id,jobs:this.jobs,pending:this.historyReads||=new Set()});await this.store.write('history',captured.id,{...record,checkpointHash:digest});
    return {token:captured.id,reference:{version:1,id:captured.id,layer:captured.metadata.root,member:subtreeCapture,sourceHash,checkpointHash:digest,contextHash,width:opened.width,height:opened.height,pixel:captured.pixel,vector:captured.vector},metadata:captured.metadata};
   }
   if(coverageBinding(graph,'maskCoverage')&&graph.maskEnabled!==false){await execute('select.allLayers');await execute('layer.groupLayers',{name:'Editable subject mask source'});const merged=await execute('layer.smartObjects.convertToSmartObject');const selected=await selection(coverageBinding(graph,'maskCoverage'),merged.layer);await execute(selected?'layer.layerMask.revealSelection':'layer.layerMask.hideAll',{layer:merged.layer});await clearSelection();}
   // Capture the selected layer after effects; document crop and resampling stay below.
   if(subtreeCapture!==undefined){
    if(!program)throw Error('Retain a chronological source before copying mixed native groups.');
    const rootKey=subtreeRootKey(subtreeCapture),rootId=resolveLayer(layerIds.get(rootKey)),info=await this.engine.request('doc.inspect'),flat=nativeLayers(info.layers),source=flat.find(row=>row.id===rootId);
    if(!source||!['Group','Smart Object'].includes(source.kind)||!rootKey.startsWith('native:')&&source.kind!=='Smart Object')throw Error('Choose an existing retained group or generated Smart root before capturing its editable subtree.');
    const states=await this.engine.request('canvas.layerStates'),aliases=new Map();
    for(const [key,id]of layerIds)if(/^(pixel|vector|adjustment|native):/.test(key)){const resolved=resolveLayer(id);if(!aliases.has(resolved)||key.startsWith('native:'))aliases.set(resolved,key);}
    aliases.set(rootId,rootKey);const members=[],capturedMap=new Map(),stateById=new Map(states.map(row=>[row.id,row]));
    const visit=(row,parent,depth,owner,indices)=>{
     const direct=aliases.get(row.id),key=direct||owner+':part:'+indices.join(':'),nextOwner=direct||owner,nextIndices=direct?[]:indices,state=stateById.get(row.id);
     if(!state)throw Error('Restore native subtree properties before retaining its source.');
     members.push({key,parent,kind:row.kind,name:row.name,depth,visible:row.visible,opacity:row.opacity,locked:state.locked===true,blend:state.blend,hasMask:row.hasMask===true,hasVectorMask:row.hasVectorMask===true,maskEnabled:state.mask?.enabled!==false,maskLinked:state.mask?.linked!==false,bounds:state.bounds,...(state.fillKind?{fillKind:state.fillKind}:{}),...(row.kind==='Smart Object'?{smartFilterHash:filterStateHash(filterState(row))}:{})});capturedMap.set(key,row.id);
     for(const [index,child]of (row.children||[]).entries())visit(child,key,depth+1,nextOwner,[...nextIndices,index]);
    };
    const parent=source.parent===null?null:aliases.get(source.parent);if(parent===undefined)throw Error('Restore the retained parent identity before copying this native group.');
    visit(source,parent,0,rootKey,[]);const stack=photoPlacementStack(requestedGraph),at=stack.findIndex(row=>row.key===rootKey),expected=[];if(at<0)throw Error('Restore this retained group in the editable placement tree.');for(let i=at+1;i<stack.length&&stack[i].depth>stack[at].depth;i++)if(stack[i].kind!=='native')expected.push(stack[i].key);const actual=[...capturedMap.keys()].filter(key=>key!==rootKey&&/^(pixel|vector|adjustment):/.test(key)&&!key.includes(':part:'));if(JSON.stringify(expected.sort())!==JSON.stringify(actual.sort()))throw Error('Enable or move every declared generated member before retaining this editable subtree.');const metadata=subtreeMetadata({version:1,root:rootKey,members}),contextHash=await subtreeContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,target:rootKey});
    await execute('layer.select',{layer:rootId});const previous=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,previous);let snapshot,captureError,closed=false;
    const cleanup=async()=>{if(closed)return;if(!await this.jobs?.skipNativeCleanup())await closeFileDocument(this.engine,owner,captureError);closed=true;this.jobs?.forget(cleanup);};this.jobs?.track(cleanup,cleanup);
    try{const isolated=await this.engine.request('canvas.smartObjectAction',{action:'capture-subtree-document',layer:rootId});await confirmFileDocument(this.engine,owner,{index:isolated.document,identity:isolated.identity});const state=await this.engine.request('session.list');if(this.engine.child!==owner.child||state.documents[state.active]?.identity!==owner.identity||isolated.layer!==rootId||isolated.members!==members.length)throw Error('Restore the exact owned subtree instance and members before saving its checkpoint.');snapshot=await saveSource('subtree','Editable subtree copy',{contextHash,copyMetadata:metadata},capturedMap);
    }catch(error){captureError=error;throw error;}finally{try{await cleanup();}catch(error){if(this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([captureError,error].filter(Boolean),'Subtree capture cleanup needs recovery. Preserve its exact native worker and document instances.');failure.retryCleanup=cleanup;throw failure;}}
    const record=await this.store.read('history',snapshot.id),digest=await checkpointHash(this.root,record.checkpoint,undefined,{store:this.store,id:snapshot.id,jobs:this.jobs,pending:this.historyReads||=new Set()});
    if(contextHash!==await subtreeContext({root:this.root,store:this.store,graph:requestedGraph,sourceHash,target:rootKey}))throw Error('A retained dependency changed while capturing this subtree. Save it and retry.');
    validateSubtreeFilters(record,flat);await this.store.write('history',snapshot.id,{...record,checkpointHash:digest});
    return {token:snapshot.id,reference:{id:snapshot.id,layer:rootKey,sourceHash,checkpointHash:digest,contextHash},metadata};
   }
   if(originalSmartCapture){if(!baseIsSmart(graph)||graph.locked)throw Error('Choose an unlocked converted original before capturing its copy.');const layer=resolveLayer(baseLayer),item=await unlockedSmartContents(this.engine,layer),state=(await this.engine.request('canvas.layerStates')).find(state=>state.id===layer);if(!state||typeof item.visible!=='boolean'||!Number.isFinite(item.opacity)||typeof item.hasMask!=='boolean')throw Error('Restore the original smart-object appearance before capturing its copy.');const snapshot=await saveSource('history','Original smart-object copy',{},new Map([['base',layer]]));return {token:snapshot.id,reference:{id:snapshot.id,layer:'base'},opacity:item.opacity*100,visible:item.visible,blend:state.blend,maskPresent:item.hasMask,maskEnabled:state.mask?.enabled!==false};}
   if(sceneCapture){if(graph.paths?.length||graph.nativePathsManaged)await saveWorkPaths(this.engine,execute,graph,imported,retainedPathGeometry);return await saveSource('history','Visible refinement source',{},new Map([['scene',(await this.engine.request('doc.inspect')).activeLayer]]));}
   if(samplingCapture)return await saveSource('retouch','Retouch source',{scope:samplingCapture.sample,targetKey:samplingKey,crop:samplingCrop},samplingLayers);
   if(fillSample)return await prepareBucket();
   if(smart)return await prepareSmart();
   if(!ephemeral&&(graph.paths?.length||graph.nativePathsManaged))await saveWorkPaths(this.engine,execute,graph,imported,retainedPathGeometry);
   const importedChannelInventory=originalChannels.filter(c=>!c.spot).map(c=>({id:'imported-alpha-'+c.index,nativeIndex:c.index,originalName:c.name,name:c.name})),importedSpotInventory=originalChannels.filter(c=>c.spot).map(c=>({id:'imported-spot-'+c.index,nativeIndex:c.index,originalName:c.name,name:c.name,spot:{color:c.spot.color,solidity:c.spot.solidity*100}})),spotChannels=((await this.engine.request('doc.inspect')).channels?.alpha||[]).filter(c=>c.spot).map(c=>({name:c.name,spot:c.spot}));
   const channelPreview=channelView===undefined?undefined:{...await this.engine.request('canvas.alphaPreview',{channel:channelIndices.get(channelView)}),id:channelView};
   if(graph.crop){const c=graph.crop;await execute('image.crop',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),deleteCroppedPixels:false});}
   if(colorSample!==undefined){
    const crop=graph.crop?{x:Math.round(graph.crop.x),y:Math.round(graph.crop.y),w:Math.round(graph.crop.w),h:Math.round(graph.crop.h)}:{x:0,y:0,w:opened.width,h:opened.height},x=colorSample.x-crop.x,y=colorSample.y-crop.y;
    if(x<0||y<0||x>=crop.w||y>=crop.h)throw Error('Sample a point inside the visible retained photo crop.');
    if(colorSample.sample==='current layer'){const target=colorSample.target||{},key=target.kind==='base'?'base':['pixel','vector','native','adjustment'].includes(target.kind)?target.kind+':'+target.id:null,layer=resolveLayer(layerIds.get(key)),row=nativeLayers((await this.engine.request('doc.inspect')).layers).find(row=>row.id===layer);if(!row||row.kind==='Adjustment')throw Error('Choose an existing drawable layer before sampling its color.');await execute('layer.select',{layer});}
    else if((graph.opacity??100)!==100){await clearSelection();await execute('select.allLayers');await execute('layer.groupLayers',{name:'Sample visible Photo opacity',mode:'normal',opacity:graph.opacity});}
    return {...await this.engine.request('canvas.sampleColor',{x,y,size:colorSample.size,sampleLayer:colorSample.sample==='current layer'?'current':'all'}),sourceHash};
   }
   const resize=outputResample(graph);if(resize)await this.resample(this.engine,resize);
   // Isolate the complete image before attenuation; per-child opacity changes overlaps.
   if((graph.opacity??100)!==100){await clearSelection();await execute('select.allLayers');await execute('layer.groupLayers',{name:'Photo opacity',mode:'normal',opacity:graph.opacity});}
   if(ephemeral){if(selectionStroke&&!regionSelection?.base64)throw Error('Select a nonempty region before applying this drag.');const display=await this.engine.request('canvas.render',{maxSide:DISPLAY_SIDE,proof:color.proof===true});previewGeometry(display.previewGeometry,...display.previewGeometry.canvasSize,display);const result={...display,sourceHash,layerBounds,layerFillKinds,layerMasks,vectorMasks,workPathTransforms,transformInputs,importedChannelInventory,importedSpotInventory,spotChannels,...(channelPreview?{channelPreview}:{}),...(regionSelection?{regionSelection}:{})};if(previewCacheKey)previewCacheCandidate={key:previewCacheKey,value:result};return result;}
   const revision=randomUUID(),checkpoint=path.join(this.root,'projects',key,revision+'.pcraft');candidateCheckpoint=checkpoint;publicationPrevious=await this.store.read('graphs',key);this.jobs?.track('checkpoint:'+revision,()=>this.store.reconcilePublication('graphs',key,null,publicationPrevious,()=>fs.rm(checkpoint,{force:true})));await fs.mkdir(path.dirname(checkpoint),{recursive:true,mode:0o700});
   const saved=await (this.jobs?withGeneratedSources({root:this.root,engine:this.engine,jobs:this.jobs},()=>this.engine.request('doc.save',{path:checkpoint,format:'pcraft'})):this.engine.request('doc.save',{path:checkpoint,format:'pcraft'}));if(saved.warnings?.length)throw Error('The native checkpoint reported warnings: '+saved.warnings.join('; '));
   const preview=await this.engine.request('canvas.render',{maxSide:DISPLAY_SIDE});previewGeometry(preview.previewGeometry,...preview.previewGeometry.canvasSize,preview);
   candidateRecord={schema:1,id,graph:requestedGraph,sourceHash,status:'saved',revision,checkpoint,smartLinks:Object.fromEntries([...smartLinks].filter(([key])=>layerIds.has(key))),layerIds:Object.fromEntries([...layerIds].map(([key,id])=>[key,resolveLayer(id)])),profile:color.profile||'sRGB',depth,previewGeometry:preview.previewGeometry};
   return {...preview,layerBounds,layerFillKinds,layerMasks,vectorMasks,workPathTransforms,transformInputs,importedChannelInventory,importedSpotInventory,spotChannels,...(channelPreview?{channelPreview}:{}),nativeProject:{id:key,revision,depth,profile:color.profile||'sRGB',sourceHash}};
  }catch(error){primaryError=error;throw error;}finally{
   const errors=[];let stopped=false;try{stopped=await this.jobs?.skipNativeCleanup()||false;}catch(error){errors.push(error);}
   for(const source of ownedLensDepths)try{await source.cleanup();}catch(error){errors.push(error);}
   if(!stopped&&document!==undefined)try{const owned=await this.engine.request('session.list');if(owned.documents.length!==document+1)throw Error('Preserve the owned render selection files until its native document is the session tail.');await this.engine.request('doc.close',{index:document});maskNativeReleased=true;if(previousSession?.active!==null&&previousSession?.active!==undefined)await this.engine.request('engine.execute',{command:'document.activate',params:{document:previousSession.active}});}catch(error){errors.push(error);}
   for(const pattern of stopped?[]:ownedPatterns)try{await this.engine.request('engine.execute',{command:'pattern.delete',params:{pattern}});}catch(error){errors.push(error);}
   for(const index of stopped?[]:ownedMaps.reverse())try{const state=await this.engine.request('session.list');if(state.documents.length!==index+1)throw Error('Preserve the photo: the owned displacement-map document is no longer the session tail.');await this.engine.request('doc.close',{index});}catch(error){errors.push(error);}
   if(!stopped&&ownedMaps.length&&previousSession?.active!==null&&previousSession?.active!==undefined)try{await this.engine.request('engine.execute',{command:'document.activate',params:{document:previousSession.active}});}catch(error){errors.push(error);}
   if(this.jobs&&!stopped&&(primaryError||errors.length))try{await this.sourceCache.clear();}catch(error){errors.push(error);}
   try{if(stopped)maskNativeReleased=true;await cleanupMasks();this.jobs?.forget(cleanupMasks);}catch(error){const failure=Error('Render selection staging cleanup needs recovery. Preserve its owned files until native and descriptor release are confirmed.',{cause:error});failure.retryCleanup=cleanupMasks;errors.push(failure);}
   if(!this.jobs&&(primaryError||errors.length)&&capturedSource)try{await recoverHistoryReads(this.historyReads);await this.store.remove('history',capturedSource.id);await fs.rm(capturedSource.checkpoint,{force:true});}catch(error){errors.push(error);}
   if(!primaryError&&!errors.length){
    this.jobs?.check();if(previewCacheCandidate)this.sourceCache.put(previewCacheCandidate.key,previewCacheCandidate.value);
    if(candidateRecord){
     candidateRecord=JSON.parse(JSON.stringify(candidateRecord));const reconcile=()=>this.store.reconcilePublication('graphs',key,candidateRecord,publicationPrevious,()=>fs.rm(candidateCheckpoint,{force:true})),publish=async()=>{try{await this.store.write('graphs',key,candidateRecord);}catch(error){try{await reconcile();}catch(recovery){throw new AggregateError([error,recovery],'Photo publication failed; retain its checkpoint until local storage is recovered.');}throw error;}};this.jobs?.forget('checkpoint:'+candidateRecord.revision);this.jobs?.track('publication:'+candidateRecord.revision,reconcile);
     if(this.jobs)await this.jobs.commit(publish,{seal:true});else await publish();
     this.jobs?.forget('publication:'+candidateRecord.revision);
    }
   }else if(!this.jobs&&candidateCheckpoint)try{await fs.rm(candidateCheckpoint,{force:true});}catch(error){errors.push(error);}
   if(errors.length&&this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;
   if(errors.length)throw new AggregateError([...(primaryError?[primaryError]:[]),...errors],'Photo processing cleanup failed. Preserve the saved graph and retry after restoring local storage: '+errors.map(error=>error.message).join('; '));
  }
 }
}
module.exports={GraphRenderer,validateGraph};
