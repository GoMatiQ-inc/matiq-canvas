import {pixelIsSmart} from './photo-pixel-smart.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {transformParams} from './photo-transform.mjs';
export const componentPaintTools=Object.freeze(['brush','pencil','erase','blur','sharpen','smudge','dodge','burn','sponge']);
const components={red:0,green:1,blue:2};
export function alphaChannelForView(view){
 if(typeof view!=='string'||!view.startsWith('alpha:'))return undefined;
 const id=view.slice(6);if(!/^[-a-zA-Z0-9_]{1,100}$/.test(id))throw Error('Choose a saved alpha channel from Channels.');return id;
}
export function compositeView(view){return view===undefined||view==='RGB composite';}
export function componentIndex(value){
 if(value===undefined)return null;
 if(typeof value!=='string'||!Object.hasOwn(components,value))throw Error('Choose Red, Green, Blue or RGB composite before painting.');
 return components[value];
}
export function componentForView(view){
 if(compositeView(view)||alphaChannelForView(view))return undefined;
 const value=typeof view==='string'?view.toLowerCase():view;componentIndex(value);return value;
}
export function channelViewMatrix(view){
 const index=componentIndex(componentForView(view));if(index===null)return null;
 const row=[0,0,0,0,0];row[index]=1;return [...row,...row,...row,0,0,0,1,0].join(' ');
}

export function validateChannelTransforms(channel){
 const actions=channel.transforms===undefined?[]:channel.transforms;if(!Array.isArray(actions)||actions.length>4096)throw Error('Keep at most 4096 saved-channel transforms.');
 let after=0;for(const action of actions){if(!action||!Number.isInteger(action.after)||action.after<after||action.after>(channel.strokes?.length||0))throw Error('Restore saved-channel transforms in stroke order.');after=action.after;if(action.settings?.transform&&!['free transform','perspective','distort','warp','puppet warp'].includes(action.settings.transform))throw Error('Choose Free Transform, Perspective, Distort, Warp or Puppet Warp for saved-channel coverage.');transformParams(action);}
 return actions;
}
export function addChannelTransform(channel,action){
 validateChannelTransforms(channel);const next={...structuredClone(action),after:channel.strokes?.length||0},transforms=[...(channel.transforms||[]),next];validateChannelTransforms({...channel,transforms});channel.transforms=transforms;return next;
}

export function componentMoveParams(component,dx,dy){
 componentIndex(component);if(component===undefined||![dx,dy].every(n=>Number.isInteger(n)&&Math.abs(n)<=100000))throw Error('Choose one RGB component and whole-pixel offsets within 100000 pixels.');
 return {component,dx,dy};
}
export function baseComponentMove(component,dx,dy){return {kind:'moveComponent',layer:'base',...componentMoveParams(component,dx,dy)};}
export function addBaseComponentMove(image,component,dx,dy){
 const action=baseComponentMove(component,dx,dy);if(image.locked)throw Error('Unlock the original image before moving its component.');if(dx||dy)nativeJournal(image).push(action);return action;
}

export function addPixelComponentMove(image,id,component,dx,dy){
 const params=componentMoveParams(component,dx,dy),pixel=image.pixelLayers?.find(layer=>layer.id===id);if(!pixel)throw Error('Restore the selected pixel layer before moving its component.');if(pixel.locked)throw Error('Unlock the selected pixel layer before moving its component.');if(pixelIsSmart(pixel))throw Error('Edit smart-object contents before moving its pixel components.');if((pixel.moves?.length||0)>=4096)throw Error('Keep at most 4096 pixel layer moves.');
 const action={after:pixel.strokes?.length||0,afterMask:pixel.mask?.length||0,...params};if(dx||dy){pixel.moves||=[];pixel.moves.push(action);}return action;
}

export function addImportedComponentMove(image,id,component,dx,dy){
 const params=componentMoveParams(component,dx,dy),layers=retainedImportedLayers(image),source=layers.find(layer=>layer.id===id);
 if(!Number.isSafeInteger(id)||!source||!['Pixel','Background'].includes(source.kind))throw Error('Select a retained imported raster before moving a component.');
 const visited=new Set();for(let layer=source;layer;layer=layers.find(parent=>parent.id===layer.parent)){if(visited.has(layer.id))throw Error('Restore acyclic imported layer parents before moving a component.');visited.add(layer.id);if(layer.locked)throw Error('Unlock '+layer.name+' before moving its component.');}
 const action={kind:'moveComponent',layer:id,...params};if(dx||dy)nativeJournal(image).push(action);return action;
}
