const assert=require('node:assert/strict'),{encode,decode}=require('fast-png');
function canonicalCoverage(source){
 if(source===undefined||source===null)return source;
 const bytes=Buffer.isBuffer(source)?source:Buffer.from(source.replace(/^data:image\/png;base64,/,''),'base64'),image=decode(bytes);
 assert.equal(image.depth,8,'Compare original eight-bit coverage values.');assert.equal(image.channels,4,'Read selection coverage from its RGBA alpha channel.');
 const data=new Uint8Array(image.width*image.height*4);
 for(let i=0;i<image.width*image.height;i++)data.set([255,255,255,image.data[i*4+3]],i*4);
 return 'data:image/png;base64,'+Buffer.from(encode({width:image.width,height:image.height,channels:4,depth:8,data})).toString('base64');
}
async function selectionCoverage(page,requested){
 const source=await page.evaluate(async supplied=>{
  const photo=window.canvasDesktop.photo,image=photo.editor.activeImage(),stamp=JSON.stringify(image),selection=supplied===undefined?photo.state.imageSelection:supplied;if(!selection)return undefined;
  if(selection.source&&selection.coverageSource)throw Error('Retain one authoritative coverage binding in the fixture.');
  if(selection.source)return selection.source;
  if(!selection.coverageSource)throw Error('Retain a legacy mask or native coverage reference before checking its pixels.');
  const result=await window.tool.request('photo',{action:'coverage-preview',coverageSource:selection.coverageSource,graph:structuredClone(photo.editor.activeImage())});
  if(result.width!==selection.width||result.height!==selection.height)throw Error('Use an original-resolution native scalar oracle for coverage larger than the bounded display preview.');
  if(photo.editor.activeImage()!==image||JSON.stringify(image)!==stamp||supplied===undefined&&photo.state.imageSelection!==selection)throw Error('Wait for the current selection before checking its coverage.');
  return 'data:'+result.mime+';base64,'+result.base64;
 },requested);
 return canonicalCoverage(source);
}
async function selectionAlpha(page,x,y){
 const source=await selectionCoverage(page);assert(source,'Select native coverage before checking its alpha.');
 const image=decode(Buffer.from(source.split(',')[1],'base64'));x=Math.trunc(x);y=Math.trunc(y);
 assert(x>=0&&x<image.width&&y>=0&&y<image.height,'Check coverage coordinates inside the original mask.');
 return image.data[(y*image.width+x)*4+3];
}
module.exports={canonicalCoverage,selectionCoverage,selectionAlpha};
