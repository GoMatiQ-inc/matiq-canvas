const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),{Color,Gradient,Rect}=require('fabric');
const file=path.resolve(__dirname,'../vendor/doory/frontend/src/editor/engine/export/svgGradients.ts'),mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {normalizeSvgGradientOpacity}=mod.exports;
test('Detached SVG gradients retain multiplied stop opacity, coordinates and source records',()=>{
 for(const type of ['linear','radial']){
  const stops=[{offset:0,color:'rgba(255,0,0,0.5)',opacity:.5},{offset:1,color:'#0033ff',opacity:.85}],original=structuredClone(stops),gradient=new Gradient({type,gradientUnits:'percentage',coords:type==='linear'?{x1:0,y1:0,x2:1,y2:0}:{x1:.5,y1:.5,r1:0,x2:.5,y2:.5,r2:.7},colorStops:stops}),coords=structuredClone(gradient.coords),id=gradient.id,rect=new Rect({width:220,height:110});
  try{normalizeSvgGradientOpacity(gradient);assert.equal(new Color(gradient.colorStops[0].color).getAlpha(),.25);assert.equal(new Color(gradient.colorStops[1].color).getAlpha(),.85);assert.deepEqual(gradient.coords,coords);assert.equal(gradient.id,id);assert.deepEqual(stops,original);const svg=gradient.toSVG(rect);assert(svg.includes('stop-color:rgba(255,0,0,0.25)'));assert(svg.includes('stop-color:rgba(0,51,255,0.85)'));normalizeSvgGradientOpacity(gradient);assert.equal(gradient.toSVG(rect),svg);}finally{rect.dispose();}
 }
});
test('Invalid retained gradient opacity refuses atomically and opaque gradients remain unchanged',()=>{
 for(const opacity of [-1,2,NaN]){const gradient=new Gradient({type:'linear',coords:{x1:0,y1:0,x2:1,y2:0},colorStops:[{offset:0,color:'red',opacity:.5},{offset:1,color:'blue',opacity}]}),before=structuredClone(gradient.colorStops);assert.throws(()=>normalizeSvgGradientOpacity(gradient),/between zero and one/);assert.deepEqual(gradient.colorStops,before);}
 const gradient=new Gradient({type:'linear',coords:{x1:0,y1:0,x2:1,y2:0},colorStops:[{offset:0,color:'red'},{offset:1,color:'blue'}]}),stops=gradient.colorStops;normalizeSvgGradientOpacity(gradient);assert.equal(gradient.colorStops,stops);for(const value of [null,'red',{}])normalizeSvgGradientOpacity(value);
});

test('PDF refuses unproven working-color gradient transparency and keeps opaque/zero-alpha vectors',()=>{
 for(const colorStops of [[{offset:0,color:'red',opacity:.2},{offset:1,color:'blue',opacity:.85}],[{offset:0,color:'rgba(255,0,0,0.5)'},{offset:1,color:'blue'}]]){
  const gradient=new Gradient({type:'linear',coords:{x1:0,y1:0,x2:1,y2:0},colorStops}),before=structuredClone(gradient.colorStops);assert.throws(()=>normalizeSvgGradientOpacity(gradient,'pdf'),/PDF cannot yet preserve this gradient's transparency and working colors/);assert.deepEqual(gradient.colorStops,before);
 }
 for(const opacity of [0,1]){const gradient=new Gradient({type:'linear',coords:{x1:0,y1:0,x2:1,y2:0},colorStops:[{offset:0,color:'red',opacity},{offset:1,color:'blue',opacity}]});normalizeSvgGradientOpacity(gradient,'pdf');assert(gradient.colorStops.every(stop=>new Color(stop.color).getAlpha()===opacity));}
});

test('Verified native analytic PDF context folds alpha only on its detached gradient',()=>{
 const stops=[{offset:0,color:'rgba(64,176,112,.5)',opacity:.4},{offset:1,color:'#d05090',opacity:.8}],before=structuredClone(stops),gradient=new Gradient({type:'linear',coords:{x1:0,y1:0,x2:1,y2:0},colorStops:stops});normalizeSvgGradientOpacity(gradient,'pdf-analytic');assert.equal(new Color(gradient.colorStops[0].color).getAlpha(),.2);assert.equal(new Color(gradient.colorStops[1].color).getAlpha(),.8);assert.deepEqual(stops,before);
});
