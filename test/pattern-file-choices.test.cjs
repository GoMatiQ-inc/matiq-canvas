const {test}=require('node:test'),assert=require('node:assert/strict'),{patternFileChoices}=require('../src/pattern-file-choices.mjs');
test('PNG pattern selection waits for persistence and surfaces save failures instead of detached success',async()=>{
 const root={replaceChildren(){}},tile={source:'chosen'},steps=[];let release;const pending=new Promise(resolve=>release=resolve),result=patternFileChoices(root,tile,async chosen=>{assert.equal(chosen,tile);steps.push('start');await pending;steps.push('saved');});assert.deepEqual(steps,['start']);release();const isPending=await result;assert.deepEqual(steps,['start','saved']);assert.equal(isPending(),false);
 await assert.rejects(patternFileChoices(root,tile,async()=>{throw Error('Save failed. Retry the retained tile.');}),/Save failed/);
});
