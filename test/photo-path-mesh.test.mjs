import {test} from 'node:test';
import assert from 'node:assert/strict';
import {puppetMeshFrame,pointPuppet,segmentPuppet,cubicPuppet} from '../src/photo-path-mesh.mjs';
const mesh=()=>({verts:[[0,0],[10,0],[10,10],[0,10]],deformed:[[0,0],[12,0],[14,10],[0,10]],tris:[[0,1,2],[0,2,3]]});
test('Native triangle coordinates roundtrip anchors and shared edges without changing source data',()=>{
 const source=mesh(),before=structuredClone(source),frame=puppetMeshFrame(source);
 for(const p of [{x:2,y:3},{x:8,y:2},{x:5,y:5},{x:0,y:0}]){const world=pointPuppet(frame,p),local=pointPuppet(frame,world,true);assert(Math.hypot(local.x-p.x,local.y-p.y)<1e-10);}
 assert.deepEqual(source,before);assert.deepEqual(pointPuppet(frame,{x:5,y:5}),{x:7,y:5});
});
test('A segment crossing native triangles retains its exact piecewise geometry',()=>{
 const frame=puppetMeshFrame(mesh()),points=segmentPuppet(frame,{x:0,y:8},{x:10,y:2});assert.equal(points.length,3);assert(Math.abs(points[1].x-7)<1e-10);assert(Math.abs(points[1].y-5)<1e-10);
});
test('Folded, malformed, outside and genuinely ambiguous inverses fail visibly',()=>{
 for(const mutate of [m=>m.tris[0][2]=99,m=>m.deformed[1]=[-10,0],m=>m.verts[0][0]=Infinity]){const m=mesh();mutate(m);assert.throws(()=>puppetMeshFrame(m),/native|Unfold/);}
 const frame=puppetMeshFrame(mesh());assert.throws(()=>pointPuppet(frame,{x:20,y:20}),/inside/);
 const overlap={verts:[[0,0],[10,0],[0,10],[20,0],[30,0],[20,10]],deformed:[[0,0],[10,0],[0,10],[0,0],[10,0],[0,10]],tris:[[0,1,2],[3,4,5]]};
 assert.throws(()=>pointPuppet(puppetMeshFrame(overlap),{x:2,y:2},true),/overlapping/);
});

test('Curved paths split at native triangle edges and retain exact Bezier pieces',()=>{
 const frame=puppetMeshFrame(mesh()),p=[{x:0,y:8},{x:3,y:8},{x:7,y:2},{x:10,y:2}],parts=cubicPuppet(frame,p);
 assert.equal(parts.length,2);assert(Math.abs(parts[0][3].x-7)<1e-7);assert(Math.abs(parts[0][3].y-5)<1e-7);assert.deepEqual(parts[0][3],parts[1][0]);
 const at=(p,t)=>{const u=1-t;return {x:u*u*u*p[0].x+3*u*u*t*p[1].x+3*u*t*t*p[2].x+t*t*t*p[3].x,y:u*u*u*p[0].y+3*u*u*t*p[1].y+3*u*t*t*p[2].y+t*t*t*p[3].y};};
 for(let i=0;i<parts.length;i++)for(const t of [.1,.5,.9]){const expected=pointPuppet(frame,at(p,(i+t)/2)),actual=at(parts[i],t);assert(Math.hypot(expected.x-actual.x,expected.y-actual.y)<1e-7);}
});
