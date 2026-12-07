// Exact linear-premultiplied mip averages and explicit LOD area sampling.
struct MipParams { width:u32, height:u32, premultiply:u32, unused:u32 };
@group(0) @binding(0) var image:texture_2d<f32>;
@group(0) @binding(1) var output:texture_storage_2d<rgba32float,write>;
@group(0) @binding(2) var<uniform> mip:MipParams;
@compute @workgroup_size(8,8)
fn generate(@builtin(global_invocation_id) id:vec3<u32>){
 let size=textureDimensions(output);if(any(id.xy>=size)){return;}
 var pixel=vec4<f32>(0.0);
 if(mip.premultiply!=0u){
  if(id.x<mip.width&&id.y<mip.height){let p=textureLoad(image,vec2<i32>(id.xy),0);pixel=vec4<f32>(p.rgb*p.a,p.a);}
 }else{
  let base=vec2<i32>(id.xy*2u);let dimensions=vec2<i32>(textureDimensions(image));
  for(var y=0;y<2;y++){for(var x=0;x<2;x++){let pos=base+vec2<i32>(x,y);if(all(pos<dimensions)){pixel+=textureLoad(image,pos,0)*0.25;}}}
 }
 textureStore(output,vec2<i32>(id.xy),pixel);
}
