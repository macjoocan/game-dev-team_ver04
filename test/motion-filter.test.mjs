import test from 'node:test';
import assert from 'node:assert/strict';
import {filterRotations} from '../skills/asset-3d-pipeline/scripts/motion-filter.mjs';

const q = angle => [0, 0, Math.sin(angle/2), Math.cos(angle/2)];
test('filter damps isolated rotation while keeping boundary keys intact',()=>{
  const values=[q(0),q(0.4),q(0)];
  const {keys,changed}=filterRotations([0,1,2],values,[],0.5);
  assert.equal(changed,1);
  assert.equal(keys[0],values[0]);
  assert.equal(keys[2],values[2]);
  assert.ok(Math.abs(keys[1][2]-q(0.2)[2])<1e-6);
  assert.ok(Math.abs(Math.hypot(...keys[1])-1)<1e-6);
});
test('filter preserves both keys bracketing protected sample',()=>{
  const values=[q(0),q(0.4),q(-0.4),q(0)];
  const result=filterRotations([0,1,2,3],values,[1.5],0.5);
  assert.deepEqual(result,{keys:values,changed:0});
});
test('filter preserves constant angular velocity with uneven times and quaternion sign flip',()=>{
  const values=[q(0),q(.2).map(x=>-x),q(.6)];
  assert.equal(filterRotations([0,1,3],values,[],0.5).changed,0);
});
test('reject invalid timestamps and quaternion data',()=>{
  assert.throws(()=>filterRotations([0,0],[q(0),q(1)],[],0.5));
  assert.throws(()=>filterRotations([0],[[0,0,0,0]],[],0.5));
});
