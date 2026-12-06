const {test}=require('node:test'),assert=require('node:assert/strict'),{nativeTypePatch,editImportedType,nativeTypeDraft,nativeTypeChanges}=require('../src/photo-native-type.mjs');
test('Retained type drafts keep no-op reads clean and validate only text/anti-aliasing changes',()=>{
 const info={text:'A😀 مرحبا\nNext',antialias:'Smooth'},draft=nativeTypeDraft(info);assert.deepEqual(nativeTypeChanges(info,draft),{});draft.text+='!';assert.deepEqual(nativeTypeChanges(info,draft),{text:draft.text});draft.antialias='sharp';assert.equal(nativeTypeChanges(info,draft).antialias,'sharp');
 for(const patch of [{text:4},{text:'a\0b'},{text:'\ud800'},{text:'x'.repeat(1000001)},{antialias:'blur'},{font:'Inter'},{transform:[]}])assert.throws(()=>nativeTypePatch(patch));
});
test('Retained type edits preserve source/copy identities and reject current parent locks before mutation',()=>{
 const image={importedLayers:[{id:1,name:'Parent',kind:'Group'},{id:2,name:'Words',kind:'Type',parent:1}]},before=structuredClone(image);assert.equal(editImportedType(image,2,{}),false);assert.deepEqual(image,before);editImportedType(image,2,{text:'New 😀'});assert.deepEqual(image.nativeEdits,[{kind:'type',layer:2,patch:{text:'New 😀'}}]);image.nativeEdits.push({kind:'props',layer:1,patch:{locked:true}});const locked=structuredClone(image);assert.throws(()=>editImportedType(image,2,{text:'Blocked'}),/Unlock/);assert.deepEqual(image,locked);
});

test('Retained formatting admits only bounded changed fields and uses Unicode character indices',()=>{
 const {nativeTypeFormat,nativeTypeSelection}=require('../src/photo-native-type.mjs');
 assert.deepEqual(nativeTypeSelection('A😀مرحبا',1,3),[1,2]);assert.throws(()=>nativeTypeSelection('A😀B',1,2),/complete Unicode/);
 const format={range:[1,2],style:{font:'Inter',size:22,align:'justify',direction:'rtl',underline:true,leading:'auto'}};
 assert.deepEqual(nativeTypePatch({format}),{format});assert.deepEqual(nativeTypeChanges({text:'A😀',antialias:'Smooth'},{text:'A😀',antialias:'smooth',format}),{format});
 for(const value of [{style:{}},{range:[2,2],style:{size:20}},{range:[0,1.2],style:{size:20}},{style:{font:'uninstalled'}},{style:{size:'22'}},{style:{size:Infinity}},{style:{weight:700}},{style:{underline:'true'}},{style:{align:'all'}},{style:{leading:0}},{style:{color:'#ffffff80'}},{style:{opacity:'30'}},{style:{opacity:101}},{style:{size:20},layer:1}])assert.throws(()=>nativeTypeFormat(value));
});

test('Retained color/alpha formatting stays explicit and rejects malformed picker or gradient data',()=>{
 const {nativeTypeFormat}=require('../src/photo-native-type.mjs');assert.deepEqual(nativeTypeFormat({range:[1,2],style:{color:'#286ac2',opacity:25}}),{range:[1,2],style:{color:'#286ac2',opacity:25}});
 for(const style of [{color:[]},{color:'#ggffff'},{color:'#fff'},{opacity:-1},{opacity:NaN},{gradient:{}}])assert.throws(()=>nativeTypeFormat({style}));
});
