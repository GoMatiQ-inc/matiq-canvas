const {test}=require('node:test'),assert=require('node:assert/strict'),{nativeTypePatch,editImportedType,nativeTypeDraft,nativeTypeChanges}=require('../src/photo-native-type.mjs');
test('Retained type drafts keep no-op reads clean and validate only text/anti-aliasing changes',()=>{
 const info={text:'A😀 مرحبا\nNext',antialias:'Smooth'},draft=nativeTypeDraft(info);assert.deepEqual(nativeTypeChanges(info,draft),{});draft.text+='!';assert.deepEqual(nativeTypeChanges(info,draft),{text:draft.text});draft.antialias='sharp';assert.equal(nativeTypeChanges(info,draft).antialias,'sharp');
 for(const patch of [{text:4},{text:'a\0b'},{text:'\ud800'},{text:'x'.repeat(1000001)},{antialias:'blur'},{font:'Inter'},{transform:[]}])assert.throws(()=>nativeTypePatch(patch));
});
test('Retained type edits preserve source/copy identities and reject current parent locks before mutation',()=>{
 const image={importedLayers:[{id:1,name:'Parent',kind:'Group'},{id:2,name:'Words',kind:'Type',parent:1}]},before=structuredClone(image);assert.equal(editImportedType(image,2,{}),false);assert.deepEqual(image,before);editImportedType(image,2,{text:'New 😀'});assert.deepEqual(image.nativeEdits,[{kind:'type',layer:2,patch:{text:'New 😀'}}]);image.nativeEdits.push({kind:'props',layer:1,patch:{locked:true}});const locked=structuredClone(image);assert.throws(()=>editImportedType(image,2,{text:'Blocked'}),/Unlock/);assert.deepEqual(image,locked);
});
