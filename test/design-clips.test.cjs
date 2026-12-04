const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),{Polygon,Polyline,Rect}=require('fabric');
const filename=path.resolve(__dirname,'../src/design-paint.ts'),mod=new Module(filename,module);mod.filename=filename;mod.paths=module.paths;mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const {designDecorations}=mod.exports;
const points=[[-30,-18],[30,-18],[30,18],[-30,18],[-30,-18],[-12,-6],[12,-6],[12,6],[-12,6],[-12,-6],[-30,-18]].map(([x,y])=>({x,y}));
for(const [name,Shape] of [['Polygon',Polygon],['Polyline',Polyline]])test(name+' masks retain the selected winding rule and implicit closing edge',()=>{
 const clip=new Shape(points,{originX:'center',originY:'center',fillRule:'evenodd',left:0,top:0,strokeWidth:0}),object=new Rect({width:80,height:60,left:20,top:10,strokeWidth:0,clipPath:clip});
 const path=designDecorations(object,1,()=>assert.fail('Use point geometry directly.')).clips[0];
 assert.equal(path.fillRule,'evenodd');assert.equal(path.subpaths[0].closed,true);assert.equal(path.subpaths[0].knots.length,points.length);
});
test('Nested polygon masks retain independent winding rules through absolute and relative transforms',()=>{
 const nested=new Polygon(points,{left:50,top:40,originX:'center',originY:'center',absolutePositioned:true,fillRule:'evenodd',inverted:true,strokeWidth:0}),clip=new Polygon(points,{left:0,top:0,originX:'center',originY:'center',fillRule:'nonzero',strokeWidth:0,clipPath:nested}),object=new Rect({width:80,height:60,left:100,top:100,angle:25,clipPath:clip});
 const path=designDecorations(object,2,()=>assert.fail('Use point geometry directly.')).clips[0];
 assert.equal(path.fillRule,'nonzero');assert.equal(path.clip.fillRule,'evenodd');assert.equal(path.clip.inverted,true);
 assert.deepEqual(path.clip.subpaths[0].knots[0].anchor,[40,44]);
});
