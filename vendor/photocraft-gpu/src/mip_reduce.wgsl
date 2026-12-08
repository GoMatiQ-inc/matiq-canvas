struct Params { source:vec4<i32>, size:vec4<u32>, band:vec4<u32> };
@group(0) @binding(0) var image:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> accumulation:array<vec4<f32>>;
@group(0) @binding(2) var<uniform> params:Params;
@group(0) @binding(3) var<storage,read_write> counters:array<atomic<u32>>;
fn direct(left:f32,top:f32,right:f32,bottom:f32)->vec4<f32>{
 var sum=vec4<f32>(0.0);if(right<=left||bottom<=top){return sum;}
 for(var y=i32(floor(top));y<i32(ceil(bottom));y++){let wy=min(bottom,f32(y+1))-max(top,f32(y));for(var x=i32(floor(left));x<i32(ceil(right));x++){
  let weight=(min(right,f32(x+1))-max(left,f32(x)))*wy;sum+=textureLoad(image,vec2<i32>(x,y),0)*weight;
 }}return sum;
}
@compute @workgroup_size(8,8)
fn reduce(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x>=params.size.z||id.y>=params.band.y){return;}
 let scale=vec2<f32>(params.size.xy)/vec2<f32>(params.size.zw);
 let pixel=vec2<f32>(f32(id.x),f32(id.y+params.band.x));
 let lower=max(pixel*scale-vec2<f32>(params.source.xy),vec2<f32>(0.0));
 let upper=min((pixel+vec2<f32>(1.0))*scale-vec2<f32>(params.source.xy),vec2<f32>(params.source.zw));
 if(any(upper<=lower)){return;}
 var lod=params.band.z;var unit=f32(1u<<lod);var first=ceil(lower/unit);var last=floor(upper/unit);
 while(lod>0u&&any(last<=first)){lod-=1u;unit=f32(1u<<lod);first=ceil(lower/unit);last=floor(upper/unit);}
 var sum=vec4<f32>(0.0);var reads=0u;
 if(any(last<=first)){sum=direct(lower.x,lower.y,upper.x,upper.y);}
 else{
  for(var y=i32(first.y);y<i32(last.y);y++){for(var x=i32(first.x);x<i32(last.x);x++){sum+=textureLoad(image,vec2<i32>(x,y),i32(lod))*unit*unit;if(lod>0u){reads+=1u;}}}
  let inside0=first*unit;let inside1=last*unit;
  sum+=direct(lower.x,lower.y,upper.x,inside0.y);
  sum+=direct(lower.x,inside1.y,upper.x,upper.y);
  sum+=direct(lower.x,inside0.y,inside0.x,inside1.y);
  sum+=direct(inside1.x,inside0.y,upper.x,inside1.y);
 }
 if(reads>0u){atomicAdd(&counters[0],reads);}
 let index=id.y*params.size.z+id.x;accumulation[index]+=sum/(scale.x*scale.y);
}
