const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{expect}=require('playwright/test');
async function fontImportsJourney(page,{compare,navigation=page}){
 const source=path.resolve(__dirname,'../..');
 const upload=async(name,files)=>{
  await page.evaluate(()=>{const e=window.canvasDesign.engine();e.arrange.selectLayer('font-style-target');e.openDialog('upload-font');});
  await page.getByTestId('font-file-input').setInputFiles(files.map(file=>path.join(source,file)));
  await page.getByTestId('font-family-input').fill(name);await page.getByTestId('font-upload-submit').click();
  await expect(page.getByTestId('font-upload-success')).toBeVisible();await page.getByTestId('font-upload-use').click();
 };
 const pose=async(weight,style)=>{await page.evaluate(async({weight,style})=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument()),o=d.pages[0].objects[0];Object.assign(o,{fontWeight:weight,fontStyle:style,curveAmount:0,fill:'#102030',strokeWidth:0,opacity:1,styles:[]});delete o.clipPath;await e.applyDocument(d,{label:'Imported face selection'});},{weight,style});return compare();};
 await upload('Canvas verified static faces',['Regular','Bold','It','BoldIt'].map(name=>'vendor/designcraft/assets/fonts/SourceSerif4-'+name+'.ttf'));
 const metadata=await page.evaluate(()=>window.canvasDesign.engine().adapter.services.fonts.mine.list());const family=metadata.find(f=>f.family==='Canvas verified static faces');
 assert.deepEqual(family.variants.map(v=>[v.weight,v.style]),[[400,'normal'],[700,'normal'],[400,'italic'],[700,'italic']]);assert.equal(family.is_variable,false);
 const regular=await pose(400,'normal'),bold=await pose(700,'normal'),italic=await pose(400,'italic'),boldItalic=await pose(700,'italic');
 for(const [a,b]of [[regular,bold],[regular,italic],[bold,italic],[italic,boldItalic]])assert(!Buffer.from(a.data).equals(Buffer.from(b.data)));
 await expect(page.getByTestId('ed-italic')).not.toHaveAttribute('aria-label','Oblique (synthesized)');
 await page.evaluate(()=>window.canvasDesign.save());await page.reload();await navigation.getByRole('button',{name:'Editor',exact:true}).click();await page.waitForFunction(()=>window.canvasDesign?.engine()?.activeView());assert.deepEqual((await compare()).data,boldItalic.data);
 await upload('Canvas verified variable faces',['normal','italic'].map(style=>'node_modules/@fontsource-variable/inter/files/inter-latin-wght-'+style+'.woff2'));
 const variable=await page.evaluate(async()=>{const e=window.canvasDesign.engine(),f=(await e.adapter.services.fonts.mine.list()).find(f=>f.family==='Canvas verified variable faces');await e.fonts.load(f.family,700,'normal');return {family:f,descriptors:[...document.fonts].filter(face=>face.family===f.family).map(face=>[face.weight,face.style])};});
 assert.equal(variable.family.is_variable,true);assert.deepEqual(variable.family.variants.map(v=>v.weight_range),[[100,900],[100,900]]);assert(variable.descriptors.some(([weight,style])=>weight==='100 900'&&style==='normal'));
 const light=await pose(100,'normal'),heavy=await pose(900,'normal'),slant=await pose(900,'italic');assert(!Buffer.from(light.data).equals(Buffer.from(heavy.data)));assert(!Buffer.from(heavy.data).equals(Buffer.from(slant.data)));
 const bytes=(await fs.readFile(path.join(source,'vendor/designcraft/assets/fonts/SourceSerif4-Regular.ttf'))).toString('base64');
 for(const corrupt of [false,true]){
  const result=await page.evaluate(async({bytes,corrupt})=>{const service=window.canvasDesign.engine().adapter.services.fonts.mine,before=(await service.list()).length,faces=document.fonts.size;let error='';try{const data=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));await service.upload({family:'Canvas rejected batch',files:[new File([data],'Regular.ttf'),new File([corrupt?'invalid':data],'Other.ttf')]});}catch(e){error=e.message;}return {error,before,after:(await service.list()).length,faces,afterFaces:document.fonts.size};},{bytes,corrupt});
  assert.match(result.error,corrupt?/font|decode/i:/overlapping weights/i);assert.equal(result.before,result.after);assert.equal(result.faces,result.afterFaces);
 }
 await page.evaluate(()=>window.canvasDesign.save());await page.reload();await navigation.getByRole('button',{name:'Editor',exact:true}).click();await page.waitForFunction(()=>window.canvasDesign?.engine()?.activeView());assert.deepEqual((await compare()).data,slant.data);
 console.log('Verified local font imports: grouped four-face family, real bold/italic, variable WOFF2 weight/style descriptors, native PNG parity, failed-batch preservation and saved reopening passed.');
}
module.exports={fontImportsJourney};
