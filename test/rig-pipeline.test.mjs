import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const T=await import('three').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e});
const opts={skip:!T&&'Install three before testing the 3D pipeline'};
const api=T&&await import('../skills/asset-3d-pipeline/scripts/rig-pipeline.mjs');
const solver=T&&await import('../skills/asset-3d-pipeline/scripts/rig-solver.mjs');
const contact=T&&await import('../skills/asset-3d-pipeline/scripts/rig-contact.mjs');
const sample=fileURLToPath(new URL('../samples/motion-court/source-motion/AnimationLibrary_Godot_Standard.glb',import.meta.url));

test('swing and twist are independent and quaternion sign does not matter',opts,()=>{
  const y=solver.vec(0,1,0),x=solver.vec(1,0,0);
  const roll=new T.Quaternion().setFromAxisAngle(y,.7);
  const q=new T.Quaternion().setFromAxisAngle(x,1.4).multiply(roll);
  const out=solver.limitAxis(q,y,y,45,1);
  assert.ok(Math.abs(y.angleTo(y.clone().applyQuaternion(out))*solver.degrees-45)<1e-6);
  for(const a of [q,out,new T.Quaternion(...q.toArray().map(x=>-x))])
    assert.ok(Math.abs(solver.twist(a,y)-.7*solver.degrees)<1e-6);
});
test('elbow pole corrects a reversed sample, protecting both neighbours of a hold',opts,()=>{
  const y=solver.vec(0,1,0),z=solver.vec(0,0,1);
  const axis={fore:y,palm:y,arm:y,pole:z};
  const q=new T.Quaternion().setFromAxisAngle(solver.vec(1,0,0),-.8);
  const frames=[0,.1,.2,.3].map(t=>({t,q:{handR:new T.Quaternion(),handL:new T.Quaternion(),foreR:q,foreL:q}}));
  const out=solver.correct(frames,{R:axis,L:axis},api.settings({hold:[.15]}),1);
  assert.ok(out[0].q.foreR.angleTo(new T.Quaternion())<1e-6);
  assert.ok(out[1].q.foreR.angleTo(q)<1e-6&&out[2].q.foreR.angleTo(q)<1e-6);
  assert.equal(frames[0].q.foreR,q);
});
test('box inset detects face interiors with all three vertices outside',opts,()=>{
  const tri=new T.Triangle(solver.vec(-3,-3,0),solver.vec(3,-3,0),solver.vec(0,3,0));
  const score=contact.measure([{tri,label:'thumb'}],solver.vec(.01,.01,.01),'thumb');
  assert.ok(score.inset>9.98);assert.equal(score.gap,0);
});
test('invalid config and incomplete mapping are rejected',opts,async()=>{
  for(const c of [{elbow:181},{travelMm:-1},{hold:[NaN]},{boxMm:[-1,1,1]},{typo:true}])assert.throws(()=>api.settings(c));
  await assert.rejects(solver.loadRig(fs.readFileSync(sample),{handR:'absent'}),/Missing bones/);
});
test('multi-primitive target round trips with three candidates and independent QA',opts,async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'rig-pipeline-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const args={source:sample,target:sample,clip:'Idle_Loop',config:{hold:[.1]},out:path.join(folder,'review')};
  const report=await api.runPipeline(args);
  assert.equal(report.status,'review');assert.equal(report.models.length,3);
  assert.equal(report.prop.proxy,true);assert.equal(report.ratio,1);
  assert.equal(report.models[0].samples,report.keys*2-1);
  for(const file of ['index.html','report.json','SkeletonUtils.js','GLTFLoader.js','BufferGeometryUtils.js','three.module.js','three.core.js']){
    assert.ok(fs.statSync(path.join(args.out,file)).size>0);
  }
  const q=[];
  for(const {id,rows} of report.models){
    assert.ok(rows.every(r=>Number.isFinite(r.R.worldRate)&&Number.isFinite(r.inset)));
    const rig=await solver.loadRig(fs.readFileSync(path.join(args.out,id+'.glb')),{},true);
    assert.equal(rig.names.get('ReviewBox').parent,rig.bones.handR);
    const clip=rig.animations[0];
    q.push(clip.tracks.filter(t=>t.name.endsWith('.quaternion')).map(t=>Array.from(t.createInterpolant().evaluate(.1))));
  }
  assert.deepEqual(q[0],q[1]);assert.deepEqual(q[0],q[2]);
  await assert.rejects(api.runPipeline(args),/new output/);
  await assert.rejects(api.runPipeline({...args,out:path.join(folder,'missing'),clip:'missing'}),/Missing or ambiguous/);
});
