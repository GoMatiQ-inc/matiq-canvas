import {photoIcon} from '../src/photo-icons.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {photoTools,toolGroups,toolFields} from '../src/photo-tools.mjs';
import {flowGroup,applyResizeConstraints,preserveOverrides} from '../src/design-layout.mjs';
test('Every Photo tool has one reachable family and valid default controls',()=>{assert.equal(photoTools.length,69);assert.equal(new Set(photoTools.map(t=>t.id)).size,69);assert.equal(toolGroups.length,21);for(const t of photoTools)assert.match(photoIcon(t),/^M/);for(const t of photoTools)for(const f of toolFields(t.id)){if(f.type==='number')assert(f.value>=f.min&&f.value<=f.max,t.label+': '+f.label);if(f.type==='select')assert(f.values.includes(f.value),t.label+': '+f.label);}});
test('Horizontal flow sizes a group and preserves centered child origins',()=>{const g={objects:[{width:20,height:10,left:0,top:0,originX:'center',originY:'center'},{width:30,height:20,originX:'left',originY:'top'}],canvasLayout:{direction:'row',gap:5,padding:10,align:'center'}};flowGroup(g);assert.equal(g.width,75);assert.equal(g.height,40);assert.equal(g.objects[0].left,-17.5);assert.equal(g.objects[0].top,0);assert.equal(g.objects[1].left,-2.5);});
test('Vertical flow respects cross-axis alignment',()=>{const g={objects:[{width:20,height:10},{width:30,height:20}],canvasLayout:{direction:'column',gap:6,padding:4,align:'end'}};flowGroup(g);assert.equal(g.width,38);assert.equal(g.height,44);assert.equal(g.objects[0].left,-5);assert.equal(g.objects[1].top,-2);});
test('Resize extends upstream mapping only for explicitly constrained objects',()=>{const before={width:100,height:100,pages:[{id:'p',width:100,height:100,objects:[{id:'a',left:20,top:30,width:10,height:10,scaleX:1,scaleY:1,canvasConstraints:{horizontal:'right',vertical:'center'}},{id:'b',left:10,top:10}]}]},resized=structuredClone(before);resized.pages[0].width=200;resized.pages[0].height=300;resized.pages[0].objects[0].scaleX=2;resized.pages[0].objects[1].left=60;const result=applyResizeConstraints(before,resized);assert.equal(result.pages[0].objects[0].left,120);assert.equal(result.pages[0].objects[0].top,130);assert.equal(result.pages[0].objects[0].scaleX,1);assert.equal(result.pages[0].objects[1].left,60);assert.equal(before.pages[0].objects[0].left,20);});
test('Stretch adjusts unscaled extent and keeps original scale',()=>{const before={width:100,height:100,pages:[{width:100,height:100,objects:[{id:'a',left:10,width:20,scaleX:2,canvasConstraints:{horizontal:'stretch',vertical:'scale'}}]}]},after=structuredClone(before);after.pages[0].width=200;const result=applyResizeConstraints(before,after);assert.equal(result.pages[0].objects[0].width,70);assert.equal(result.pages[0].objects[0].scaleX,2);});
test('Linked refresh updates unchanged text while retaining local overrides and new IDs',()=>{const base={id:'old',objects:[{id:'label',text:'Original',fill:'blue'},{id:'caption',text:'Caption'}]},current=structuredClone(base);current.objects[0].text='Local edit';const next={id:'new',objects:[{id:'new-label',text:'Updated',fill:'red'},{id:'new-caption',text:'New caption'}]},merged=preserveOverrides(base,current,next);assert.equal(merged.id,'new');assert.equal(merged.objects[0].id,'new-label');assert.equal(merged.objects[0].text,'Local edit');assert.equal(merged.objects[0].fill,'red');assert.equal(merged.objects[1].text,'New caption');assert.equal(next.objects[0].text,'Updated');});

import {transformParams,defaultWarpMesh} from '../src/photo-transform.mjs';
test('Transform controls validate geometry and keep inactive mode settings harmless',()=>{
 const frame=[10,20,110,70],distort=transformParams({settings:{transform:'distort',trX:90,brX:80}},frame);assert.deepEqual(distort.quad,[[10,20],[100,20],[90,70],[10,70]]);
 assert.throws(()=>transformParams({settings:{transform:'distort',trX:-10}},frame),/non-crossing/);assert.throws(()=>transformParams({settings:{transform:'perspective',perspectiveX:80,perspectiveY:80}},frame),/finite/);assert.throws(()=>transformParams({settings:{transform:'warp',warpStyle:'custom',meshPoints:[[0,0]]}},frame),/sixteen/);
 const mesh=defaultWarpMesh();mesh[5][1]=40;assert.equal(transformParams({settings:{transform:'warp',warpStyle:'custom',meshPoints:mesh}},frame).mesh.points[5][1],40);
 assert.deepEqual(transformParams({settings:{transform:'warp',warpStyle:'cylinder'}},frame).values,[10,70,110,20,.25,.25,.5]);
 assert.equal(transformParams({settings:{transform:'free transform',bend:25}}).rotate,0,'Switching away from warp must ignore its retained bend control.');
});

import {photoLayers,reconcilePhotoLayerOrder} from '../src/photo-layer-order.mjs';
test('Photo stacking preserves existing display order and reconciles additions, deletion and explicit arrangement',()=>{
 const before={pixelLayers:[{id:'p'}],vectorLayers:[{id:'v'}],adjustments:[{id:'a'}]},keys=x=>photoLayers(x).map(entry=>entry.key);assert.deepEqual(keys(before),['pixel:p','vector:v','adjustment:a']);
 const after=structuredClone(before);after.vectorLayers.push({id:'new'});reconcilePhotoLayerOrder(before,after);assert.deepEqual(keys(after),['pixel:p','vector:v','adjustment:a','vector:new']);const deleted=structuredClone(after);deleted.pixelLayers=[];reconcilePhotoLayerOrder(after,deleted);assert.deepEqual(keys(deleted),['vector:v','adjustment:a','vector:new']);const reordered=structuredClone(deleted);reordered.layerOrder=['vector:new','vector:v','adjustment:a'];reconcilePhotoLayerOrder(deleted,reordered);assert.deepEqual(keys(reordered),reordered.layerOrder);assert.deepEqual(keys(before),['pixel:p','vector:v','adjustment:a']);
 for(const order of [['pixel:p'],['pixel:p','pixel:p','adjustment:a'],['pixel:p','vector:v','missing:a']])assert.throws(()=>photoLayers({...before,layerOrder:order}),/stacking/);
});

import {refinementGraph} from '../src/photo-refinement.mjs';
test('Refinement graph outputs keep stacking, native placement and independent local previews',()=>{
 const graph={pixelLayers:[{id:'p',strokes:[]}],vectorLayers:[{id:'v'}]},preview={mime:'image/png',base64:'AA=='},result={output:'newLayerWithMask',reference:{id:'source',layer:'result'},preview,mask:{enabled:true,linked:true,preview}};
 const next=refinementGraph(graph,{kind:'pixel',id:'p'},result,'new');assert.deepEqual(next.layerOrder,['pixel:p','pixel:new','vector:v']);assert.equal(next.pixelLayers[0].visible,false);const layer=next.pixelLayers[1];assert.notEqual(layer.nativeLayerSource,layer.mask[0].nativeMaskSource);assert.equal(layer.mask[0].nativeMaskSource.preview,'data:image/png;base64,AA==');assert.equal(graph.pixelLayers.length,1);
 const native={importedLayers:[{id:3,parent:2}],nativeSource:{id:'import'}},placed=refinementGraph(native,{kind:'native',id:3},result,'derived');assert.deepEqual(placed.pixelLayers[0].nativePlacement,{above:{kind:'native',id:3},parent:2});assert.deepEqual(placed.nativeEdits,[{kind:'props',layer:3,patch:{visible:false}}]);assert.deepEqual(placed.nativeBaselineChanges,[]);
 const masked=refinementGraph(native,{kind:'native',id:3},{...result,output:'layerMask'},'m');assert.equal(masked.mask[0].nativeLayer,3);assert.deepEqual(masked.nativeEdits,[{kind:'mask',id:'m-mask'}]);
 assert.throws(()=>refinementGraph(graph,{kind:'pixel',id:'missing'},result,'new'),/Restore/);assert.throws(()=>refinementGraph(graph,{kind:'pixel',id:'p'},{...result,preview:{mime:'image/svg+xml',base64:'AA=='}},'new'),/PNG/);
});

import {relativeAffine,composeAffine,pointAffine,inverseAffine} from '../src/photo-transform.mjs';
test('Affine path editing preserves the native reference point and applies inverse transforms in the right order',()=>{
 const params=transformParams({settings:{angle:90,scaleX:200,scaleY:50,dx:3,dy:4,reference:'bottom right'}}),matrix=relativeAffine(params,[10,20,30,60]),origin=pointAffine(matrix,{x:30,y:60});assert(Math.abs(origin.x-33)<1e-12&&Math.abs(origin.y-64)<1e-12);
 const combined=composeAffine([1,.2,.3,1,7,-3],matrix),inverse=inverseAffine(combined);for(const p of [{x:0,y:0},{x:10,y:20},{x:-17,y:64}]){const restored=pointAffine(inverse,pointAffine(combined,p));assert(Math.abs(restored.x-p.x)<1e-10&&Math.abs(restored.y-p.y)<1e-10);}
 assert.throws(()=>inverseAffine([1,0,0,0,0,0]),/invertible/);assert.throws(()=>relativeAffine(params,[0,0,0,10]),/nonempty/);
});

test('Puppet Warp pins use native layer bounds and reject malformed or excessive input',()=>{
 const settings={transform:'puppet warp',puppetMode:'rigid',puppetDensity:'fewer',puppetExpansion:3,puppetPins:[{src:[25,50],dst:[35,70],rotate:15,depth:2}]},params=transformParams({settings},[10,20,110,70]);
 assert.equal(params.command,'edit.puppetWarp');assert.deepEqual(params.pins,[{src:[35,45],dst:[45,55],rotate:15,depth:2}]);assert.equal(params.mode,'rigid');assert.equal(params.expansion,3);
 for(const puppetPins of [[],Array(65).fill(settings.puppetPins[0]),[{src:[0],dst:[0,0]}],[{src:[0,0],dst:[NaN,0]}],[{src:[0,0],dst:[null,0]}],[{src:[0,0],dst:[0,0],depth:.5}]])assert.throws(()=>transformParams({settings:{...settings,puppetPins}},[0,0,64,48]),/pins|source|coordinate|whole/);
 assert.throws(()=>transformParams({settings:{...settings,puppetMode:'elastic'}},[0,0,64,48]),/listed/);
});

test('Automatic Puppet Warp rotation is explicit and legacy fixed pins keep their angle',()=>{
 const params=transformParams({settings:{transform:'puppet warp',puppetPins:[{src:[25,50],dst:[30,60],rotate:null},{src:[75,50],dst:[80,60]}]}},[0,0,100,100]);
 assert.equal(params.pins[0].rotate,null);assert.equal(params.pins[1].rotate,0);assert.equal(params.pins[0].depth,0);
});
