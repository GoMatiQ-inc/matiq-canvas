const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=()=>fs.readFileSync(process.env.CANVAS_VECTOR_JOURNEY_SOURCE||require.resolve('./fixtures/vector-journey.cjs'),'utf8');
async function textGradient({rejectGradient=false}={}){
 const file=source(),start=file.indexOf(" await choose('Text');",file.indexOf('async function vectorJourney(')),end=file.indexOf(" await page.locator('.photo-depth-menu').getByRole('button',{name:'Layer',exact:true}).click();await page.getByRole('button',{name:'Layer styles'",start);
 assert(start>=0&&end>start,'Keep the real text/gradient gesture segment available to this sequencing regression.');
 const graph={id:'photo',vectorLayers:[{id:'shape'}],operations:[]},state={scopeImage:'photo',tool:'move',nativePreview:{source:'original'},selectedVector:'shape'},context={state,editor:{activeImage:()=>graph}},events=[],points=[];let pending,undo,redo,boxReads=0,status='';
 const nativeReady=async()=>{events.push('ready');if(pending){pending();pending=null;}};
 const choose=async name=>{assert(!pending,'Settle the previous real edit before changing tools.');state.tool=name==='Text'?'text':'gradient';};
 const page={
  getByRole:(role,{name})=>({fill:async value=>{assert(!pending,'Wait for the preceding native text edit before starting the next input.');events.push('fill:'+name);pending=()=>{const text=graph.vectorLayers[1];if(name==='Vector text')text.text=value;else text.size=Number(value);};},press:async key=>assert.equal(key,'Tab')}),
  locator:selector=>({boundingBox:async()=>{assert.equal(selector,'#artboard');boxReads++;return {x:100,y:200,width:100,height:80};},innerText:async()=>status}),
  evaluate:async fn=>fn(),
  waitForFunction:async(fn,arg)=>assert(fn(arg),'The actual fixture predicate must observe its new committed operation.'),
  mouse:{click:async()=>{graph.vectorLayers.push({id:'text',text:'Your text',size:48});state.selectedVector='text';pending=()=>{};},move:async(x,y)=>{points.push({x,y});},down:async()=>{assert(!pending,'Native edits must settle before the pointer starts.');events.push('down');},up:async()=>{if(rejectGradient){status='Keep non-style operation lifetimes unchanged until their native interpreter is connected.';return;}undo={operations:structuredClone(graph.operations),frame:state.nativePreview.source};graph.operations.push({id:'gradient',label:'Gradient',tool:'gradient',geometry:{points:structuredClone(points),rect:{w:72,h:40}}});state.nativePreview.source='gradient-native';events.push('gradient');}},
  keyboard:{press:async key=>{if(key==='Control+z'){redo={operations:structuredClone(graph.operations),frame:state.nativePreview.source};graph.operations=structuredClone(undo.operations);state.nativePreview.source=undo.frame;}else{assert.equal(key,'Control+Shift+z');graph.operations=structuredClone(redo.operations);state.nativePreview.source=redo.frame;}}}
 };
 const sandbox={assert,structuredClone,page,nativeReady,choose,box:{x:-1000,y:-1000},window:{canvasDesktop:{photo:context}}};vm.createContext(sandbox);
 await vm.runInContext('(async()=>{'+file.slice(start,end)+'})()',sandbox);
 return {graph,state,events,boxReads,points};
}
test('Actual vector fixture settles each text edit, reads live gradient geometry and preserves native undo/redo assertions',async()=>{
 const result=await textGradient();assert.equal(result.graph.vectorLayers[1].text,'Canvas café');assert.equal(result.graph.vectorLayers[1].size,16);assert.equal(result.boxReads,2);assert.deepEqual(result.points,[{x:108,y:208},{x:180,y:248}]);assert.equal(result.state.nativePreview.source,'gradient-native');assert.equal(result.graph.operations.length,1);
});
test('Actual vector fixture reports a refused gradient with actionable native state instead of claiming success',async()=>{
 await assert.rejects(textGradient({rejectGradient:true}),error=>/Gradient gesture failed/.test(error.message)&&/Keep non-style operation lifetimes unchanged/.test(error.message)&&!!error.cause);
});

test('Actual stale-mask gesture loop settles each preceding mask action before starting another stroke',async()=>{
 const file=source(),start=file.indexOf(" for(const tool of ['Brush','Pencil','Mixer brush','Color replacement'])"),end=file.indexOf("\n await choose('Brush');",start);assert(start>=0&&end>start);
 const state={paintTarget:'mask'},events=[];let status='Editing layer mask.',pendingReset;
 const choose=async tool=>{assert(!pendingReset,'Settle the preceding mask action before choosing the next stroke.');events.push(tool);},ready=async()=>{},count=async()=>[1,1],at=async()=>({x:40,y:20});
 const page={locator:()=>({}),mouse:{move:async()=>{},down:async()=>assert.equal(state.paintTarget,'mask'),up:async()=>{assert.equal(state.paintTarget,'pixels');status='The photo or selected layer changed during this stroke.';}},evaluate:async fn=>fn(),getByRole:()=>({click:async()=>{pendingReset=()=>{state.paintTarget='mask';status='Editing layer mask.';pendingReset=null;};}})};
 const expect=()=>({toContainText:async wanted=>{if(wanted==='Editing layer mask.'&&pendingReset)pendingReset();assert(status.includes(wanted),status);}});
 const fixtureRequire=require('node:module').createRequire(require.resolve('./fixtures/vector-journey.cjs'));await vm.runInNewContext(file+'; (async()=>{'+file.slice(start,end)+'})()',{module:{exports:{}},require:name=>name==='playwright/test'?{expect}:fixtureRequire(name),page,choose,ready,count,at,setting:async(name,value)=>{assert.equal(name,'Brush size');assert.equal(value,'8');},window:{canvasDesktop:{photo:{state}}}});assert.deepEqual(events,['Brush','Pencil','Mixer brush','Color replacement']);assert.equal(pendingReset,null);
});
