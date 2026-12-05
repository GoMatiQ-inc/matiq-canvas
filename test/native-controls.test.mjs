import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActiveSelection,Rect,Point,controlsUtils} from 'fabric';
import {attachNativeControls} from '../src/native-controls.mjs';
function fixture(extra={}){
 const events=[],listeners=new Map(),canvas={active:null,getActiveObject(){return this.active;},on(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);return ()=>listeners.get(name).delete(fn);},viewportTransform:[1,0,0,1,0,0],uniformScaling:true,altActionKey:'shiftKey',uniScaleKey:'shiftKey',getZoom:()=>1,getRetinaScaling:()=>1,fire(name,payload){events.push({name,payload});for(const fn of listeners.get(name)||[])fn(payload);}};
 const object=new Rect({width:20,height:30,strokeWidth:0,left:100,top:100,originX:'center',originY:'center',...extra});object.canvas=canvas;object.setCoords();
 const original={controls:object.controls,calcOCoords:object.calcOCoords,_renderControls:object._renderControls},manager=attachNativeControls(canvas);manager.set(new Map([[object,[80,40,180,160]]]));
 const action=(key,x,y,originX='left',originY='top',modifiers={})=>{const e={shiftKey:false,...modifiers},o=object,control=o.controls[key],coords=o.oCoords[key],transform={target:o,corner:key,originX,originY,scaleX:o.scaleX,scaleY:o.scaleY,skewX:o.skewX,skewY:o.skewY,ex:coords.x,ey:coords.y,theta:o.angle*Math.PI/180,width:o.width,height:o.height,original:{scaleX:o.scaleX,scaleY:o.scaleY,left:o.left,top:o.top}};return control.getActionHandler(e,o,control)(e,transform,x,y);};
 return {object,events,original,manager,action,canvas,listeners};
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

test('Native multi-selection controls enclose selected glyph bounds and retain real selection scaling',()=>{
 const f=fixture(),plain=new Rect({width:20,height:15,strokeWidth:0,left:20,top:130,originX:'center',originY:'center'}),active=new ActiveSelection([f.object,plain],{canvas:f.canvas}),original=active.controls;f.canvas.active=active;f.canvas.fire('selection:created',{selected:[f.object,plain]});
 assert.equal(active.oCoords.br.x,180);assert.equal(active.oCoords.br.y,160);assert.equal(active.oCoords.tl.x,10);assert.equal(active.oCoords.tl.y,40);
 const corner=active.controls.br,e={shiftKey:false},t={target:active,corner:'br',originX:'left',originY:'top',scaleX:active.scaleX,scaleY:active.scaleY,ex:180,ey:160,theta:0,original:{scaleX:1,scaleY:1}},old=active.calcTransformMatrix(),anchor=new Point(10,40).transform([1/old[0],0,0,1/old[3],-old[4]/old[0],-old[5]/old[3]]);
 assert(corner.getActionHandler(e,active,corner)(e,t,197,172));assert(Math.abs(active.scaleX-1.1)<1e-6);const fixed=anchor.transform(active.calcTransformMatrix());assert(Math.abs(fixed.x-10)<1e-6&&Math.abs(fixed.y-40)<1e-6);assert.deepEqual([f.object.width,f.object.height],[20,30]);assert(f.events.some(e=>e.name==='object:scaling'&&e.payload.target===active));
 f.canvas.active=null;f.canvas.fire('selection:cleared',{});assert.equal(active.controls,original);f.manager.dispose();assert([...f.listeners.values()].every(s=>s.size===0));
});
test('Native control selection observers leave unrelated selections and later listeners intact',()=>{
 const f=fixture(),a=new Rect({width:10,height:10}),b=new Rect({width:10,height:10,left:30}),active=new ActiveSelection([a,b],{canvas:f.canvas}),original=active.controls;f.canvas.active=active;f.canvas.fire('selection:updated',{});assert.equal(active.controls,original);
 let calls=0;const stop=f.canvas.on('selection:created',()=>calls++);f.manager.dispose();f.canvas.fire('selection:created',{});assert.equal(calls,1);stop();
});

test('Native side controls preserve single-axis scale and finite skew with original locks',()=>{
 const f=fixture();assert(f.action('mr',200,100,'left','center'));assert(Math.abs(f.object.scaleX-1.2)<1e-6);assert.equal(f.object.scaleY,1);assert.deepEqual([f.object.width,f.object.height],[20,30]);f.manager.dispose();
 const skew=fixture();assert(skew.action('mt',150,40,'center','bottom',{shiftKey:true}));assert(Number.isFinite(skew.object.skewX)&&Math.abs(skew.object.skewX)>1);assert.equal(skew.object.skewY,0);assert.deepEqual([skew.object.width,skew.object.height],[20,30]);assert(skew.events.some(e=>e.name==='object:skewing'&&e.payload.target===skew.object));skew.manager.dispose();
 const locked=fixture({lockSkewingX:true});assert.equal(locked.action('mt',150,40,'center','bottom',{shiftKey:true}),false);assert.equal(locked.object.skewX,0);locked.manager.dispose();
});

test('Native frames expose inherited side handlers while respecting explicit control visibility',()=>{
 const f=fixture(),o=f.object;f.original.controls.mt.visible=false;let paints=0;f.original.controls.mt.render=()=>paints++;f.manager.set(new Map([[o,[80,40,180,160]]]));assert(o.controls.mt.getVisibility(o,'mt'));const ctx=new Proxy({},{get:()=>()=>{},set:()=>true});o._renderControls(ctx);assert.equal(paints,1);o.setControlVisible('mt',false);o._renderControls(ctx);assert.equal(paints,1);f.manager.dispose();assert.equal(o.controls.mt.visible,false);
});

test('Native text width handlers keep wrapping but switch curved text to scale and alternate gestures to skew',()=>{
 const setup=(curve=false)=>{const f=fixture(),c=f.original.controls.mr;c.actionName='resizing';c.actionHandler=controlsUtils.changeWidth;c.getActionName=()=> 'resizing';if(curve)f.object.path={};f.manager.set(new Map([[f.object,[80,40,180,160]]]));return f;};
 const wrap=setup();assert(wrap.action('mr',200,100,'left','center'));assert(Math.abs(wrap.object.width-24)<1e-6);assert.equal(wrap.object.scaleX,1);wrap.manager.dispose();
 const curve=setup(true);assert.equal(curve.object.controls.mr.getActionName({shiftKey:false}),'scaleX');assert(curve.action('mr',200,100,'left','center'));assert.equal(curve.object.width,20);assert(Math.abs(curve.object.scaleX-1.2)<1e-6);curve.manager.dispose();
 const skew=setup();assert.equal(skew.object.controls.mr.getActionName({shiftKey:true}),'skewY');assert(skew.action('mr',180,120,'left','center',{shiftKey:true}));assert(Number.isFinite(skew.object.skewY)&&Math.abs(skew.object.skewY)>1);assert.equal(skew.object.width,20);skew.manager.dispose();
});
