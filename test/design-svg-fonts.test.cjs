const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
test('SVG font embedding retains variable ranges and static face weights',async()=>{
 const exports={},uses=[{family:'Variable'},{family:'Static'}],families={Variable:{family:'Variable',variants:[{weight:400,weight_range:[100,900],style:'normal',url:'variable'}]},Static:{family:'Static',variants:[{weight:700,style:'italic',url:'static'}]}},fetched=[];
 const modules={'../docOps':{fontsInObjects:()=>uses},'./svgEmbed':{blobToDataUrl:async()=> 'data:font/woff2;base64,AA=='}};
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../vendor/doory/frontend/src/editor/engine/export/svgFonts.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports,require(name){assert(name in modules,'Add the actual SVG font helper dependency to this isolated descriptor fixture: '+name);return modules[name];},fetch:async url=>{fetched.push(url);return{ok:true,blob:async()=>new Blob(['descriptor fixture'])};}});
 const svg=await exports.embedFontFaces('<svg><defs></defs></svg>',[],async family=>families[family]);assert(svg.includes('font-weight:100 900;font-style:normal'));assert(svg.includes('font-weight:700;font-style:italic'));assert.deepEqual(fetched,['variable','static']);
});

test('Composed SVG font ownership refuses missing or oversized resources and retains exact face bytes',async()=>{
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../vendor/doory/frontend/src/editor/engine/export/svgFonts.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const load=fetch=>{const exports={},modules={'../docOps':{fontsInObjects:()=>[{family:'Exact fixture'}]},'./svgEmbed':{blobToDataUrl:async blob=>'data:font/woff2;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')}};vm.runInNewContext(code,{exports,TextEncoder,Blob,fetch,require(name){assert(name in modules);return modules[name];}});return exports.embedFontFaces;},family={family:'Exact fixture',variants:[{weight:400,weight_range:[100,900],style:'normal',url:'owned-local'}]},svg='<svg><defs></defs></svg>',fetch=async()=>new Response('exact fixture bytes');
 await assert.rejects(load(fetch)(svg,[],async()=>null,{strict:true,maxBytes:10000}),/Restore the exact/);
 await assert.rejects(load(async()=>new Response('',{status:404}))(svg,[],async()=>family,{strict:true,maxBytes:10000}),/Restore the exact/);
 await assert.rejects(load(fetch)(svg,[],async()=>family,{strict:true,maxBytes:40}),/markup and embedded fonts/);
 let canceled=false;const big=()=>new Response(new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(1024*1024));},cancel(){canceled=true;}}));await assert.rejects(load(big)(svg,[],async()=>family,{strict:true,maxBytes:64*1024*1024}),/eight MiB/);assert(canceled,'Cancel the owned font stream as soon as its byte bound is exceeded.');
 const output=await load(fetch)(svg,[],async()=>family,{strict:true,maxBytes:10000});assert(output.includes('font-weight:100 900'));assert(output.includes(Buffer.from('exact fixture bytes').toString('base64')),'Keep the exact authorized face data instead of substituting another font.');
});
