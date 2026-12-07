const {test}=require('node:test'),assert=require('node:assert/strict'),{encode}=require('fast-png');
const {createCoveragePreviews,selectionClip,coverageSelection}=require('../src/photo-coverage-preview.mjs');
const ref=i=>({coverageSource:{version:1,id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),width:8,height:4}});
const preview=()=>({width:8,height:4,mime:'image/png',base64:Buffer.from(encode({width:8,height:4,channels:4,data:new Uint8Array(8*4*4).fill(255)})).toString('base64')});
test('Coverage thumbnails stay outside persistent bindings and deduplicate native reads',async()=>{
 let reads=0,release;const gate=new Promise(resolve=>{release=resolve;}),cache=createCoveragePreviews(async()=>{reads++;await gate;return preview();}),value=ref(1),original=JSON.stringify(value);
 try{const a=cache.ensure(value),b=cache.ensure(structuredClone(value));assert.equal(a,b);release();const url=await a;assert(url.startsWith('blob:'));assert.equal(reads,1);assert.equal(cache.get(value),url);assert.equal(await cache.ensure(value),url);assert.equal(JSON.stringify(value),original);assert.deepEqual(selectionClip(value),value);assert.deepEqual(selectionClip({source:'legacy'}),{selectionSource:'legacy'});assert.equal(cache.get({source:'legacy'}),'legacy');assert.throws(()=>selectionClip({...value,source:'preview'}),/one authoritative/);}finally{cache.dispose();}
});
test('Coverage preview LRU revokes evicted/cleared URLs and rejects malformed geometry',async()=>{
 const cache=createCoveragePreviews(async()=>preview());let oldest,newest;
 try{for(let i=1;i<=9;i++){const url=cache.remember(ref(i),preview());if(i===1)oldest=url;if(i===9)newest=url;}assert.equal(cache.get(ref(1)),undefined);await assert.rejects(fetch(oldest));assert.equal((await fetch(newest)).status,200);assert.throws(()=>cache.remember(ref(10),{...preview(),width:7}),/header|aspect/);assert.throws(()=>cache.remember(ref(10),{...preview(),base64:Buffer.from('not a PNG').toString('base64')}),/header/);cache.clear();await assert.rejects(fetch(newest));assert.equal(cache.get(ref(9)),undefined);}finally{cache.dispose();}
});
test('Closing a coverage cache aborts native preview reads and prevents late URL publication',async()=>{
 let signal,release;const gate=new Promise(resolve=>{release=resolve;}),cache=createCoveragePreviews(async(_value,options)=>{signal=options.signal;await gate;return preview();}),pending=cache.ensure(ref(1));await Promise.resolve();cache.dispose();assert(signal.aborted);release();await assert.rejects(pending,/current Photo workspace|canceled/);assert.equal(cache.get(ref(1)),undefined);
});
test('Coverage publication binds exact source/canvas metadata and never persists a thumbnail',()=>{
 const value=ref(1),frame={width:8,height:4,sourceHash:'a'.repeat(64)},result={...frame,...value,preview:preview()};
 const selected=coverageSelection(result,frame,{imageId:'image',shapes:[]});assert.deepEqual(selected,{imageId:'image',shapes:[],width:8,height:4,...value});assert(!JSON.stringify(selected).includes('base64'));
 assert.throws(()=>coverageSelection(result,{...frame,sourceHash:'c'.repeat(64)}),/Refresh/);assert.throws(()=>coverageSelection(result,{...frame,width:7}),/dimensions/);assert.throws(()=>coverageSelection({...result,coverageSource:{...value.coverageSource,width:7}},frame),/Refresh/);
 assert.equal(coverageSelection(preview(),frame).source,'data:image/png;base64,'+preview().base64);
});
test('Clearing a cache cancels late previews without disabling subsequent native reads',async()=>{
 let release,captured;const gate=new Promise(resolve=>{release=resolve;}),cache=createCoveragePreviews(async(value)=>{captured=value.graph;await gate;return preview();}),graph={source:'original'},pending=cache.ensure(ref(1),graph);graph.source='changed';await Promise.resolve();cache.clear();release();await assert.rejects(pending,/canceled/);assert.deepEqual(captured,{source:'original'});assert.equal(cache.get(ref(1)),undefined);await cache.ensure(ref(2),{source:'next'});assert(cache.get(ref(2)).startsWith('blob:'));cache.dispose();
});

test('Changing the displayed selection aborts obsolete reads and releases their graph snapshots',async()=>{
 const calls=[],releases=[],cache=createCoveragePreviews(async(_value,options)=>{calls.push(options.signal);await new Promise(resolve=>releases.push(resolve));return preview();});
 const first=cache.ensure(ref(1),{source:'first'});await Promise.resolve();const second=cache.ensure(ref(2),{source:'second'});await Promise.resolve();assert(calls[0].aborted);assert(!calls[1].aborted);releases[0]();releases[1]();await assert.rejects(first,/canceled/);await second;assert.equal(cache.get(ref(1)),undefined);assert(cache.get(ref(2)).startsWith('blob:'));cache.dispose();
});
