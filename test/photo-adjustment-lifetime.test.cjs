const {test}=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoReplay,appendPhotoReplay,compilePhotoReplay,replayResourceGraph}=require('../src/photo-replay.mjs');
const fresh=()=>{const image={source:'retained',adjustments:[{id:'tone',kind:'Exposure',value:0,enabled:false,mask:[]}]};beginPhotoReplay(image,'a'.repeat(64));return image;},target={kind:'adjustment',id:'tone'};
test('A legacy disabled adjustment gains native identity only at explicit activation and source revisions retain raw bytes',()=>{
 const image=fresh(),raw=structuredClone(image.replay.initial);appendPhotoReplay(image,'adjustmentActivate',target,null);appendPhotoReplay(image,'props',target,{enabled:true,opacity:55});appendPhotoReplay(image,'mask',target,{points:[{x:2,y:2}],size:1});appendPhotoReplay(image,'adjustmentRevision',target,{origin:'initial',patch:{value:100,settings:{gamma:1.2}}});
 const program=compilePhotoReplay(image);assert.deepEqual(image.replay.initial,raw);assert.equal(program.originalInitial.adjustments[0].value,0);assert.equal(program.initial.adjustments[0].value,100);assert.equal(program.initial.adjustments[0].nativeIdentity,undefined);assert.equal([...program.steps][0].after.adjustments[0].nativeIdentity,1);assert.equal(image.adjustments[0].enabled,true);assert(replayResourceGraph(image,program).adjustments.some(layer=>layer.value===0));
});
test('New disabled adjustments have typed identities and revisions bind their exact original event',()=>{
 const image={source:'retained'};beginPhotoReplay(image,'a'.repeat(64));appendPhotoReplay(image,'adjustmentCreate',target,{layer:{id:'tone',kind:'Levels',enabled:false,nativeIdentity:1,value:0,settings:{black:0,white:255}}});const before=structuredClone(image);
 for(const value of [{origin:'initial',patch:{value:10}},{origin:'e1',patch:{kind:'Invert'}},{origin:'e1',patch:{settings:{gamma:NaN}}}]){assert.throws(()=>appendPhotoReplay(image,'adjustmentRevision',target,value));assert.deepEqual(image,before);}
 appendPhotoReplay(image,'adjustmentRevision',target,{origin:'e1',patch:{settings:{gamma:1.2},unsetSettings:['black']}});assert.equal(compilePhotoReplay(image).events[0].value.layer.settings.gamma,1.2);assert.equal(image.replay.payloads.p1.layer.settings.gamma,undefined);appendPhotoReplay(image,'delete',target,null);assert.throws(()=>appendPhotoReplay(image,'adjustmentCreate',target,{layer:before.adjustments[0]}),/reuse/);
});
test('Unactivated legacy disabled descriptors remain unchanged and appearance edits refuse atomically',()=>{
 const image=fresh(),before=structuredClone(image);assert.equal(compilePhotoReplay(image).initial.adjustments[0].nativeIdentity,undefined);assert.throws(()=>appendPhotoReplay(image,'props',target,{enabled:true}),/Activate/);assert.deepEqual(image,before);assert.throws(()=>appendPhotoReplay(image,'mask',target,{}));assert.deepEqual(image,before);
});

test('Recorded adjustment controls emit activation, independent source revisions, timed masks/properties and typed copies atomically',()=>{
 const {recordPhotoReplay}=require('../src/photo-replay.mjs'),image=fresh();let previous=structuredClone(image);image.adjustments[0].value=100;recordPhotoReplay(previous,image,{sourceRevision:target});assert.deepEqual(image.replay.events.map(event=>event.kind),['adjustmentActivate','adjustmentRevision']);assert.equal(image.adjustments[0].nativeIdentity,1);
 previous=structuredClone(image);image.adjustments[0].enabled=true;image.adjustments[0].mask.push({points:[{x:2,y:2}],size:1});recordPhotoReplay(previous,image);assert.deepEqual(image.replay.events.slice(-2).map(event=>event.kind),['props','mask']);
 previous=structuredClone(image);image.adjustments.push({...structuredClone(image.adjustments[0]),id:'copy'});recordPhotoReplay(previous,image);assert.equal(image.replay.events.at(-1).kind,'adjustmentCreate');previous=structuredClone(image);image.adjustments[0].value=150;recordPhotoReplay(previous,image,{sourceRevision:target});assert.equal(compilePhotoReplay(image).events.find(event=>event.event.kind==='adjustmentCreate').value.layer.value,100);
 const hidden=fresh(),before=structuredClone(hidden);hidden.adjustments=[];recordPhotoReplay(before,hidden);assert.equal(hidden.replay.events.at(-1).kind,'delete');
});

test('Typed relational adjustment errors refuse before publication, while disabled legacy reordering activates identity at that event',()=>{
 const {recordPhotoReplay}=require('../src/photo-replay.mjs'),image={source:'retained',adjustments:[{id:'tone',kind:'Levels',enabled:false,settings:{black:0,white:255}}],pixelLayers:[{id:'paint',strokes:[]}],layerOrder:['adjustment:tone','pixel:paint']};beginPhotoReplay(image,'a'.repeat(64));let before=structuredClone(image);image.layerOrder.reverse();recordPhotoReplay(before,image);assert.deepEqual(image.replay.events.map(event=>event.kind),['adjustmentActivate','order']);assert.equal(image.adjustments[0].nativeIdentity,1);
 before=structuredClone(image);assert.throws(()=>appendPhotoReplay(image,'adjustmentRevision',target,{origin:'initial',patch:{settings:{black:250,white:10}}}),/black point/);assert.deepEqual(image,before);
 const invalid=structuredClone(image);invalid.adjustments[0].settings={black:250,white:10};const journal=structuredClone(invalid.replay);assert.throws(()=>recordPhotoReplay(image,invalid,{sourceRevision:target}),/black point/);assert.deepEqual(invalid.replay,journal);
});

test('Typed adjustment identity and copied parent-mask ownership cannot be smuggled through generic creation',()=>{
 const image={source:'retained',adjustments:[{id:'tone',kind:'Exposure',value:0,nativeIdentity:1,mask:[{points:[{x:2,y:2}],size:1}],nativePlacement:{above:{kind:'native',id:7},position:'into'}}]};beginPhotoReplay(image,'a'.repeat(64));const before=structuredClone(image),copy={...structuredClone(image.adjustments[0]),id:'copy',nativePlacement:{above:{kind:'adjustment',id:'tone'},parent:7}};
 assert.throws(()=>appendPhotoReplay(image,'create',{kind:'adjustment',id:'copy'},{layer:copy}),/typed creation/);assert.deepEqual(image,before);assert.throws(()=>appendPhotoReplay(image,'adjustmentCreate',{kind:'adjustment',id:'copy'},{layer:copy}),/inherited mask movement/);assert.deepEqual(image,before);
});

test('Typed adjustment creation participates in retained placement before its transaction stacking event',()=>{
 const {photoPlacementStack}=require('../src/photo-placement.mjs'),{recordPhotoReplay}=require('../src/photo-replay.mjs'),image={source:'retained',adjustments:[]};beginPhotoReplay(image,'a'.repeat(64));const before=structuredClone(image);image.adjustments.push({id:'tone',kind:'Exposure',value:0,enabled:true,mask:[]});image.layerOrder=['adjustment:tone'];recordPhotoReplay(before,image);assert.deepEqual(photoPlacementStack(image).map(row=>row.key),['adjustment:tone']);assert.deepEqual(image.replay.events.map(event=>event.kind),['adjustmentCreate','order']);
});

test('Generated adjustment deletion keeps previously recorded filter lifetimes admitted',()=>{
 const {createScenePhotoFilter}=require('../src/photo-filter-source.mjs'),{deletePhotoLayer}=require('../src/photo-delete.mjs'),{recordPhotoReplay}=require('../src/photo-replay.mjs'),image={source:'retained',adjustments:[]};createScenePhotoFilter(image,{id:'blur',label:'Gaussian blur',settings:{radius:1}},{sourceHash:'a'.repeat(64)});const before=structuredClone(image);image.adjustments.push({id:'tone',kind:'Exposure',value:100});recordPhotoReplay(before,image,{styleEvents:true,filterLifetimes:true});deletePhotoLayer(image,'adjustment','tone');assert.equal(image.adjustments.length,0);assert.equal(image.operations[0].id,'blur');assert.equal(image.replay.events.at(-1).kind,'order');compilePhotoReplay(image,{styles:true,filters:true});
});
