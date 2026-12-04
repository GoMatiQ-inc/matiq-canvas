import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachNativeHitAreas} from '../src/native-hit-areas.mjs';
const point={x:30,y:40},object=(id,extra={})=>({id,visible:true,evented:true,...extra});
function fixture(objects){const original=function(o,p){return !!(o&&this.base&&p.x===0);},canvas={base:true,getObjects:()=>objects,_checkTarget:original};return {canvas,original,hits:attachNativeHitAreas(canvas)};}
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
