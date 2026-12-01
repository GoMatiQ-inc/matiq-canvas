const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
async function fixture(simulated=false){
 const fetched=[],formats=[],adapter={},bridge={async request(action){if(action==='context')return {simulated};throw Error('Unexpected fixture bridge action: '+action);}};
 const source=fs.readFileSync(path.join(__dirname,'../../src/native-print.ts'),'utf8'),script=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,exports={};
 vm.runInNewContext(script,{exports,require(name){if(name==='./local-adapter')return {bridge,userFonts:async()=>[]};if(name.endsWith('/registry'))return {exportFormats:{register(format){formats.push(format);}}};return {};},location:{href:'file:///canvas/src/index.html'},URL,Blob,DOMException,crypto:require('node:crypto'),fetch:async url=>{fetched.push(url.href);return {ok:false};}});
 await exports.configureNativePrint(adapter);return {adapter,fetched,formats};
}
test('Native print accepts bundled fonts at the actual Vite output location',async()=>{
 const f=await fixture();await assert.rejects(f.adapter.exportPdf({svgPages:[],fonts:[{family:'Anton',url:'file:///canvas/src/design-dist/assets/anton.woff2'}]}),/exact print font is missing/);assert.deepEqual(f.fetched,['file:///canvas/src/design-dist/assets/anton.woff2']);
});
test('Native print does not read unselected local files or remote font URLs',async()=>{
 for(const url of ['file:///private/unselected.ttf','file:///canvas/src/design-dist/assets/../../../../unselected.ttf','https://example.com/font.woff2']){
  const f=await fixture();await assert.rejects(f.adapter.exportPdf({svgPages:[],fonts:[{family:'Blocked',url}]}),/Print fonts must/);assert.equal(f.fetched.length,0);
 }
});
test('Prototype export remains on its simulated renderer path',async()=>{const f=await fixture(true);assert.equal(f.adapter.exportPdf,undefined);assert.equal(f.formats.length,0);});
