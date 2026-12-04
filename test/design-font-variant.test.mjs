import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectDesignFontVariant as select} from '../src/design-font-variant.mjs';
const face=(weight,style='normal')=>({weight,style,url:weight+'-'+style}),family=(...variants)=>({variants});
test('Retained font selection follows style priority and CSS weight search boundaries',()=>{
 for(const [want,weights,expected]of [[400,[300,500],500],[500,[400,600],400],[450,[400,500,600],500],[300,[200,400],200],[600,[500,700],700],[700,[400,700,900],700],[900,[400,700],700],[100,[200,300],200]]){
  const f=family(...weights.map(w=>face(w))),before=structuredClone(f);assert.equal(select(f,want,'normal').weight,expected);assert.deepEqual(f,before);
 }
 assert.deepEqual(select(family(face(100),face(400,'italic')),400,'normal'),face(100));
 assert.deepEqual(select(family(face(400),face(700,'italic')),400,'italic'),face(700,'italic'));
 assert.deepEqual(select(family(face(400)),700,'italic'),face(400));
 assert.deepEqual(select(family(face(400,'italic')),400,'normal'),face(400,'italic'));
 assert.equal(select(family(),400,'normal'),undefined);
 const variable={...family(face(400),face(700)),is_variable:true};assert.deepEqual(select(variable,700,'normal'),face(400));
});
