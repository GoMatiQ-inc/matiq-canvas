// The native float RGB surface stores linear light; integer RGB stores sRGB values.
function nativeColor(value,depth=32){
 if(typeof value!=='string'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value))throw Error('Choose a hexadecimal RGB color before native processing.');
 const channels=[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255);
 if(depth===32)for(let i=0;i<3;i++){const v=channels[i];channels[i]=v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;}
 return [...channels,value.length===9?parseInt(value.slice(7,9),16)/255:1];
}
module.exports={nativeColor};
