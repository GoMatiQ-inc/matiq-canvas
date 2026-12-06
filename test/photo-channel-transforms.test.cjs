const {test}=require('node:test'),assert=require('node:assert/strict'),{addChannelTransform,validateChannelTransforms}=require('../src/photo-channels.mjs');
test('Channel transforms retain their position between strokes and copy caller-owned settings',()=>{
 const channel={strokes:[]},settings={transform:'free transform',dx:3,scaleX:120};addChannelTransform(channel,{settings});settings.dx=99;channel.strokes.push({id:'paint'});addChannelTransform(channel,{matrix:[1,0,0,1,0,4],interpolation:'nearest'});assert.deepEqual(channel.transforms.map(t=>t.after),[0,1]);assert.equal(channel.transforms[0].settings.dx,3);assert.equal(validateChannelTransforms(channel).length,2);
});
test('Invalid channel transforms fail before mutation and malformed replay positions refuse',()=>{
 const channel={strokes:[{id:'paint'}]},before=structuredClone(channel);
 for(const action of [{matrix:[0,0,0,0,0,0]},{settings:{transform:'puppet warp'}},{dx:NaN}]){assert.throws(()=>addChannelTransform(channel,action),/invertible|Free Transform|horizontal movement/);assert.deepEqual(channel,before);}
 for(const transforms of [null,{},[{after:-1}],[{after:2}],[{after:1},{after:0}],Array.from({length:4097},()=>({after:0}))])assert.throws(()=>validateChannelTransforms({...channel,transforms}),/saved-channel transforms|4096/);
});

test('Channel projective settings retain editable corner coordinates and reject crossing or unsupported warps',()=>{
 const channel={strokes:[]};for(const settings of [{transform:'perspective',perspectiveX:20},{transform:'distort',tlX:25,trX:75}])addChannelTransform(channel,{settings});
 assert.deepEqual(channel.transforms.map(t=>t.settings.transform),['perspective','distort']);
 for(const settings of [{transform:'distort',tlX:100,trX:0},{transform:'perspective',perspectiveX:80,perspectiveY:80},{transform:'puppet warp'}]){const before=structuredClone(channel);assert.throws(()=>addChannelTransform(channel,{settings}),/non-crossing|finite|Free Transform/);assert.deepEqual(channel,before);}
});

test('Channel mesh settings are copied, retain stroke timing and validate every control point',()=>{
 const {defaultWarpMesh}=require('../src/photo-transform.mjs'),meshPoints=defaultWarpMesh(),channel={strokes:[{}]};addChannelTransform(channel,{settings:{transform:'warp',warpStyle:'custom',meshPoints}});meshPoints[0][0]=99;assert.equal(channel.transforms[0].settings.meshPoints[0][0],0);assert.equal(channel.transforms[0].after,1);
 for(const points of [[],Array(16).fill([NaN,0]),Array(16).fill([1001,0])])assert.throws(()=>addChannelTransform(channel,{settings:{transform:'warp',warpStyle:'custom',meshPoints:points}}),/sixteen finite/);
});

test('Original component nudges validate and join the ordered journal without mutating invalid drafts',()=>{
 const {addBaseComponentMove}=require('../src/photo-channels.mjs'),image={strokes:[]};addBaseComponentMove(image,'red',10,0);assert.deepEqual(image.nativeEdits,[{kind:'moveComponent',layer:'base',component:'red',dx:10,dy:0}]);const before=structuredClone(image);
 for(const [color,dx,dy]of [['cyan',1,0],['red',0.5,0],['blue',NaN,0],['green',100001,0]]){assert.throws(()=>addBaseComponentMove(image,color,dx,dy));assert.deepEqual(image,before);}assert.throws(()=>addBaseComponentMove({...image,locked:true},'red',1,0),/Unlock/);
});
