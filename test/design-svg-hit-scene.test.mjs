import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeSvgHitScene,nativeSvgHitRegions,hasNativeSvgMaskLinks,hasNativeSvgPhotoSources} from '../src/design-svg-hit-scene.mjs';
const square={subpaths:[{closed:true,knots:[{anchor:[0,0]},{anchor:[8,0]},{anchor:[8,6]},{anchor:[0,6]}]}]};
const frame={x:-3,y:-2,width:70,height:52};
test('Hit scenes keep original logical geometry, source masks, null fills and run/stroke ownership without shadow paint',()=>{
 const scene={width:64,height:48,background:'#c04020',fonts:[],masks:[{kind:'image',graph:{nativeSource:{id:'original-mask',sourceHash:'a'.repeat(64)}},matrix:[1,0,0,1,32,24],opacity:1}],groups:[{start:0,end:2,hitId:'ancestor',opacity:.4,styles:[{kind:'dropShadow'}],clips:[{source:0,inverted:true}]}],objects:[{kind:'image',objectId:'logical-image',graph:{source:'stale preview must not become hit authority'},svgHitShape:{kind:'path',path:square,matrix:[1.2,.2,-.1,.8,20,12]},matrix:[1,0,0,1,100,100],styles:[{kind:'dropShadow'}],imageFilters:[{}],imageCrop:{x:1,y:2,w:3,h:4},opacity:.2},{kind:'text',objectId:'glyph',fill:null,stroke:{width:3,color:'#20c04000'},matrix:[1,0,0,1,8,9],lines:[{runs:[{color:'#00000000'},{fill:'#20c04000',color:'#20c04000',stroke:null},{fill:null,color:'#00000000'}]}],backgrounds:[{fill:'#20c04000'}],styles:[{kind:'dropShadow'}],opacity:.25}]},before=structuredClone(scene),budget={work:0},out=nativeSvgHitScene(scene,[0,1],frame,budget);
 assert.deepEqual(scene,before);assert.deepEqual(out.owners,[{source:0,owner:'logical-image',role:'body'},{source:1,owner:'glyph',role:'body'}]);
 assert.equal(out.scene.objects[0].kind,'path');assert.deepEqual(out.scene.objects[0].matrix,[1.2,.2,-.1,.8,23,14]);assert(!('graph'in out.scene.objects[0]));assert(!('imageCrop'in out.scene.objects[0]));assert.deepEqual(out.scene.objects[0].path,square);
 const glyph=out.scene.objects[1];assert.equal(glyph.fill,null);assert.equal(glyph.stroke.color,'#ffffffff');assert.equal(glyph.stroke.width,3);assert.equal(glyph.lines[0].runs[0].color,'#00000000');assert.equal(glyph.lines[0].runs[1].fill,'#ffffffff');assert.equal(glyph.lines[0].runs[1].stroke,null);assert.equal(glyph.lines[0].runs[2].fill,null);assert.equal(glyph.opacity,1);
 const hidden=structuredClone(scene);hidden.objects[1].visible=false;hidden.groups[0].opacity=0;const hiddenHit=nativeSvgHitScene(hidden,[1],frame,{work:0});assert.equal(hiddenHit.scene.objects[1].opacity,0);assert.equal(hiddenHit.scene.groups[0].opacity,0);
 assert.deepEqual(out.scene.groups[0].styles,[]);assert.equal(out.scene.groups[0].opacity,1);assert.deepEqual(out.scene.groups[0].clips,[{source:0,inverted:true}]);assert.deepEqual(out.scene.masks[0].graph,scene.masks[0].graph);assert.deepEqual(out.scene.masks[0].matrix,[1,0,0,1,35,26]);assert.equal(budget.work,3*70*52);
});
test('Unowned hit images, oversized work and malformed exact span mappings fail without partial publication',()=>{
 const node={kind:'rect',objectId:'owner',width:8,height:6,matrix:[1,0,0,1,4,3],fill:'#ffffff',opacity:1},scene={width:64,height:48,fonts:[],groups:[],objects:[node]},budget={work:0},request=nativeSvgHitScene(scene,[0],frame,budget),row={source:0,bounds:[0,0,2,1],spans:[[0,0,2]]},before={...budget};
 const result=nativeSvgHitRegions([row],request,budget);assert.deepEqual(result.get('owner'),{clipped:true,body:'<path d="M-3 -2H-1V-1H-3Z" fill="#000000"/>'});assert.equal(budget.contourPoints,4);
 for(const edit of [r=>r.source=1,r=>r.bounds=null,r=>r.spans=[[0,2,1]],r=>r.spans=[[0,0,3]],r=>r.spans=[[0,0,2],[0,1,2]],r=>r.spans=[[.5,0,2]]]){const malformed=structuredClone(row),empty={};edit(malformed);assert.throws(()=>nativeSvgHitRegions([malformed],request,empty));assert.deepEqual(empty,{});}
 const full={contourPoints:249999};assert.throws(()=>nativeSvgHitRegions([row],request,full),/250000/);assert.deepEqual(full,{contourPoints:249999});
 assert.deepEqual(nativeSvgHitRegions([{source:0,bounds:null,spans:[]}],request,{}).get('owner'),{clipped:true,body:'<g/>'});
 const limited={work:64000000};assert.throws(()=>nativeSvgHitScene(scene,[0],frame,limited),/64 MP/);assert.deepEqual(limited,{work:64000000});
 assert.throws(()=>nativeSvgHitScene({...scene,objects:[{...node,kind:'image',graph:{source:'unproved'}}]},[0],frame,{work:0}),/logical image crop/);assert.throws(()=>nativeSvgHitScene(scene,[0,0],frame,{work:0}),/unique/);assert.equal(before.work,2*70*52);
});

test('Ordinary SVG masked links and retained Photo sources enter native ownership without a warped sibling',()=>{
 assert(hasNativeSvgMaskLinks([{type:'image',link:{url:'https://example.com/'},clipPath:{type:'image'}}]));
 assert(hasNativeSvgMaskLinks([{type:'group',link:{url:'https://example.com/'},clipPath:{type:'image',inverted:true},objects:[{type:'rect'}]}]));
 assert(!hasNativeSvgMaskLinks([{type:'rect',link:{url:'https://example.com/'},clipPath:{type:'rect'}}]));
 assert(!hasNativeSvgMaskLinks([{type:'image',clipPath:{type:'image'}}]));
 assert(hasNativeSvgMaskLinks([{type:'image',link:{url:'https://example.com/'},clipPath:{type:'ellipse',inverted:true}}]));
 assert(hasNativeSvgMaskLinks([{type:'group',link:{url:'https://example.com/'},clipPath:{type:'group',inverted:true,objects:[{type:'rect'},{type:'i-text'}]},objects:[{type:'rect'}]}]));
 assert(hasNativeSvgMaskLinks([{type:'rect',link:{url:'https://example.com/'}},{type:'rect',clipPath:{type:'image'}}]),'A clipped unlinked foreground blocker must remain part of page hit ownership.');
 assert(!hasNativeSvgMaskLinks([{type:'group',visible:false,link:{url:'https://example.com/'},objects:[{type:'image',clipPath:{type:'image'}}]}]));
 for(const graph of [{nativeSource:{id:'retained'}},{nativeProject:{id:'checkpoint'}},{operations:[]}])assert(hasNativeSvgPhotoSources([{type:'group',objects:[{type:'image',canvasPhoto:{graph}}]}]));
 assert(!hasNativeSvgPhotoSources([{type:'image'}]));assert(!hasNativeSvgPhotoSources([{type:'image',opacity:0,canvasPhoto:{graph:{nativeSource:{}}}}]));assert(!hasNativeSvgPhotoSources([{type:'image',visible:false,canvasPhoto:{graph:{nativeSource:{}}}}]));
});
