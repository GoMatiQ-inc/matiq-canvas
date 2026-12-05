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
