const {expect}=require('playwright/test'),assert=require('node:assert/strict');
function controls(page,label){return page.locator('details').filter({has:page.locator('summary',{hasText:label+' pattern presets'})});}
async function open(page,label){const pane=controls(page,label);if(await pane.getAttribute('open')===null)await pane.locator('summary').click();await expect(page.getByLabel(label+' saved pattern',{exact:true})).toBeEnabled();return pane;}
async function savePatternPreset(page,label,name){
 const pane=await open(page,label),select=page.getByLabel(label+' saved pattern',{exact:true}),field=page.getByLabel(label+' preset name',{exact:true});await field.fill('Temporary saved pattern');await pane.getByRole('button',{name:'Save pattern preset',exact:true}).click();await expect.poll(()=>select.inputValue()).toMatch(/^[a-f0-9]{64}$/);const id=await select.inputValue();
 await field.fill('Renamed saved pattern');await pane.getByRole('button',{name:'Rename pattern preset',exact:true}).click();await expect(select.locator('option:checked')).toContainText('Renamed saved pattern');await field.fill(name);await pane.getByRole('button',{name:'Rename pattern preset',exact:true}).click();await expect(select.locator('option:checked')).toContainText(name);return id;
}
async function usePatternPreset(page,label,id){
 await open(page,label);const select=page.getByLabel(label+' saved pattern',{exact:true});await expect(select.locator('option[value="'+id+'"]')).toHaveCount(1);await select.selectOption(id);
}
async function removePatternPreset(page,label,id){
 const pane=await open(page,label),select=page.getByLabel(label+' saved pattern',{exact:true});assert.equal(await select.inputValue(),id);await pane.getByRole('button',{name:'Remove pattern preset',exact:true}).click();await expect(select.locator('option[value="'+id+'"]')).toHaveCount(0);
}
module.exports={savePatternPreset,usePatternPreset,removePatternPreset};
