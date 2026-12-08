import {test} from 'node:test';import assert from 'node:assert/strict';import {nativePhotoGraph,nativeScenePayload} from '../src/photo-native-source.mjs';
test('Scene transport preserves local SVG source rows and strips only retained Graph display bytes',()=>{
 const source='data:image/png;base64,'+'A'.repeat(20000),graph={source,nativeSource:{id:'retained',sourceHash:'a'.repeat(64),preview:source},nativeWidth:32,nativeHeight:24,crop:{x:2,y:3,w:16,h:12}},scene={width:64,height:48,objects:[{kind:'image',graph,matrix:[1,0,0,1,32,24]},{kind:'image',graph:{source}}],masks:[{kind:'image',graph}]},before=structuredClone(scene),out=nativeScenePayload(scene);
 assert.deepEqual(scene,before);assert.notEqual(out,scene);for(const node of [out.objects[0],out.masks[0]]){assert.equal(node.graph.source,undefined);assert.equal(node.graph.nativeSource.preview,undefined);assert.deepEqual(node.graph.crop,graph.crop);}assert.equal(out.objects[1].graph.source,source);assert(JSON.stringify(out).length<JSON.stringify(scene).length/2);
});
test('Authoritative source pruning validates reference identity and preserves model originals',()=>{
 assert.throws(()=>nativePhotoGraph({source:'display',nativeSource:{id:'bad',sourceHash:'bad'}}),/retained/);
 const graph={source:'embedded',modelOriginalGraph:{source:'display',nativeSource:{id:'prior',sourceHash:'b'.repeat(64)}}},next=nativePhotoGraph(graph);assert.equal(next.source,'embedded');assert.equal(next.modelOriginalGraph.source,undefined);assert.equal(graph.modelOriginalGraph.source,'display');
});
