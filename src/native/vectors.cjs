const {nativeColor}=require('./color.cjs');
const {number}=require('./paint.cjs');
function vectorColor(value,fallback,depth){value=value??fallback;if(value==='none')return null;if(typeof value!=='string'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value))throw Error('Choose a hexadecimal vector fill or stroke color.');return nativeColor(value,depth);}
function nativeVector(layer,{depth=32}={}){
 const color=(value,fallback)=>vectorColor(value,fallback,depth);
 if(!layer||!['shape','path'].includes(layer.type))throw Error('Native editable text needs its font integration. Keep the text layer retained; shape and path layers can Apply now.');
 const n=(key,fallback,min=-100000,max=100000)=>number(layer[key],fallback,min,max,'vector '+key);
 const x=n('x',0),y=n('y',0),w=n('w',1,0.001),h=n('h',1,0.001),angle=n('rotation',0)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 const transform=[c,s,-s,c,x+w/2-c*w/2+s*h/2,y+h/2-s*w/2-c*h/2];
 const params={name:layer.name||'Vector layer',fill:color(layer.fill,'#243d2d')};
 const strokeWidth=n('strokeWidth',0,0,2000);if(strokeWidth)params.stroke={width:strokeWidth,color:color(layer.stroke,layer.fill||'#243d2d'),cap:'butt',join:'miter'};
 if(layer.type==='path'){
  if(!Array.isArray(layer.points)||layer.points.length<2||layer.points.length>10000)throw Error('Use a vector path with 2–10000 finite points.');
  const points=layer.points.map(p=>[number(p.x,undefined,-100000,100000,'path X'),number(p.y,undefined,-100000,100000,'path Y')]);
  const knots=[{anchor:points[0]}];
  if(layer.curved&&points.length>2){
   let start=points[0];
   for(let i=1;i<points.length-1;i++){
    const control=points[i],next=points[i+1],end=[(control[0]+next[0])/2,(control[1]+next[1])/2];
    knots.at(-1).out=start.map((v,j)=>v+(control[j]-v)*2/3);
    knots.push({anchor:end,in:end.map((v,j)=>v+(control[j]-v)*2/3)});start=end;
   }
   knots.push({anchor:points.at(-1)});
  }else knots.push(...points.slice(1).map(anchor=>({anchor})));
  params.kind='path';params.path={subpaths:[{closed:!!layer.closed,knots}]};params.fill=layer.closed?color(layer.fill,'none'):null;
  params.stroke={width:strokeWidth||3,color:color(layer.stroke,'#243d2d'),cap:'butt',join:'miter'};
 }else if(['triangle','polygon','star','customShape'].includes(layer.shape)){
  const sides=layer.shape==='triangle'?3:n('sides',5,3,100);if(!Number.isInteger(sides))throw Error('Choose a whole number of polygon sides.');
  const count=layer.shape==='star'?sides*2:sides,inset=n('inset',50,0,100)/100;
  params.kind='path';params.path={subpaths:[{closed:true,knots:Array.from({length:count},(_,i)=>{const a=-Math.PI/2+i*Math.PI*2/count,r=layer.shape==='star'&&i%2?inset:1;return [w/2+Math.cos(a)*w/2*r,h/2+Math.sin(a)*h/2*r];})}]};
 }else if(layer.shape==='line'){
  params.kind='path';params.path={subpaths:[{closed:false,knots:[[0,0],[w,h]]}]};params.fill=null;params.stroke={width:strokeWidth||3,color:color(layer.fill,'#243d2d'),cap:'butt',join:'miter'};
 }else if(layer.shape==='ellipse'){params.kind='ellipse';params.rect=[0,0,w,h];}
 else if(!layer.shape||layer.shape==='rect'||layer.shape==='roundedRect'){params.kind=layer.radius?'roundedRect':'rect';params.rect=[0,0,w,h];params.radii=n('radius',0,0,Math.min(w,h)/2);}
 else throw Error('Connect the '+layer.shape+' vector geometry before applying it.');
 return {params,transform,opacity:n('opacity',100,0,100)/100,visible:layer.visible!==false,locked:!!layer.locked};
}
module.exports={nativeVector};
