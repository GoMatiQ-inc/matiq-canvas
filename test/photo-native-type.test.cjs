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

test('Photo local faces require bounded retained assets before a font edit can mutate the journal',()=>{
 const {retainTypeFace,localTypeFaces,photoFontAssets}=require('../src/photo-fonts.mjs'),face={hash:'a'.repeat(64),name:'Chosen.ttf',base64:'YQ=='},image={importedLayers:[{id:1,name:'Words',kind:'Type'}]},font='local:'+face.hash,before=structuredClone(image);
 assert.throws(()=>editImportedType(image,1,{format:{style:{font}}}),/Restore the chosen/);assert.deepEqual(image,before);retainTypeFace(image,face);retainTypeFace(image,face);assert.equal(localTypeFaces(image).length,1);editImportedType(image,1,{format:{range:[0,1],style:{font}}});assert.equal(image.nativeEdits[0].patch.format.style.font,font);
 assert.deepEqual(photoFontAssets({components:[{graph:image}],contentsContext:{parent:{image}}}),[face]);for(const change of [{name:'a\0b'},{hash:'x'},{base64:'?'},{name:'x'.repeat(161)}])assert.throws(()=>localTypeFaces({localTypeFaces:[{...face,...change}]}));assert.throws(()=>localTypeFaces({localTypeFaces:[face,face]}));assert.throws(()=>localTypeFaces({localTypeFaces:Array.from({length:5},(_,i)=>({...face,hash:String(i).repeat(64)}))}));
});

test('Retained text gradients accept explicit bounded paint and reject unsupported frames before journaling',()=>{
 const {nativeTypeFormat}=require('../src/photo-native-type.mjs'),gradient={stops:[[0,'#ff2200'],[1,'#2244ff80']],opacityStops:[[0,20],[1,80]],midpoints:[.3],style:'radial',angle:30,scale:100,offset:[.2,-.1],reverse:false,dither:true,align:true};
 assert.deepEqual(nativeTypeFormat({range:[1,4],style:{gradient}}),{range:[1,4],style:{gradient}});
 assert.deepEqual(nativeTypeFormat({style:{gradient:null}}),{style:{gradient:null}});
 for(const patch of [{align:false},{angle:181},{offset:[11,0]},{stops:Array.from({length:65},(_,i)=>[i/64,'#ffffff'])}])assert.throws(()=>nativeTypeFormat({style:{gradient:{...gradient,...patch}}}));
 assert.throws(()=>nativeTypeFormat({style:{gradient,color:'#ffffff'}}));
});

test('Retained gradient edits validate partial parameters without replacement paint or native stop data',()=>{
 const {nativeTypeFormat}=require('../src/photo-native-type.mjs'),edit={angle:-52.5,scale:153,offsetX:.22,reverse:true,dither:false};
 assert.deepEqual(nativeTypeFormat({range:[0,11],style:{gradientEdit:edit}}),{range:[0,11],style:{gradientEdit:edit}});
 for(const gradientEdit of [{},null,[],{angle:181},{scale:0},{offsetY:11},{reverse:'true'},{stops:[]},{style:'spiral'},{angle:NaN}])assert.throws(()=>nativeTypeFormat({style:{gradientEdit}}));
 for(const replacement of [{color:'#ffffff'},{gradient:null}])assert.throws(()=>nativeTypeFormat({style:{gradientEdit:edit,...replacement}}));
 const image={importedLayers:[{id:1,name:'Type',kind:'Type'}],nativeProject:{id:'saved'}},before=structuredClone(image);assert.throws(()=>editImportedType(image,1,{format:{style:{gradientEdit:{angle:Infinity}}}}));assert.deepEqual(image,before);
});

test('Retained text patterns validate embedded assets, placement, exclusive paint and explicit solid removal',()=>{
 const {nativeTypeFormat}=require('../src/photo-native-type.mjs'),pattern={pattern:'Tile',id:'',source:'data:image/png;base64,YQ==',scale:75,angle:-22,link:true,phase:[12,-6]};
 assert.deepEqual(nativeTypeFormat({range:[1,4],style:{pattern}}),{range:[1,4],style:{pattern}});
 assert.deepEqual(nativeTypeFormat({style:{gradient:null,pattern:null}}),{style:{gradient:null,pattern:null}});
 for(const change of [{scale:0},{angle:181},{phase:[100001,0]},{link:'true'},{source:'/tmp/tile.png'},{id:'conflict'}])assert.throws(()=>nativeTypeFormat({style:{pattern:{...pattern,...change}}}));
 for(const paint of [{color:'#ffffff'},{gradient:null},{gradientEdit:{angle:2}}])assert.throws(()=>nativeTypeFormat({style:{pattern,...paint}}));
 const image={importedLayers:[{id:1,name:'Type',kind:'Type'}],nativeProject:{id:'saved'}},before=structuredClone(image);assert.throws(()=>editImportedType(image,1,{format:{style:{pattern:{...pattern,phase:[NaN,0]}}}}));assert.deepEqual(image,before);
 editImportedType(image,1,{format:{style:{pattern}}});assert.deepEqual(image.nativeEdits[0].patch.format.style.pattern,pattern);assert.equal(image.nativeProject,undefined);
});

test('Retained pattern placement edits preserve identity and reject mixed replacement fields before mutation',()=>{
 const {nativeTypeFormat}=require('../src/photo-native-type.mjs'),patternEdit={angle:37.25,scale:173.5,offsetX:-13.75,offsetY:22.5,link:false};
 assert.deepEqual(nativeTypeFormat({range:[0,4],style:{patternEdit,opacity:36}}),{range:[0,4],style:{patternEdit,opacity:36}});
 for(const value of [{},null,[],{scale:0},{angle:181},{offsetY:100001},{link:'true'},{id:'replacement'},{source:'data:image/png;base64,YQ=='},{angle:NaN}])assert.throws(()=>nativeTypeFormat({style:{patternEdit:value}}));
 for(const replacement of [{color:'#ffffff'},{gradient:null},{pattern:null},{gradientEdit:{angle:2}}])assert.throws(()=>nativeTypeFormat({style:{patternEdit,...replacement}}));
 const image={importedLayers:[{id:1,name:'Words',kind:'Type'}],nativeProject:{id:'retained'}},before=structuredClone(image);assert.throws(()=>editImportedType(image,1,{format:{style:{patternEdit:{offsetX:Infinity}}}}));assert.deepEqual(image,before);
});
