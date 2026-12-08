const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {createNativeTransport}=require('./desktop/native-transport.cjs');
test('Owned desktop probe forwards native requests and refuses invocation outside its handler',async()=>{
 const probe=createNativeTransport(),payload={action:'preview-graph'};assert.deepEqual(await probe.deliver(['photo',payload],async(...args)=>args),['photo',payload]);
 assert.throws(()=>probe.evaluate('()=>window.canvasNativeRequest("photo",{})'),/owned native fixture request/);
});
test('Concurrent desktop requests preserve their own IPC handler through asynchronous probes',async()=>{
 const probe=createNativeTransport();probe.evaluate('()=>{window.original=window.canvasNativeRequest;window.canvasNativeRequest=async(...args)=>{await Promise.resolve();return window.original(...args);};}');
 const result=await Promise.all([probe.deliver(['left',1],async(name,value)=>({handler:'first',name,value})),probe.deliver(['right',2],async(name,value)=>({handler:'second',name,value}))]);assert.deepEqual(result,[{handler:'first',name:'left',value:1},{handler:'second',name:'right',value:2}]);
});
test('Actual retained Design transport probe validates source identity before forwarding and restores its handler',async()=>{
 const source=fs.readFileSync(require.resolve('./fixtures/design-raster.cjs'),'utf8'),start=source.indexOf('owned=>{const previous=window.canvasNativeRequest;'),end=source.indexOf(',ownedSource);',start);assert(start>=0&&end>start);
 const probe=createNativeTransport(),owned={id:'retained',sourceHash:'a'.repeat(64)};probe.evaluate(source.slice(start,end),owned);let calls=0;
 const invoke=async()=>{calls++;return {actual:true};},payload=graph=>({scene:{objects:[{graph}]}});
 assert.deepEqual(await probe.deliver(['design-raster',payload({nativeSource:owned})],invoke),{actual:true});assert.equal(calls,1);
 for(const graph of [{nativeSource:{...owned,id:'wrong'}},{nativeSource:owned,source:'data:image/png;base64,display-only'},{nativeSource:{...owned,preview:'data:image/png;base64,display-only'}}])await assert.rejects(probe.deliver(['design-raster',payload(graph)],invoke),/exact retained source identity/);
 assert.equal(calls,1,'Reject invalid Design transport before native execution.');assert.equal(probe.evaluate('()=>window.__retainedSourceTrace.length'),1);
 probe.evaluate('()=>{window.canvasNativeRequest=window.__retainedSourceRequest;delete window.__retainedSourceRequest;delete window.__retainedSourceTrace;}');assert.deepEqual(probe.evaluate('()=>Object.keys(window)'),['canvasNativeRequest']);
});
test('Actual partition protocol fault runs through desktop transport and preserves neighboring request kinds',async()=>{
 const source=fs.readFileSync(require.resolve('./fixtures/warp-vector.cjs'),'utf8'),start=source.indexOf('fault=>{const request=window.canvasNativeRequest;window.__canvasReferenceRequest='),end=source.indexOf(',fault);',start);assert(start>=0&&end>start);
 const probe=createNativeTransport();probe.evaluate(source.slice(start,end),'missing');const reply=()=>({outlines:[{fillParts:[{}],referencePaths:['native-boundary']}]}),out=await probe.deliver(['design-raster',{outlineTargets:[0]}],async()=>reply());assert.equal(out.outlines[0].referencePaths,undefined);
 assert.deepEqual(await probe.deliver(['photo',{}],async()=>reply()),reply());probe.evaluate('()=>{window.canvasNativeRequest=window.__canvasReferenceRequest;delete window.__canvasReferenceRequest;}');assert.deepEqual(probe.evaluate('()=>Object.keys(window)'),['canvasNativeRequest']);
});

test('Nested pattern protocol faults run in the desktop handler and restore their binding',async()=>{
 const source=fs.readFileSync(require.resolve('./fixtures/pattern-vector.cjs'),'utf8'),start=source.indexOf('fault=>{const request=window.canvasNativeRequest;'),end=source.indexOf(',fault);',start);assert(start>=0&&end>start);
 for(const fault of ['missing','identity','dimensions']){const probe=createNativeTransport();probe.evaluate(source.slice(start,end),fault);const reply=()=>({patternTiles:[{id:'native-pattern',width:8}]}),result=await probe.deliver(['design-raster',{outlineTargets:[0]}],async()=>reply());if(fault==='missing')assert.equal(result.patternTiles,undefined);else if(fault==='identity')assert.equal(result.patternTiles[0].id,'unrequested-tile');else assert.equal(result.patternTiles[0].width,4097);assert.deepEqual(await probe.deliver(['photo',{}],async()=>reply()),reply());probe.evaluate('()=>{window.canvasNativeRequest=window.__canvasPatternRequest;delete window.__canvasPatternRequest;}');assert.deepEqual(probe.evaluate('()=>Object.keys(window)'),['canvasNativeRequest']);}
});
