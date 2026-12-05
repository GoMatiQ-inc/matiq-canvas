import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachNativeHitAreas} from '../src/native-hit-areas.mjs';
const point={x:30,y:40},object=(id,extra={})=>({id,visible:true,evented:true,selectable:true,...extra});
function fixture(objects){const original=function(o,p){return !!(o&&this.base&&p.x===0);},canvas={base:true,getObjects:()=>objects,_checkTarget:original,collectObjects(){return objects.filter(o=>o.originalMatch).reverse();}};return {canvas,original,hits:attachNativeHitAreas(canvas)};}
test('Native hit areas supplement target finding without changing document geometry',()=>{
 const o=object('type',{left:10,top:20,width:8,height:9}),before=JSON.stringify(o),{canvas,hits}=fixture([o]),rows=[{id:'type',bounds:[20,30,50,60]}];hits.set(rows);rows[0].bounds[0]=100;
 assert.equal(canvas._checkTarget(o,point),true);assert.equal(canvas._checkTarget(o,{x:0,y:0}),true);assert.equal(canvas._checkTarget(o,{x:100,y:100}),false);assert.equal(JSON.stringify(o),before);
 for(const key of ['visible','evented']){o[key]=false;assert.equal(canvas._checkTarget(o,point),false);o[key]=true;}
 for(const key of ['isEditing','perPixelTargetFind']){o[key]=true;assert.equal(canvas._checkTarget(o,point),false);o[key]=false;}
 canvas.perPixelTargetFind=true;assert.equal(canvas._checkTarget(o,point),false);canvas.perPixelTargetFind=false;hits.clear();assert.equal(canvas._checkTarget(o,point),false);
 hits.dispose();
});
test('Native hit areas resolve nested groups and reject ambiguous duplicate identities',()=>{
 const child=object('child'),group=object('group',{getObjects:()=>[child]}),a=object('duplicate'),b=object('duplicate'),{canvas,hits}=fixture([group,a,b]);
 hits.set(['child','group','duplicate','missing'].map(id=>({id,bounds:[20,30,50,60]})));assert(canvas._checkTarget(child,point));assert(canvas._checkTarget(group,point));assert.equal(canvas._checkTarget(a,point),false);assert.equal(canvas._checkTarget(b,point),false);hits.dispose();
});
test('Native hit metadata fails visibly before invalid bounds become selectable',()=>{
 const o=object('type'),{canvas,hits}=fixture([o]);for(const rows of [null,[null],[{id:'',bounds:[0,0,1,1]}],[{id:'type',bounds:[0,0,NaN,1]}],[{id:'type',bounds:[1,0,0,1]}]])assert.throws(()=>hits.set(rows),/valid native text hit bounds/);
 assert.equal(canvas._checkTarget(o,point),false);hits.dispose();
});
test('Native hit cleanup restores only its own canvas hook, including inherited methods',()=>{
 const base={_checkTarget(){return false;}},canvas=Object.assign(Object.create(base),{getObjects:()=>[]}),hits=attachNativeHitAreas(canvas);assert(Object.hasOwn(canvas,'_checkTarget'));hits.dispose();assert(!Object.hasOwn(canvas,'_checkTarget'));assert.equal(canvas._checkTarget,base._checkTarget);
 const f=fixture([]),later=()=>true;f.canvas._checkTarget=later;f.hits.dispose();assert.equal(f.canvas._checkTarget,later);
});

test('Native marquee selection uses visible bounds, both selection modes and stacking order',()=>{
 const a=object('a'),b=object('b'),flat=object('flat',{originalMatch:true}),{canvas,hits}=fixture([a,flat,b]);
 hits.set([{id:'a',bounds:[20,30,50,60]},{id:'b',bounds:[25,35,45,55]}]);
 const tiny={left:29,top:39,width:2,height:2},large={left:10,top:20,width:50,height:50};
 assert.deepEqual(canvas.collectObjects(tiny),[b,flat,a]);assert.deepEqual(canvas.collectObjects(tiny,{includeIntersecting:false}),[flat]);assert.deepEqual(canvas.collectObjects(large,{includeIntersecting:false}),[b,flat,a]);
 for(const key of ['visible','selectable']){a[key]=false;assert.deepEqual(canvas.collectObjects(tiny),[b,flat]);a[key]=true;}
 a.isEditing=true;assert.deepEqual(canvas.collectObjects(tiny),[b,flat]);a.isEditing=false;
 hits.clear();assert.deepEqual(canvas.collectObjects(large),[flat]);hits.dispose();
});
test('Native group marquee includes logical sibling extents and restores only owned collection hooks',()=>{
 const child=object('child'),group=object('group',{getObjects:()=>[child],getBoundingRect:()=>({left:0,top:0,width:80,height:80})}),{canvas,hits}=fixture([group]);
 hits.set([{id:'group',bounds:[20,30,50,100]}]);assert.deepEqual(canvas.collectObjects({left:10,top:20,width:50,height:90},{includeIntersecting:false}),[]);assert.deepEqual(canvas.collectObjects({left:0,top:0,width:80,height:100},{includeIntersecting:false}),[group]);
 const later=()=>[];canvas.collectObjects=later;hits.dispose();assert.equal(canvas.collectObjects,later);
 const base={_checkTarget(){return false;},collectObjects(){return [];}},inherited=Object.assign(Object.create(base),{getObjects:()=>[]}),bound=attachNativeHitAreas(inherited);bound.dispose();assert(!Object.hasOwn(inherited,'collectObjects'));assert.equal(inherited.collectObjects,base.collectObjects);
});

test('Native coverage excludes clipped logical boxes, glyph counters and empty marquee areas',()=>{
 const o=object('type',{originalMatch:true}),{canvas,hits}=fixture([o]);
 hits.set([{id:'type',bounds:[20,30,50,60],spans:[[30,20,50],[40,20,25],[40,45,50],[59,20,50]]}]);
 assert.equal(canvas._checkTarget(o,{x:0,y:0}),false,'A flat logical box cannot override native clipping.');
 assert.equal(canvas._checkTarget(o,{x:30,y:40}),false,'Glyph counters are not painted coverage.');
 assert.equal(canvas._checkTarget(o,{x:22.5,y:40.5}),true);
 assert.deepEqual(canvas.collectObjects({left:29,top:39,width:2,height:2}),[]);
 assert.deepEqual(canvas.collectObjects({left:21,top:39,width:2,height:2}),[o]);
 hits.set([{id:'type',bounds:null,spans:[]}]);assert.equal(canvas._checkTarget(o,{x:0,y:0}),false);assert.deepEqual(canvas.collectObjects({left:0,top:0,width:100,height:100}),[]);
 hits.dispose();
});

test('Native coverage validates ordered bounded spans and copies its owned source',()=>{
 const o=object('type'),{canvas,hits}=fixture([o]),valid={id:'type',bounds:[20,30,50,60],spans:[[40,20,25]]};
 for(const spans of [[[40,25,20]],[[40,20.5,25]],[[41,20,25],[40,20,25]],[[40,20,30],[40,25,35]],[[40,19,25]],[[60,20,25]],[[40,20,Infinity]]])assert.throws(()=>hits.set([{...valid,spans}]),/coverage/);
 hits.set([valid]);valid.spans[0][1]=24;canvas.perPixelTargetFind=true;assert.equal(canvas._checkTarget(o,{x:22,y:40}),true,'Use native pixels even when Fabric per-pixel targeting is enabled.');hits.invalidate();assert.equal(canvas._checkTarget(o,{x:22,y:40}),false);hits.dispose();
});
