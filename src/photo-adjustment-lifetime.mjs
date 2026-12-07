const fail=message=>{throw Error(message);};
const own=(value,key)=>Object.hasOwn(value,key);
export const adjustmentEvents=new Set(['adjustmentCreate','adjustmentMaskCopy','adjustmentActivate','adjustmentRevision']);
export function adjustmentRevision(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['origin','patch'].includes(key))||value.origin!=='initial'&&!/^e[1-9][0-9]*$/.test(value.origin))fail('Restore the original adjustment creation event before changing its parameters.');
 const patch=value.patch;if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length||Object.keys(patch).some(key=>!['value','settings','unsetSettings'].includes(key)))fail('Revise only declared adjustment source parameters.');
 if(patch.settings!==undefined&&(!patch.settings||typeof patch.settings!=='object'||Array.isArray(patch.settings)))fail('Restore changed adjustment settings as a parameter object.');
 if(patch.unsetSettings!==undefined&&(!Array.isArray(patch.unsetSettings)||new Set(patch.unsetSettings).size!==patch.unsetSettings.length||patch.unsetSettings.some(key=>typeof key!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(key)||own(patch.settings||{},key))))fail('Remove each old adjustment setting once without replacing it simultaneously.');
 const visit=(value,depth=0)=>{if(depth>32)fail('Keep adjustment parameters within thirty-two nested levels.');if(value===null||typeof value==='string'||typeof value==='boolean')return;if(typeof value==='number'&&Number.isFinite(value))return;if(!value||typeof value!=='object'||!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('Retain finite plain JSON adjustment parameters.');for(const child of Object.values(value))visit(child,depth+1);};visit(patch);
 return value;
}
export function applyAdjustmentRevision(layer,patch){
 if(own(patch,'value'))layer.value=patch.value;
 if(patch.settings!==undefined||patch.unsetSettings?.length){layer.settings={...(layer.settings||{}),...structuredClone(patch.settings||{})};for(const key of patch.unsetSettings||[])delete layer.settings[key];}
 return layer;
}
