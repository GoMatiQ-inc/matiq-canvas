const {shapeEditPatch}=require('../photo-shape.mjs');
const {nativeColor}=require('./color.cjs');
function nativeShapeEdit(value,{depth=32,colors=nativeColor}={}){
 const patch=shapeEditPatch(value),paint=value=>{if(value.pattern)return structuredClone(value);if(value.gradient)return {gradient:{...value.gradient,stops:value.gradient.stops.map(([t,color])=>[t,colors(color,depth)]),opacityStops:value.gradient.opacityStops.map(([t,a])=>[t,a/100])}};const rgba=colors(value.color,depth);return [rgba[0],rgba[1],rgba[2],rgba[3]*value.opacity/100];},params={};
 if(Object.hasOwn(patch,'fill'))params.fill=patch.fill===null?null:paint(patch.fill);
 if(Object.hasOwn(patch,'stroke')){params.stroke=patch.stroke===null?null:{...patch.stroke};if(params.stroke?.paint){params.stroke.color=paint(params.stroke.paint);delete params.stroke.paint;}}
 return params;
}
module.exports={nativeShapeEdit};
