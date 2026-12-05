const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
test('SVG font embedding retains variable ranges and static face weights',async()=>{
 const exports={},uses=[{family:'Variable'},{family:'Static'}],families={Variable:{family:'Variable',variants:[{weight:400,weight_range:[100,900],style:'normal',url:'variable'}]},Static:{family:'Static',variants:[{weight:700,style:'italic',url:'static'}]}},fetched=[];
 const modules={'../docOps':{fontsInObjects:()=>uses},'./svgEmbed':{blobToDataUrl:async()=> 'data:font/woff2;base64,AA=='}};
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../vendor/doory/frontend/src/editor/engine/export/svgFonts.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports,require(name){assert(name in modules,'Add the actual SVG font helper dependency to this isolated descriptor fixture: '+name);return modules[name];},fetch:async url=>{fetched.push(url);return{ok:true,blob:async()=>new Blob(['descriptor fixture'])};}});
 const svg=await exports.embedFontFaces('<svg><defs></defs></svg>',[],async family=>families[family]);assert(svg.includes('font-weight:100 900;font-style:normal'));assert(svg.includes('font-weight:700;font-style:italic'));assert.deepEqual(fetched,['variable','static']);
});
