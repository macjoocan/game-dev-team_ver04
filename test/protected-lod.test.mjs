import test from 'node:test';
import assert from 'node:assert/strict';
import {locks,optimize} from '../skills/asset-3d-pipeline/scripts/protected-lod.mjs';

test('protected LOD locks seams, mixed joints, wrists and fingers',()=>{
  const pos=Float32Array.from([0,0,0,0,0,0,1,0,0,2,0,0,3,0,0,4,0,0]);
  const joints=Uint8Array.from([0,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,0,3,0,0,0,0,0,0]);
  const w=Float32Array.from([1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0,.6,.4,0,0,1,0,0,0]);
  const {locked,reasons}=locks(pos,joints,w,['Spine','RightHand','thumb_02_r','Arm'],[]);
  assert.deepEqual([...locked],[1,1,1,1,1,0]);
  assert.deepEqual(reasons,{seam:2,anatomy:2,blend:1,boundary:0});
  w[0]=0;
  assert.throws(()=>locks(pos,joints,w,['Spine'],[]),/Unnormalized/);
});

test('open edges are protected independently of skin',()=>{
  const p=Float32Array.from([0,0,0,1,0,0,0,1,0]);
  const w=Float32Array.from([1,0,0,0,1,0,0,0,1,0,0,0]);
  assert.equal(locks(p,new Uint8Array(12),w,['Spine'],[0,1,2]).reasons.boundary,3);
});

test('invalid ratio or GLB never reaches simplification',()=>{
  assert.throws(()=>optimize(Buffer.alloc(0),null,1),/ratio/);
  assert.throws(()=>optimize(Buffer.alloc(0),null),/GLB/);
});
