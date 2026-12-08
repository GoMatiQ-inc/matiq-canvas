const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('Model point fixture measures the current canvas again after point controls change its layout',async()=>{
 const source=fs.readFileSync(process.env.CANVAS_MODEL_POINTS_FIXTURE_SOURCE||require.resolve('./fixtures/model-points.cjs'),'utf8'),start=source.indexOf("const view=page.getByLabel("),end=source.indexOf("\n await page.getByRole('spinbutton'",start);assert(start>=0&&end>start);
 let layout=0,reads=0,scrolls=0;const points=[],frames=[{x:100,y:200,width:400,height:300},{x:100,y:240,width:400,height:300}],view={scrollIntoViewIfNeeded:async()=>{scrolls++;},boundingBox:async()=>{reads++;return frames[layout];}};
 const page={getByLabel:()=>view,mouse:{click:async(x,y)=>{const b=frames[layout];points.push({x:(x-b.x)/b.width*1024,y:(y-b.y)/b.height*1024});}},getByText:()=>({}),getByRole:()=>({click:async()=>{layout=1;}})};
 const expect=()=>({toBeDisabled:async()=>{},toBeVisible:async()=>{}});
 await Function('page','expect','assert','apply','return (async()=>{'+source.slice(start,end)+'})()')(page,expect,assert,()=>({}));
 assert.equal(reads,2,'Measure each click after any intervening dialog layout change.');assert.equal(scrolls,2);
 for(const p of points){assert(Math.abs(p.x-81.92)<1e-8);assert(Math.abs(p.y-122.88)<1e-8);}
});
