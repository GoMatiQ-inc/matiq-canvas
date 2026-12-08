const {test}=require('node:test'),assert=require('node:assert/strict'),{addChannelTransform,validateChannelTransforms}=require('../src/photo-channels.mjs');
test('Channel transforms retain their position between strokes and copy caller-owned settings',()=>{
 const channel={strokes:[]},settings={transform:'free transform',dx:3,scaleX:120};addChannelTransform(channel,{settings});settings.dx=99;channel.strokes.push({id:'paint'});addChannelTransform(channel,{matrix:[1,0,0,1,0,4],interpolation:'nearest'});assert.deepEqual(channel.transforms.map(t=>t.after),[0,1]);assert.equal(channel.transforms[0].settings.dx,3);assert.equal(validateChannelTransforms(channel).length,2);
});
test('Invalid channel transforms fail before mutation and malformed replay positions refuse',()=>{
 const channel={strokes:[{id:'paint'}]},before=structuredClone(channel);
 for(const action of [{matrix:[0,0,0,0,0,0]},{settings:{transform:'puppet warp'}},{dx:NaN}]){assert.throws(()=>addChannelTransform(channel,action),/invertible|Free Transform|Puppet Warp|horizontal movement/);assert.deepEqual(channel,before);}
 for(const transforms of [null,{},[{after:-1}],[{after:2}],[{after:1},{after:0}],Array.from({length:4097},()=>({after:0}))])assert.throws(()=>validateChannelTransforms({...channel,transforms}),/saved-channel transforms|4096/);
});

test('Channel projective settings retain editable corner coordinates and reject crossing or unsupported warps',()=>{
 const channel={strokes:[]};for(const settings of [{transform:'perspective',perspectiveX:20},{transform:'distort',tlX:25,trX:75}])addChannelTransform(channel,{settings});
 assert.deepEqual(channel.transforms.map(t=>t.settings.transform),['perspective','distort']);
 for(const settings of [{transform:'distort',tlX:100,trX:0},{transform:'perspective',perspectiveX:80,perspectiveY:80},{transform:'puppet warp'}]){const before=structuredClone(channel);assert.throws(()=>addChannelTransform(channel,{settings}),/non-crossing|finite|Free Transform|Puppet Warp/);assert.deepEqual(channel,before);}
});

test('Channel mesh settings are copied, retain stroke timing and validate every control point',()=>{
 const {defaultWarpMesh}=require('../src/photo-transform.mjs'),meshPoints=defaultWarpMesh(),channel={strokes:[{}]};addChannelTransform(channel,{settings:{transform:'warp',warpStyle:'custom',meshPoints}});meshPoints[0][0]=99;assert.equal(channel.transforms[0].settings.meshPoints[0][0],0);assert.equal(channel.transforms[0].after,1);
 for(const points of [[],Array(16).fill([NaN,0]),Array(16).fill([1001,0])])assert.throws(()=>addChannelTransform(channel,{settings:{transform:'warp',warpStyle:'custom',meshPoints:points}}),/sixteen finite/);
});

test('Original component nudges validate and join the ordered journal without mutating invalid drafts',()=>{
 const {addBaseComponentMove}=require('../src/photo-channels.mjs'),image={strokes:[]};addBaseComponentMove(image,'red',10,0);assert.deepEqual(image.nativeEdits,[{kind:'moveComponent',layer:'base',component:'red',dx:10,dy:0}]);const before=structuredClone(image);
 for(const [color,dx,dy]of [['cyan',1,0],['red',0.5,0],['blue',NaN,0],['green',100001,0]]){assert.throws(()=>addBaseComponentMove(image,color,dx,dy));assert.deepEqual(image,before);}assert.throws(()=>addBaseComponentMove({...image,locked:true},'red',1,0),/Unlock/);
});

test('Pixel component moves retain stroke and mask order while refusing new locked edits',()=>{
 const {addPixelComponentMove}=require('../src/photo-channels.mjs'),pixel={id:'p',strokes:[{}],mask:[{},{}]},image={pixelLayers:[pixel]};addPixelComponentMove(image,'p','green',3,-2);assert.deepEqual(pixel.moves,[{after:1,afterMask:2,component:'green',dx:3,dy:-2}]);const before=structuredClone(image);
 for(const args of [['missing','red',1,0],['p','cyan',1,0],['p','red',.5,0]]){assert.throws(()=>addPixelComponentMove(image,...args));assert.deepEqual(image,before);}pixel.locked=true;assert.throws(()=>addPixelComponentMove(image,'p','red',1,0),/Unlock/);assert.deepEqual(pixel.moves,before.pixelLayers[0].moves);
});
test('Pixel component replay rejects mixed geometry and invalid component parameters',()=>{
 const {validateGraph}=require('../src/native/graph.cjs'),pixel={id:'p',strokes:[],moves:[]},source='data:image/png;base64,'+Buffer.from(require('fast-png').encode({width:1,height:1,channels:4,data:new Uint8Array([0,0,0,255])})).toString('base64');assert.doesNotThrow(()=>validateGraph({source,pixelLayers:[pixel]}));
 for(const move of [{after:0,component:'cyan',dx:1,dy:0},{after:0,component:'red',dx:.5,dy:0},{after:0,component:'red',dx:1,dy:0,matrix:[1,0,0,1,0,0]}])assert.throws(()=>validateGraph({source,pixelLayers:[{...pixel,moves:[move]}]}));
});

test('Imported component moves preserve copied identities and refuse locked ancestors and non-raster targets',()=>{
 const {addImportedComponentMove}=require('../src/photo-channels.mjs'),{duplicateImportedLayer}=require('../src/photo-imported-layers.mjs'),image={importedLayers:[{id:1,name:'Parent',kind:'Group',parent:null},{id:2,name:'Ink',kind:'Pixel',parent:1},{id:3,name:'Text',kind:'Type',parent:null}]};
 duplicateImportedLayer(image,2);const id=image.nativeTarget;addImportedComponentMove(image,id,'blue',2,0);assert.equal(image.nativeEdits.at(-1).layer,id);const before=structuredClone(image);assert.throws(()=>addImportedComponentMove(image,3,'red',1,0),/raster/);assert.deepEqual(image,before);
 image.nativeLayerChanges=[{id:1,locked:true}];const locked=structuredClone(image);assert.throws(()=>addImportedComponentMove(image,id,'red',1,0),/Unlock Parent/);assert.deepEqual(image,locked);
});

test('Saved-channel Puppet pins retain editable geometry and reject invalid settings before mutation',()=>{
 const pins=[{src:[25,50],dst:[35,50],rotate:null,depth:2}],channel={strokes:[{}]};addChannelTransform(channel,{settings:{transform:'puppet warp',puppetPins:pins,puppetMode:'rigid',puppetDensity:'fewer',puppetExpansion:0}});pins[0].dst[0]=99;assert.equal(channel.transforms[0].settings.puppetPins[0].dst[0],35);assert.equal(channel.transforms[0].after,1);
 for(const settings of [{puppetPins:[]},{puppetPins:[{src:[0,0],dst:[1,1],depth:.5}]},{puppetPins:[{src:[NaN,0],dst:[1,1]}]},{puppetMode:'other',puppetPins:[{src:[0,0],dst:[1,1]}]}]){const before=structuredClone(channel);assert.throws(()=>addChannelTransform(channel,{settings:{transform:'puppet warp',...settings}}));assert.deepEqual(channel,before);}
});
