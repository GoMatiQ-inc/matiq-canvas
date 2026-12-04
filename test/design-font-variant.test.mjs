import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectDesignFontVariant as select,fontFamilyKey,selectDesignFontFamily} from '../src/design-font-variant.mjs';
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

test('Font identity is case-insensitive and rejects conflicting family sources without changing records',()=>{
 const original={family:'Local Family',...family(face(400),face(700))},same={family:'local FAMILY',...family(face(700),face(400))},rows=[original,same],before=structuredClone(rows);assert.equal(fontFamilyKey('  "Local FAMILY"  '),'local family');assert.equal(fontFamilyKey("Founders'"),"founders'");assert.equal(fontFamilyKey("\"Founders'\""),"founders'");assert.equal(selectDesignFontFamily(rows,'LOCAL family'),original);assert.deepEqual(rows,before);assert.equal(selectDesignFontFamily(rows,'Missing'),undefined);
 const conflict={...same,variants:[{...face(400),url:'different-file'}]};assert.throws(()=>selectDesignFontFamily([original,conflict],'local family'),/multiple local sources/);assert.deepEqual(rows,before);
});
test('Equal style/weight descriptors must identify one retained source file',()=>{
 assert.throws(()=>select(family(face(400),{...face(400),url:'different-file'}),400,'normal'),/multiple local files/);
 assert.throws(()=>select({...family(face(400),{...face(400),url:'different-file'}),is_variable:true},700,'normal'),/multiple local files/);
 assert.equal(select(family(face(400),face(400)),700,'normal').url,'400-normal');
});

test('Imported variable weight ranges and static styles use the same CSS face selection',()=>{
 const variable={weight:400,style:'normal',url:'variable',variable:true,weight_range:[100,900]},italic={...face(400,'italic'),variable:false};
 const f={...family(variable,italic),is_variable:true};
 for(const weight of [100,400,700,900])assert.equal(select(f,weight,'normal').url,'variable');
 assert.equal(select(f,700,'italic').url,italic.url);
 assert.throws(()=>select({...f,variants:[variable,{...variable,url:'other'}]},700,'normal'),/multiple local files/);
 const opsz={...face(400),variable:true};assert.equal(select({...family(opsz,{...face(700),variable:false}),is_variable:true},700,'normal').weight,700);
 assert.throws(()=>selectDesignFontFamily([{family:'Weight range',...f},{family:'Weight range',...f,variants:[{...variable,weight_range:[200,800]},italic]}],'Weight range'),/multiple local sources/);
});
