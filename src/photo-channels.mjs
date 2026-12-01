export const componentPaintTools=Object.freeze(['brush','pencil','erase','blur','sharpen','smudge','dodge','burn','sponge']);
const components={red:0,green:1,blue:2};
export function componentIndex(value){
 if(value===undefined)return null;
 if(typeof value!=='string'||!Object.hasOwn(components,value))throw Error('Choose Red, Green, Blue or RGB composite before painting.');
 return components[value];
}
export function componentForView(view){
 if(view===undefined||view==='RGB composite')return undefined;
 const value=typeof view==='string'?view.toLowerCase():view;componentIndex(value);return value;
}
export function channelViewMatrix(view){
 const index=componentIndex(componentForView(view));if(index===null)return null;
 const row=[0,0,0,0,0];row[index]=1;return [...row,...row,...row,0,0,0,1,0].join(' ');
}
