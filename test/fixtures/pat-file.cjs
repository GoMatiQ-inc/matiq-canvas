const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;},u16=n=>{const b=Buffer.alloc(2);b.writeUInt16BE(n);return b;};
function patFile(tiles){
 const records=tiles.map((tile,index)=>{const {width=2,height=2,depth=8,mode=3,name='Chosen PAT '+(index+1),pixels}=tile,channels=mode===3?3:1,n=width*height,rect=Buffer.concat([u32(0),u32(0),u32(height),u32(width)]),arrays=[];
  for(let ch=0;ch<channels;ch++){const data=Buffer.alloc(n*depth/8);for(let i=0;i<n;i++){const v=pixels?.[i*4+ch]??(ch===0?64:ch===1?128:191);if(depth===16)data.writeUInt16BE(v,i*2);else data[i]=v;}arrays.push(Buffer.concat([u32(1),u32(23+data.length),u32(depth),rect,u16(depth),Buffer.from([0]),data]));}
  arrays.push(...Array.from({length:24-channels},()=>u32(0)),u32(0));if(pixels){const data=Buffer.alloc(n*depth/8);for(let i=0;i<n;i++){if(depth===16)data.writeUInt16BE(pixels[i*4+3],i*2);else data[i]=pixels[i*4+3];}arrays.push(Buffer.concat([u32(1),u32(23+data.length),u32(depth),rect,u16(depth),Buffer.from([0]),data]));}else arrays.push(u32(0));
  const body=Buffer.concat([rect,u32(24),...arrays]),units=[...name.split('').map(c=>c.charCodeAt(0)),0],id=Buffer.from('test-'+index);return Buffer.concat([u32(1),u32(mode),u16(height),u16(width),u32(units.length),...units.map(u16),Buffer.from([id.length]),id,...(mode===2?[Buffer.from(Array.from({length:768},(_,i)=>i%3===0?9:i%3===1?20:210))]:[]),u32(3),u32(body.length),body]);});
 return Buffer.concat([Buffer.from('8BPT'),u16(1),u32(tiles.length),...records]);
}
const rgba=[64,128,191,128,210,40,70,255,30,180,90,255,0,0,0,0];
module.exports={patFile,rgba};
