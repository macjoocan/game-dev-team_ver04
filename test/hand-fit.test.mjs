import {test} from 'node:test';
import assert from 'node:assert/strict';
const T=await import('three').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;});
const api=T&&await import('../skills/asset-3d-pipeline/scripts/hand-fit.mjs');
const opts={skip:!T&&'Install three to run hand-fit tests'};
test('arm correction clamps bend while preserving twist and leaves source untouched',opts,()=>{
  const {Quaternion:Q,Vector3:V}=T;
  const x=new V(1,0,0),y=new V(0,1,0);
  const twist=new Q().setFromAxisAngle(y,0.7);
  const pose=new Q().setFromAxisAngle(x,Math.PI/2).multiply(twist);
  const before=pose.clone();
  for(const [limit,blend,expected] of [[50,1,50],[50,.5,70],[125,1,90]]){
    const next=api.limitBend(new Q(),pose,limit,blend);
    assert.ok(next.angleTo(new Q().setFromAxisAngle(x,expected*Math.PI/180).multiply(twist))<1e-6);
  }
  assert.deepEqual(pose,before);
});
test('ball target produces normalized finger rotations and reduces endpoint gap',opts,()=>{
  const chain=[.08,.025,.02].map(y=>({translation:[0,y,0],rotation:[0,0,0,1]}));
  const ball=new T.Vector3(-.04,.072,0);
  const before=api.fitFinger(chain,ball,.028,0),after=api.fitFinger(chain,ball,.028,1);
  assert.ok(after.rotations.every(q=>Math.abs(q.length()-1)<1e-6));
  assert.ok(Math.abs(after.errors.at(-1))<Math.abs(before.errors.at(-1)));
});
test('refuse invalid input before baking a partial pose',opts,()=>{
  assert.throws(()=>api.generate(Buffer.alloc(0),1),/GLB/);
  assert.throws(()=>api.generate(Buffer.alloc(0),1,100),/radius/);
  assert.throws(()=>api.generate(Buffer.alloc(0),1,28,-1),/bend/);
});
test('courier Attack isolated wrist change stays on its animated path',opts,()=>{
  const Q=T.Quaternion,V=T.Vector3;
  const poses=[26,44.34,22].map(deg=>new Q().setFromAxisAngle(new V(1,0,0),deg*Math.PI/180));
  assert.deepEqual(api.sustainedLimit(new Q(),poses,1,40,1),poses[1]);
  poses[0]=poses[1].clone();
  const reduced=api.sustainedLimit(new Q(),poses,1,40,1);
  assert.ok(Math.abs(reduced.angleTo(new Q())*180/Math.PI-40)<1e-6);
});
test('finger fit preserves opposition and lateral motion even with an off-axis guide',opts,()=>{
  const Q=T.Quaternion,V=T.Vector3;
  const original=new Q().setFromAxisAngle(new V(0,1,0),1.13);
  const target=original.clone().multiply(new Q().setFromAxisAngle(new V(-1,0,1).normalize(),1.3));
  assert.deepEqual(api.followCurl(original,target,'thumb',0,1),original);
  const after=api.followCurl(original,target,'index',0,.65);
  const delta=original.clone().invert().multiply(after);
  assert.ok(Math.abs(delta.z)+Math.abs(delta.y)<1e-8);
  assert.ok(Math.abs(original.angleTo(after)*180/Math.PI-4.55)<1e-6);
  const reverse=original.clone().multiply(new Q().setFromAxisAngle(new V(1,0,0),1));
  assert.ok(api.followCurl(original,reverse,'index',0,1).angleTo(original)<1e-6);
  assert.ok(api.followCurl(original,new Q(...target.toArray().map(n=>-n)),'index',0,.65).angleTo(after)<1e-6);
});
