const {isDeepStrictEqual}=require('node:util');
const {projectNativeRefs}=require('../../src/project-native-refs.mjs');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{unzipSync,zipSync,strFromU8,strToU8}=require('fflate'),{decode}=require('fast-png');
const {expect}=require('playwright/test');
function matchesProject(manifest,document,title){return manifest.title===title&&isDeepStrictEqual(manifest.document,JSON.parse(JSON.stringify(document)));}

async function linkedPixels(page, id, apply = false) {
 const target = await page.evaluate(id => {
  const design = window.canvasDesign;
  design.engine().arrange.selectLayer(id);
  const image = design.getDocument().pages.flatMap(page => page.objects).find(node => node.id === id);
  return {id, nativeSource: image.canvasPhoto.graph.nativeSource?.id};
 }, id);
 await page.locator('#root').getByRole('button', {name: 'Edit in Photo', exact: true}).click();
 try {
  await page.waitForFunction(({id, nativeSource}) => {
   const photo = window.canvasDesktop.photo;
   const image = photo.editor.activeImage();
   const preview = photo.state.nativePreview;
   return !document.querySelector('#page-photo').hidden && photo.state.doc.link?.objectId === id &&
    !!image && (!nativeSource || image.nativeSource?.id === nativeSource) &&
    preview?.id === image.id && preview.graph === JSON.stringify(image) && !photo.state.previewing;
  }, target);
 } catch (error) {
  const status = await page.locator('#status').textContent({timeout: 1000});
  throw Error('The linked image did not show its current native Photo preview: ' + (status || 'no status reported'), {cause: error});
 }
 const frame = await page.evaluate(() => window.canvasDesktop.photo.state.nativePreview.source.split(',')[1]);
 await page.getByRole('button', {name: apply ? 'Apply preview to design' : 'Back to design', exact: true}).click();
 if (apply) await page.waitForFunction(() => !window.canvasDesktop.photo.state.applying, undefined, {timeout: 30000});
 await expect(page.locator('#page-editor')).toBeVisible();
 return decode(Buffer.from(frame, 'base64')).data;
}

async function portableProjectJourney(page,folder,{chooseFile,requireRaw=true}={}){
 if(!requireRaw)return portableEmbeddedProjectJourney(page,folder);
 const title=await page.evaluate(()=>window.canvasDesign.getTitle()),before=await page.evaluate(()=>window.canvasDesign.getDocument()),oldId=before.pages.flatMap(p=>p.objects).find(n=>n.canvasPhoto?.graph?.nativeSource)?.id;assert(oldId,'Keep the actual imported RAW image in the portable project fixture.');
 const pixels = apply => linkedPixels(page, oldId, apply);
 const expected=await pixels();await page.evaluate(()=>window.canvasDesign.backup());const names=(await fs.readdir(folder)).filter(n=>n.endsWith('.mqcanvas'));const candidates=await Promise.all(names.map(async name=>{const bytes=await fs.readFile(path.join(folder,name)),entries=unzipSync(bytes),manifest=JSON.parse(strFromU8(entries['project.json']));return {bytes,entries,manifest};})),matching=candidates.filter(item=>matchesProject(item.manifest,before,title));assert.equal(matching.length,1,'Find the exported current project while preserving other fixture backups.');const {bytes,entries,manifest}=matching[0];assert.equal(manifest.version,2);assert.equal(manifest.sidecar.schema,1);assert(manifest.sidecar.records.some(r=>r.kind==='imports'));for(const {kind,ref}of projectNativeRefs(before))assert(manifest.sidecar.records.some(record=>record.kind===kind&&record.id===ref.id),'Every retained '+kind+' source declared by the design must join the same archive.');assert(Object.keys(entries).some(k=>k.startsWith('native/')));
 const importBytes=buffer=>page.evaluate(async data=>window.canvasDesign.importProject(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'Portable.mqcanvas',{type:'application/octet-stream'})),Buffer.from(buffer).toString('base64'));
 const counts=await page.evaluate(async()=>({projects:(await window.canvasDesign.listProjects()).length,assets:(await window.canvasDesign.listAssets()).length}));
 for(const version of [1,3]){const bad=structuredClone(entries),metadata=structuredClone(manifest);metadata.version=version;bad['project.json']=strToU8(JSON.stringify(metadata));await assert.rejects(importBytes(zipSync(bad)),version===1?/invalid native format version/:/not a supported/);}
 const noSidecar=structuredClone(entries),metadata=structuredClone(manifest);delete metadata.sidecar;noSidecar['project.json']=strToU8(JSON.stringify(metadata));await assert.rejects(importBytes(zipSync(noSidecar)),/invalid native format version/);
 const corrupted=structuredClone(entries),key=manifest.sidecar.records[0].files.checkpoint.path;corrupted[key]=new Uint8Array([1,2,3]);await assert.rejects(importBytes(zipSync(corrupted)),/changed native source bytes/);
 assert.deepEqual(await page.evaluate(async()=>({projects:(await window.canvasDesign.listProjects()).length,assets:(await window.canvasDesign.listAssets()).length})),counts,'Failed native restoration must roll back newly imported image assets.');
 const legacy=structuredClone(entries),oldManifest=structuredClone(manifest);delete oldManifest.sidecar;oldManifest.version=1;legacy['project.json']=strToU8(JSON.stringify(oldManifest));for(const name of Object.keys(legacy))if(name.startsWith('native/'))delete legacy[name];await assert.rejects(importBytes(zipSync(legacy)),/older backup omits native Photo/);
 assert.deepEqual(await page.evaluate(()=>window.canvasDesign.getDocument()),before,'A refused incomplete backup must preserve the open design.');
 if(chooseFile){const file=path.join(folder,'Portable import.mqcanvas');await fs.writeFile(file,bytes);chooseFile(file);assert.equal(await page.evaluate(()=>window.canvasDesign.importProjectFromDevice()),true);}else await importBytes(bytes);await page.waitForFunction(({id,nativeId})=>window.canvasDesign.getDocument()?.pages.flatMap(p=>p.objects).some(n=>n.id===id&&n.canvasPhoto?.graph?.nativeSource?.id!==nativeId),{id:oldId,nativeId:before.pages.flatMap(p=>p.objects).find(n=>n.id===oldId).canvasPhoto.graph.nativeSource.id});
 const next=await page.evaluate(()=>window.canvasDesign.getDocument()),oldGraph=before.pages.flatMap(p=>p.objects).find(n=>n.id===oldId).canvasPhoto.graph,newGraph=next.pages.flatMap(p=>p.objects).find(n=>n.id===oldId).canvasPhoto.graph;
 assert.notEqual(newGraph.nativeSource.id,oldGraph.nativeSource.id);assert.equal(newGraph.nativeSource.sourceHash,oldGraph.nativeSource.sourceHash);assert.equal(newGraph.nativeProject,undefined);
 assert.deepEqual(await pixels(true),expected,'The restored graph must reproduce native pixels through the actual Photo workspace.');await page.waitForFunction(({id,depth})=>window.canvasDesign.getDocument()?.pages.flatMap(p=>p.objects).some(n=>n.id===id&&n.canvasPhoto?.graph?.nativeProject?.depth===depth),{id:oldId,depth:oldGraph.nativeProject.depth});await page.evaluate(()=>window.canvasDesign.save());
}

async function portableEmbeddedProjectJourney(page,folder){
 const title=await page.evaluate(()=>window.canvasDesign.getTitle()),before=await page.evaluate(()=>window.canvasDesign.getDocument()),image=before.pages.flatMap(p=>p.objects).find(n=>n.canvasPhoto?.graph?.replay),oldGraph=image?.canvasPhoto.graph;assert(image,'Keep the embedded chronological Photo image in this focused portable fixture.');assert.equal(projectNativeRefs(before).length,0,'Use the normal retained-source portable journey whenever native sidecars are referenced.');assert.match(oldGraph.replay.sourceHash,/^[a-f0-9]{64}$/);
 const pixels = apply => linkedPixels(page, image.id, apply);
 const assetIds=await page.evaluate(async()=>(await window.canvasDesign.listAssets()).map(asset=>asset.id));const expected=await pixels();await page.evaluate(()=>window.canvasDesign.backup());const matching=[];for(const name of (await fs.readdir(folder)).filter(n=>n.endsWith('.mqcanvas'))){const bytes=await fs.readFile(path.join(folder,name)),entries=unzipSync(bytes),manifest=JSON.parse(strFromU8(entries['project.json']));if(matchesProject(manifest,before,title))matching.push({bytes,entries,manifest});}assert.equal(matching.length,1);const {bytes,entries,manifest}=matching[0];assert.equal(manifest.version,1);assert.equal(manifest.sidecar,undefined);assert.equal(projectNativeRefs(manifest.document).length,0);const originalSrc=image.canvasPhoto.original.src;assert(originalSrc.startsWith('idb://'));const originalAsset=manifest.assets.find(asset=>asset.id===originalSrc.slice(6));assert(originalAsset,'Keep the exact canvasPhoto.original asset in this embedded archive.');assert.equal(require('node:crypto').createHash('sha256').update(entries[originalAsset.path]).digest('hex'),oldGraph.replay.sourceHash,'The archived original asset bytes match the chronological source binding.');console.log('Embedded path portable phases:',JSON.stringify({format:manifest.version,assets:manifest.assets.length,originalAsset:originalAsset.id,sourceHash:oldGraph.replay.sourceHash}));
 const importBytes=buffer=>page.evaluate(async data=>window.canvasDesign.importProject(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'Portable.mqcanvas',{type:'application/octet-stream'})),Buffer.from(buffer).toString('base64')),counts=await page.evaluate(async()=>({projects:(await window.canvasDesign.listProjects()).length,assets:(await window.canvasDesign.listAssets()).length}));
 for(const version of [2,3]){const bad=structuredClone(entries),metadata=structuredClone(manifest);metadata.version=version;bad['project.json']=strToU8(JSON.stringify(metadata));await assert.rejects(importBytes(zipSync(bad)),version===2?/invalid native format version/:/not a supported/);}
 assert(manifest.assets.length,'Retain the focused Photo design asset in its portable backup.');const missing=structuredClone(entries);delete missing[manifest.assets[0].path];await assert.rejects(importBytes(zipSync(missing)),/project backup is missing/);assert.deepEqual(await page.evaluate(async()=>({projects:(await window.canvasDesign.listProjects()).length,assets:(await window.canvasDesign.listAssets()).length})),counts);assert.deepEqual(await page.evaluate(()=>window.canvasDesign.getDocument()),before);
 await importBytes(bytes);const expectedAssets=manifest.assets.map(asset=>require('node:crypto').createHash('sha256').update(entries[asset.path]).digest('hex')).sort(),restoredAssets=await page.evaluate(async previous=>{const assets=(await window.canvasDesign.listAssets()).filter(asset=>!previous.includes(asset.id)),hashes=[];for(const asset of assets){if(!asset.source.startsWith('data:image/')||!asset.source.slice(0,asset.source.indexOf(',')).endsWith(';base64'))throw Error('Read the resolved embedded image bytes directly before verifying their portable digest.');const raw=atob(asset.source.slice(asset.source.indexOf(',')+1)),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join(''));}return hashes.sort();},assetIds);assert.deepEqual(restoredAssets,expectedAssets,'Every newly imported embedded source/design asset retains its exact archived bytes.');const restored=await page.evaluate(id=>window.canvasDesign.getDocument().pages.flatMap(p=>p.objects).find(n=>n.id===id)?.canvasPhoto.graph,image.id),canonical=structuredClone(oldGraph);delete canonical.nativeProject;assert.deepEqual(restored,canonical,'Embedded source, chronological path events and exact retained frames survive portable import.');assert.deepEqual(await pixels(true),expected,'The restored embedded graph reproduces native pixels through the actual Photo workspace.');await page.waitForFunction(({id,depth})=>window.canvasDesign.getDocument().pages.flatMap(p=>p.objects).some(n=>n.id===id&&n.canvasPhoto?.graph?.nativeProject?.depth===depth),{id:image.id,depth:oldGraph.nativeProject.depth});await page.evaluate(()=>window.canvasDesign.save());
}

module.exports={matchesProject,portableProjectJourney};
