const {test}=require('node:test'),assert=require('node:assert/strict'),{addChannelTransform,validateChannelTransforms}=require('../src/photo-channels.mjs');
test('Channel transforms retain their position between strokes and copy caller-owned settings',()=>{
 const channel={strokes:[]},settings={transform:'free transform',dx:3,scaleX:120};addChannelTransform(channel,{settings});settings.dx=99;channel.strokes.push({id:'paint'});addChannelTransform(channel,{matrix:[1,0,0,1,0,4],interpolation:'nearest'});assert.deepEqual(channel.transforms.map(t=>t.after),[0,1]);assert.equal(channel.transforms[0].settings.dx,3);assert.equal(validateChannelTransforms(channel).length,2);
});
test('Invalid channel transforms fail before mutation and malformed replay positions refuse',()=>{
 const channel={strokes:[{id:'paint'}]},before=structuredClone(channel);
 for(const action of [{matrix:[0,0,0,0,0,0]},{settings:{transform:'warp'}},{dx:NaN}]){assert.throws(()=>addChannelTransform(channel,action),/invertible|Free Transform|horizontal movement/);assert.deepEqual(channel,before);}
 for(const transforms of [null,{},[{after:-1}],[{after:2}],[{after:1},{after:0}],Array.from({length:4097},()=>({after:0}))])assert.throws(()=>validateChannelTransforms({...channel,transforms}),/saved-channel transforms|4096/);
});
