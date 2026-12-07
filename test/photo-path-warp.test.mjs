import {test} from 'node:test';
import assert from 'node:assert/strict';
import {warpFrame,pointWarp} from '../src/photo-path-warp.mjs';
const record=(map=(u,v)=>[u*200,v*100])=>({version:1,warp:{style:'custom',bounds:[0,0,200,100],mesh:{us:[0,1],vs:[0,1],points:Array.from({length:16},(_,i)=>map(i%4/3,Math.floor(i/4)/3))}}});
test('Exact native bicubic controls roundtrip identity and reflected coordinates without source mutation',()=>{
 for(const map of [(u,v)=>[u*200,v*100],(u,v)=>[200-u*200,v*100]]){const input=record(map),before=structuredClone(input),frame=warpFrame(input);for(const p of [{x:0,y:0},{x:200,y:100},{x:63.2,y:41.7}]){const world=pointWarp(frame,p),local=pointWarp(frame,world,true);assert(Math.hypot(local.x-p.x,local.y-p.y)<1e-7);}assert.deepEqual(input,before);}
});
test('Globally certified nonlinear shear retains exact polynomial values and unique inverse',()=>{
 // u² has Bernstein coefficients [0,0,1/3,1]; the target y is 100v+500u².
 const input=record((u,v)=>[u*200,v*100]),coeff=[0,0,1/3,1];input.warp.mesh.points.forEach((p,i)=>p[1]+=500*coeff[i%4]);const frame=warpFrame(input);
 for(let y=0;y<=10;y++)for(let x=0;x<=10;x++){const p={x:x*20,y:y*10},world=pointWarp(frame,p);assert(Math.abs(world.x-p.x)<1e-10);assert(Math.abs(world.y-(p.y+500*(p.x/200)**2))<1e-10);const local=pointWarp(frame,world,true);assert(Math.hypot(local.x-p.x,local.y-p.y)<1e-6);}
});
test('Folded, malformed and outside fields refuse instead of returning an arbitrary inverse',()=>{
 const folded=record((u,v)=>[[0,200,-200,200][Math.round(u*3)],v*100]);assert.throws(()=>warpFrame(folded),/folds|certif|degenerate/);
 const invalid=record();invalid.warp.mesh.points[0][0]=Infinity;assert.throws(()=>warpFrame(invalid),/bounded|finite|Bezier/);
 const frame=warpFrame(record());assert.throws(()=>pointWarp(frame,{x:-1,y:10}),/inside/);assert.throws(()=>pointWarp(frame,{x:220,y:10},true),/inside/);
});

test('Certify actual source support while retaining exact native padded controls and outside refusal',()=>{
 const xs=[0,0,0,0,100/3,200/3,100,100,100,100],record={version:1,warp:{style:'custom',bounds:[-100,0,200,100],mesh:{us:[0,1/3,2/3,1],vs:[0,1],points:Array.from({length:40},(_,i)=>[xs[i%10],Math.floor(i/10)*100/3])}}},before=structuredClone(record);
 assert.throws(()=>warpFrame(record),/folds|certif|degenerate/);const frame=warpFrame(record,[0,0,100,100]);
 for(const p of [{x:0,y:0},{x:100,y:100},{x:40,y:63}]){const world=pointWarp(frame,p),local=pointWarp(frame,world,true);assert(Math.hypot(world.x-p.x,world.y-p.y)<1e-10);assert(Math.hypot(local.x-p.x,local.y-p.y)<1e-7);}
 assert.throws(()=>pointWarp(frame,{x:-1,y:40}),/inside/);assert.deepEqual(record,before);
});
test('Outward bounded De Casteljau certifies a partial native polynomial without accepting its folded remainder',()=>{
 const input=record(),xs=[0,200/3,400/3,-200/3];input.warp.mesh.points.forEach((p,i)=>p[0]=xs[i%4]);assert.throws(()=>warpFrame(input),/folds|certif|degenerate/);
 const frame=warpFrame(input,[0,0,80,100]);for(let x=0;x<=80;x+=10){const p={x,y:45},u=x/200,world=pointWarp(frame,p);assert(Math.abs(world.x-200*(u-4*u**3/3))<1e-10);assert(Math.hypot(pointWarp(frame,world,true).x-x,pointWarp(frame,world,true).y-45)<1e-6);}assert.throws(()=>pointWarp(frame,{x:81,y:45}),/inside/);
});

test('Unclamped one-patch preset source support can extend beyond its original box without changing coefficients',()=>{
 const input=record();input.warp.style='none';const before=structuredClone(input),frame=warpFrame(input,[-50,-25,250,125]);
 for(const point of [{x:-50,y:-25},{x:250,y:125},{x:0,y:0},{x:225,y:105}]){const world=pointWarp(frame,point),local=pointWarp(frame,world,true);assert(Math.hypot(world.x-point.x,world.y-point.y)<1e-10);assert(Math.hypot(local.x-point.x,local.y-point.y)<1e-7);}
 assert.deepEqual(input,before);assert.throws(()=>warpFrame(record(),[-1,0,200,100]),/custom or cylinder clamp/);
});
