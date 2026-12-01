const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
async function fixture(simulated=false,success=false){
 const fetched=[],formats=[],requests=[],adapter={},bridge={async request(action){if(action==='context')return {simulated};if(success&&action==='print'){requests.push(arguments[1]);return {base64:''};}throw Error('Unexpected fixture bridge action: '+action);}};
 const source=fs.readFileSync(path.join(__dirname,'../../src/native-print.ts'),'utf8'),script=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,exports={};
 vm.runInNewContext(script,{exports,require(name){if(name.endsWith('source-sans.woff2?url'))return {default:'./design-dist/assets/source-sans.woff2'};if(name.endsWith('source-serif.woff2?url'))return {default:'./design-dist/assets/source-serif.woff2'};if(name==='./local-adapter')return {bridge,userFonts:async()=>[]};if(name.endsWith('/registry'))return {exportFormats:{register(format){formats.push(format);}}};return {};},location:{href:'file:///canvas/src/index.html'},URL,Blob,DOMException,atob,btoa,crypto:require('node:crypto'),fetch:async url=>{fetched.push(url.href);return {ok:success,blob:async()=>new Blob(['fixture'])};}});
 await exports.configureNativePrint(adapter);return {adapter,fetched,formats,requests};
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

test('Only the exact SDK editorial font URLs receive bundled aliases',async()=>{
 for(const [family,file,expected] of [['Source Sans 3','source-sans',true],['Source Serif 4','source-serif',true],['Source Sans 3','anton',false],['Unselected alias','source-sans',false]]){
  const f=await fixture(false,true);await f.adapter.exportPdf({svgPages:[],fonts:[{family,url:'file:///canvas/src/design-dist/assets/'+file+'.woff2'}]});assert.equal(f.requests[0].input.fonts[0].alias,expected);
 }
});
