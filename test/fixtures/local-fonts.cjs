const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{execFileSync}=require('node:child_process'),{expect}=require('playwright/test'),{decode}=require('fast-png');
async function localFontsJourney(page,{folder,navigation=page}){
 const family='Canvas local font proof';
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Local font proof',160,80);});
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Local font proof'&&window.canvasDesign.engine()?.activeView());
 await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 await page.evaluate(async()=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument()),id=crypto.randomUUID();d.pages[0].background={type:'solid',color:'#ffffff'};d.pages[0].objects=[{id,type:'textbox',left:8,top:8,width:144,fontFamily:'Inter',fontWeight:400,fontSize:20,fill:'#000000',strokeWidth:0,text:'Local font café',lineHeight:1.2}];await e.applyDocument(d,{label:'Local font import target'});});
 await page.waitForFunction(()=>{const e=window.canvasDesign.engine();return !!e.activeView()?.getById(e.getDocument().pages[0].objects[0].id);});await page.evaluate(()=>{const e=window.canvasDesign.engine();e.select([e.getDocument().pages[0].objects[0].id]);});
 await page.evaluate(()=>window.canvasDesign.engine().openDialog('upload-font'));
 await page.getByTestId('font-file-input').setInputFiles(path.resolve(__dirname,'../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2'));
 await page.getByTestId('font-family-input').fill(family);
 await page.getByTestId('font-upload-submit').click();await expect(page.getByTestId('font-upload-success')).toBeVisible();await page.getByTestId('font-upload-use').click();
 await page.evaluate(()=>window.canvasDesign.save());assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].fontFamily),'"'+family+'", sans-serif');
 const before=await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument()));
 const pngFiles=await page.evaluate(()=>window.canvasDesign.export('png')),png=decode(await fs.readFile(path.join(folder,pngFiles[0].filename)));assert(png.data.some((v,i)=>i%4<3&&v<200),'Keep the imported exact face visible in native PNG.');
 const pdfFiles=await page.evaluate(()=>window.canvasDesign.export('pdf')),file=path.join(folder,pdfFiles[0].filename),proof=JSON.parse(execFileSync(process.env.CANVAS_PDF_PROOF_PYTHON,[path.resolve(__dirname,'../qualification/pdf-proof.py'),file],{encoding:'utf8',timeout:30000}));assert.match(proof.pages[0].text,/Local font café/);assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument())),before);
 await page.goto(page.url());await verifyLocalFontsReopened(page,{folder});
}
async function verifyLocalFontsReopened(page,{folder}){
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Local font proof'&&window.canvasDesign.engine()?.activeView());
 const files=await page.evaluate(()=>window.canvasDesign.export('pdf')),file=path.join(folder,files[0].filename),proof=JSON.parse(execFileSync(process.env.CANVAS_PDF_PROOF_PYTHON,[path.resolve(__dirname,'../qualification/pdf-proof.py'),file],{encoding:'utf8',timeout:30000}));assert.match(proof.pages[0].text,/Local font café/);
}
module.exports={localFontsJourney,verifyLocalFontsReopened};
