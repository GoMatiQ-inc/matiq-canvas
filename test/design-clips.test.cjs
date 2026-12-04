const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),{Polygon,Polyline,Rect,Circle}=require('fabric');
const filename=path.resolve(__dirname,'../src/design-paint.ts'),mod=new Module(filename,module);mod.filename=filename;mod.paths=module.paths;mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const {designDecorations,circlePath}=mod.exports;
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

test('Circle clip geometry retains partial arcs instead of filling the whole circle',()=>{
 const clip=new Circle({radius:24,startAngle:0,endAngle:90,originX:'center',originY:'center',left:0,top:0,strokeWidth:0}),object=new Rect({width:80,height:60,originX:'center',originY:'center',left:0,top:0,strokeWidth:0,clipPath:clip}),path=designDecorations(object,1,()=>assert.fail('Use shared arc geometry.')).clips[0],knots=path.subpaths[0].knots;
 assert(knots.every(k=>k.anchor[0]>=-1e-10&&k.anchor[1]>=-1e-10),'A clockwise first-quadrant arc must not include the opposite half of the circle.');
 assert.deepEqual(knots[0].anchor,[24,0]);assert(Math.abs(knots.at(-1).anchor[0])<1e-10);assert.equal(knots.at(-1).anchor[1],24);
});
test('Shared circle arcs keep stroke endpoints open and reject nonfinite geometry',()=>{
 const arc=circlePath(20,30,160,false);assert.equal(arc.subpaths[0].closed,false);assert.equal(circlePath(20,30,30),null);assert.equal(circlePath(0),null);
 for(const args of [[-1],[Infinity],[20,NaN],[20,0,Infinity]])assert.throws(()=>circlePath(...args),/finite|nonnegative/);
});
