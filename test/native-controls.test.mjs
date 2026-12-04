import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Rect,Point} from 'fabric';
import {attachNativeControls} from '../src/native-controls.mjs';
function fixture(extra={}){
 const events=[],canvas={viewportTransform:[1,0,0,1,0,0],uniformScaling:true,uniScaleKey:'shiftKey',getZoom:()=>1,getRetinaScaling:()=>1,fire(name,payload){events.push({name,payload});}};
 const object=new Rect({width:20,height:30,strokeWidth:0,left:100,top:100,originX:'center',originY:'center',...extra});object.canvas=canvas;object.setCoords();
 const original={controls:object.controls,calcOCoords:object.calcOCoords,_renderControls:object._renderControls},manager=attachNativeControls(canvas);manager.set(new Map([[object,[80,40,180,160]]]));
 const action=(key,x,y,originX='left',originY='top')=>{const e={shiftKey:false},o=object,control=o.controls[key],coords=o.oCoords[key],transform={target:o,corner:key,originX,originY,scaleX:o.scaleX,scaleY:o.scaleY,ex:coords.x,ey:coords.y,theta:o.angle*Math.PI/180,width:o.width,height:o.height,original:{scaleX:o.scaleX,scaleY:o.scaleY,left:o.left,top:o.top}};return control.getActionHandler(e,o,control)(e,transform,x,y);};
 return {object,events,original,manager,action};
}
test('Native controls enclose visible bounds and scale around the opposite visible corner without changing logical dimensions',()=>{
 const f=fixture(),o=f.object;assert.equal(o.oCoords.br.x,180);assert.equal(o.oCoords.br.y,160);assert(f.action('br',190,172));assert(Math.abs(o.scaleX-1.1)<1e-6);assert(Math.abs(o.scaleY-1.1)<1e-6);assert.deepEqual([o.width,o.height],[20,30]);
 const anchor=new Point(-20,-60).transform(o.calcTransformMatrix());assert(Math.abs(anchor.x-80)<1e-6&&Math.abs(anchor.y-40)<1e-6);
 assert(f.events.some(e=>e.name==='object:scaling'&&e.payload.target===o&&e.payload.transform.target===o));f.manager.dispose();assert.equal(o.controls,f.original.controls);assert.equal(o.calcOCoords,f.original.calcOCoords);
});
test('Native control small movement stays small; rotation preserves the visible center; locks refuse changes',()=>{
 const small=fixture();small.action('br',180.1,160.1);assert(small.object.scaleX>1&&small.object.scaleX<1.002);small.manager.dispose();
 const f=fixture();assert(f.action('mtr',230,100,'center','center'));assert(Math.abs(f.object.angle-90)<1e-6);const center=new Point(30,0).transform(f.object.calcTransformMatrix());assert(Math.abs(center.x-130)<1e-6&&Math.abs(center.y-100)<1e-6);f.manager.dispose();
 const locked=fixture({lockScalingX:true,lockScalingY:true});assert.equal(locked.action('br',190,172),false);assert.deepEqual([locked.object.scaleX,locked.object.scaleY],[1,1]);locked.manager.dispose();
});

test('Native gesture continues across preview invalidation and dispatches only real-object events',()=>{
 const f=fixture(),o=f.object,c=o.controls.br,e={shiftKey:false},t={target:o,corner:'br',originX:'left',originY:'top',scaleX:1,scaleY:1,ex:180,ey:160,theta:0,original:{scaleX:1,scaleY:1}},handler=c.getActionHandler(e,o,c);
 assert(handler(e,t,185,166));f.manager.clear();assert(handler(e,t,190,172));const anchor=new Point(-20,-60).transform(o.calcTransformMatrix());assert(Math.abs(anchor.x-80)<1e-6&&Math.abs(anchor.y-40)<1e-6);assert(Math.abs(o.scaleX-1.1)<1e-6);
 assert(f.events.every(e=>e.payload.target===o&&e.payload.transform.target===o));assert.deepEqual([o.width,o.height],[20,30]);f.manager.dispose();
});
test('Native controls delegate editing geometry and preserve later control replacements',()=>{
 const f=fixture(),o=f.object;o.isEditing=true;o.setCoords();assert.equal(o.oCoords.br.x,110);assert.equal(o.oCoords.br.y,115);o.isEditing=false;o.setCoords();assert.equal(o.oCoords.br.x,180);
 const replacement={};o.controls=replacement;f.manager.dispose();assert.equal(o.controls,replacement);
 const locked=fixture({lockRotation:true});assert.equal(locked.action('mtr',230,100,'center','center'),false);assert.equal(locked.object.angle,0);locked.manager.dispose();
});
