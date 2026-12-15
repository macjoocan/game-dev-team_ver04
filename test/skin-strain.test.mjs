import {test} from 'node:test';
import assert from 'node:assert/strict';
import {topology,strain,relax} from '../skills/asset-3d-pipeline/scripts/skin-strain.mjs';
const point=(x,y)=>({x,y,toArray:()=>[x,y,0],distanceTo:v=>Math.hypot(x-v.x,y-v.y)});
const pts=[point(0,0),point(1,0),point(0,1),point(0,0),point(1,0),point(0,-1)];
const t=topology(pts,[0,1,2,3,4,5]);
const weights=pts.map((_,i)=>[[i===0?1:0,1]]);
const heat=[15,0,0,0,0,0],settings={threshold:10,passes:2,strength:.5};
test('split and extension use distinct rest references',()=>{
  const p=pts.slice();p[3]=point(-.02,0);
  const r=strain(p,t,new Float32Array(6));
  assert.deepEqual(r.split,[0,3]);assert.equal(r.gap,20);assert.ok(Math.abs(r.stretch-20)<1e-6);
});
test('boundary copies converge without mutating source or neighbours',()=>{
  const result=relax(t,weights,heat,[],settings);
  assert.deepEqual(result[0],result[3]);assert.deepEqual(weights[0],[[1,1]]);
  assert.equal(result[1],weights[1]);assert.equal(result[0].reduce((n,[,w])=>n+w,0),1);
});
test('lock applies across UV copies',()=>{
  assert.deepEqual(relax(t,weights,heat,[true],settings),weights);
});
test('shells touching at a single point do not exchange weights',()=>{
  const p=pts.slice();p[4]=point(-1,0);
  const disconnected=topology(p,[0,1,2,3,4,5]);
  assert.deepEqual(relax(disconnected,weights,heat,[],settings),weights);
});
