// Design-only desktop simulation. Never calls native APIs, downloads or OS grants.
(() => {
  const mode = new URLSearchParams(location.search).get('mode') === 'standalone' ? 'standalone' : 'hosted';
  const key = 'canvas-prototype-v2:' + mode;
  const legacyKey = 'canvas-prototype-v1:' + mode;
  const hostName = mode === 'standalone' ? 'Canvas' : 'MatiQ Solutions';
  const initial = {setup:{schema:1,completed:false,step:0,values:{}},saved:null,draft:null,modelInstalled:false,denyStorage:false,failSave:false};
  let state;
  try { state = JSON.parse(localStorage.getItem(key) || localStorage.getItem(legacyKey)) || initial; }
  catch { throw Error('The demo state could not be read. Preserve it before resetting the prototype.'); }
  const stepsPromise = fetch(new URL('../src/setup-steps.json', document.currentScript.src)).then(r => { if(!r.ok) throw Error('Reload the preview: its setup definitions could not be loaded.'); return r.json(); });
  const copy = value => structuredClone(value);
  const persist = () => localStorage.setItem(key, JSON.stringify(state));
  const ready = () => { if (!state.setup.completed) throw Error('Complete every Canvas setup section before using the tool.'); };
  window.tool = {request: async (name, value = {}) => {
    const steps = await stepsPromise;
    if (name === 'scenario-state') return {denyStorage:state.denyStorage,failSave:state.failSave};
    if (name === 'context') return {hostName,mode,simulated:true};
    if (name === 'setup') {
      const current = state.setup;
      const step = steps.find(s => s.id === value.id);
      if (value.command === 'state') { const missing=steps.findIndex(s=>s.kind!=='summary'&&!current.values[s.id]);if(current.completed&&missing>=0){current.completed=false;current.step=missing;persist();}return {...copy(current),steps:copy(steps)}; }
      if (value.command === 'review') {
        if (!step || (step.kind === 'choice' ? !step.options.some(o => o[0] === value.value) : step.kind !== 'review' || !['reviewed',''].includes(value.value))) throw Error('Choose a listed option for this setup section.');
        current.values[step.id] = value.value; current.completed = false;
      } else if (value.command === 'check') {
        if (step?.kind !== 'check') throw Error('Choose a listed prerequisite check.');
        if (state.denyStorage) { delete current.values[step.id]; current.completed = false; persist(); throw Error('Folder access denied for '+hostName+'. Choose another project folder or restore access, reopen '+hostName+', and retry. No permission was changed by this preview.'); }
        current.values[step.id] = 'verified'; current.completed = false;
      } else if (value.command === 'progress') {
        if (!Number.isInteger(value.step) || value.step<0 || value.step>=steps.length || steps.slice(0,value.step).some(s=>!current.values[s.id])) throw Error('Complete the preceding setup sections first.');
        current.step=value.step;
      } else if (value.command === 'complete') {
        if (steps.filter(s=>s.kind!=='summary').some(s=>!current.values[s.id])) throw Error('Review every settings section and make each optional choice before finishing setup.');
        if(state.denyStorage) throw Error('Folder access is still denied. Verify storage again before continuing.');
        current.completed=true;
      } else if (value.command === 'reopen') { current.completed=false; current.step=0; }
      else throw Error('Choose a supported setup action.');
      persist(); return copy(current);
    }
    if (name === 'scenario') {
      if (!['denyStorage','failSave'].includes(value.id) || typeof value.enabled!=='boolean') throw Error('Choose a listed preview scenario.');
      state[value.id]=value.enabled;
      if(value.id==='denyStorage' && value.enabled){state.setup.completed=false;delete state.setup.values.storage;state.setup.step=0;}
      persist(); return true;
    }
    if (name === 'quit') {
      if(value.action==='keep') return {closed:false};
      if(value.action==='save') {
        if(state.failSave) throw Error('The demo save failed. Canvas stays open with your recovery draft. Turn off the failed-save scenario and retry.');
        state.saved=copy(value.document ?? state.draft);
      } else if(value.action!=='discard' && state.setup.completed) throw Error('Choose Save, Discard or Keep editing.');
      persist(); return {closed:true,simulated:true};
    }
    ready();
    if(name==='photo-load')return copy({draft:state.photoDraft||null,saved:state.photoSaved||null,drafts:Object.values(state.photoDrafts||{})});
    if(name==='photo-draft'||name==='photo-save'){if(name==='photo-save'&&state.failSave)throw Error('The photo save failed. Your prototype edits remain open; clear the failure scenario and retry.');const next=copy(state);if(name==='photo-save')next.photoSaved=copy(value);next.photoDraft=copy(value);next.photoDrafts||={};next.photoDrafts[value.id]=copy(value);localStorage.setItem(key,JSON.stringify(next));state=next;return {simulated:true};}
    if (name === 'load') return copy({saved:state.saved,draft:state.draft,modelInstalled:state.modelInstalled,library:state.library||null});
    if (name === 'font-inspect') return {weight:400,style:'normal',variable:false,simulated:true};
    if (name === 'library') { if(state.failSave)throw Error('The library save failed. Keep your work open, clear the failed-save scenario and retry.');const next=copy(state);next.library=copy(value);localStorage.setItem(key,JSON.stringify(next));state=next;return true; }
    if (name === 'draft') { if(state.draft&&state.draft.schema!==2&&value.schema===2&&!state.legacyDraft)state.legacyDraft=copy(state.draft);state.draft=copy(value);persist();return true; }
    if (name === 'save') {
      if(state.failSave) throw Error('Could not save the demo project. Your edits remain in the recovery draft. Retry after clearing the failed-save scenario.');
      if(state.saved&&state.saved.schema!==2&&value.schema===2&&!state.legacySaved)state.legacySaved=copy(state.saved);state.saved=copy(value);state.draft=copy(value);if(state.library){state.library.documents=state.library.documents||[];const index=state.library.documents.findIndex(d=>d.id===value.id);if(index>=0)state.library.documents[index]=copy(value);else state.library.documents.push(copy(value));}persist();return {simulated:true};
    }
    if (name === 'install-model') {
      if(value.consent!==true) throw Error('Choose Install explicitly before adding a model.');
      state.installedModels||=[];const model=value.model||'selection';if(!state.installedModels.includes(model))state.installedModels.push(model);if(model==='selection')state.modelInstalled=true;persist();return {simulated:true};
    }
    if (name === 'export') {
      if(!['png','jpeg','webp','avif','svg','pdf','psd'].includes(value.format))throw Error('Choose PNG or print PDF.');
      if(value.format==='pdf' && state.setup.values.color!=='sample')throw Error('Choose a print profile in Settings → Color and print before exporting a print PDF.');
      return {simulated:true,filename:(value.title||'Untitled')+'.'+(value.format==='jpeg'?'jpg':value.format)};
    }
    throw Error('This prototype command is unavailable: '+name);
  }};
})();
