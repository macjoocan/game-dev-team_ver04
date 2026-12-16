import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const T=await import('three').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e});
const opts={skip:!T&&'Install three'};
const mod=k=>import('../skills/asset-3d-pipeline/scripts/'+k+'.mjs');
const sample=fileURLToPath(new URL('../samples/motion-court/source-motion/AnimationLibrary_Godot_Standard.glb',import.meta.url));

test('two bone preserves end orientation and limb lengths and limits unreachable targets',opts,async()=>{
  const {twoBone}=await mod('rig-ik'),{pos,rot,vec}=await mod('rig-solver');
  const a=new T.Bone(),b=new T.Bone(),c=new T.Bone();
  a.add(b);b.add(c);b.position.y=c.position.y=1;
  c.rotation.z=.3;
  const q=rot(c),target=vec(.5,1,0);
  assert.ok(twoBone(a,b,c,target,vec(1,0,0)));
  assert.ok(pos(c).distanceTo(target)<1e-6&&q.angleTo(rot(c))<1e-6);
  assert.ok(twoBone(a,b,c,vec(9,0,0),vec(0,1,0)));
  assert.ok(Math.abs(pos(c).x-2)<1e-6);
  assert.ok(twoBone(a,b,c,vec(.1,0,0),vec(0,1,0),90));
  assert.ok(Math.abs(pos(c).length()-Math.SQRT2)<1e-6);
});

test('warning ranking never rewards destroying trajectory or time',opts,async()=>{
  const {fidelity,compareCandidates,intervals}=await mod('rig-fidelity');
  const {settings}=await mod('rig-pipeline');
  const o=settings(),rows=[0,1,2].map((i)=>({t:i/10,flags:i?['R.bend']:[],R:{bend:110},
    pose:{p:{handR:[i===0?0:.2,0,0],handL:[0,0,0]},q:{R:[0,0,0,1],L:[0,0,0,1]},extent:[0]}}));
  const delayed=structuredClone(rows);delayed[1].pose.p.handR[0]=0;
  const changed=fidelity(rows,delayed,o);
  assert.equal(changed.pathMm,200);assert.equal(changed.peakShiftMs,100);
  assert.ok(changed.exceeded.includes('peakShiftMs'));
  const better={fidelity:fidelity(rows,rows,o),severity:1},worse={fidelity:changed,severity:0};
  assert.ok(compareCandidates(better,worse)<0);
  assert.equal(intervals(rows,o)[0].count,2);
});

test('grip easing, anchors and invalid correction windows',opts,async()=>{
  const {profileAt}=await mod('rig-grip'),{settings}=await mod('rig-pipeline');
  const keys=[{t:.1,amount:0},{t:.3,amount:1}];
  assert.equal(profileAt(keys,0),0);assert.equal(profileAt(keys,.4),1);
  assert.ok(Math.abs(profileAt(keys,.2)-.5)<1e-6);
  for(const c of [{gripBlend:keys.slice().reverse()},{gripBlend:[{t:.1,amount:2}]},{fidelity:{unknown:2}},
    {support:{propMm:[0,0,0],palmMm:[0,0,0]}},{contacts:[{side:'L',start:.1,end:.5},{side:'L',start:.4,end:.6}]},
    {rollDeg:60},{pivotMm:9}])assert.throws(()=>settings(c));
});

test('aligned twist helper shares roll without moving hand or changing held keys',opts,async()=>{
  const {loadRig,retarget,calibrate,rot,pos}=await mod('rig-solver');
  const {unpack,pack}=await mod('motion-filter'),{applyPose}=await mod('rig-contact');
  const {distribute}=await mod('rig-ik'),{settings}=await mod('rig-pipeline');
  const raw=fs.readFileSync(sample),source=await loadRig(raw),{doc,bin}=unpack(raw);
  const fore=source.ids.foreR,hand=source.ids.handR,h=doc.nodes.length;
  doc.nodes[fore].children=doc.nodes[fore].children.map(n=>n===hand?h:n);
  doc.nodes.push({name:'forearm_twist.R',children:[hand]});
  const skin=doc.skins[0];
  skin.joints.push(h);
  const acc=doc.accessors[skin.inverseBindMatrices],view=doc.bufferViews[acc.bufferView];
  const start=(view.byteOffset??0)+(acc.byteOffset??0),j=skin.joints.indexOf(fore);
  const stream=Buffer.concat([bin.subarray(start,start+64*acc.count),bin.subarray(start+j*64,start+j*64+64)]);
  acc.count++;acc.byteOffset=0;
  acc.bufferView=doc.bufferViews.push({buffer:0,byteOffset:bin.length,byteLength:stream.length})-1;
  const data=Buffer.concat([bin,stream]);doc.buffers[0].byteLength=data.length;
  const target=await loadRig(pack(doc,data),{},true);
  assert.equal(target.ids.twistR,h);
  const frames=retarget(source,target,source.animations.find(c=>c.name==='Idle_Loop')).frames.slice(0,6);
  const axes=calibrate(frames,target.bones);
  frames[2].q.handR.premultiply(new T.Quaternion().setFromAxisAngle(axes.R.fore,1.1));
  applyPose(target,frames[2]);const p=pos(target.bones.handR),q=rot(target.bones.handR);
  const copy=frames.map(f=>({...f,q:{...f.q}}));
  const stats=distribute(copy,frames,target,axes,settings({hold:[frames[5].t]}),1);
  assert.ok(stats.helpers>0);
  applyPose(target,copy[2]);
  assert.ok(pos(target.bones.handR).distanceTo(p)<1e-6&&rot(target.bones.handR).angleTo(q)<1e-6);
  assert.deepEqual(copy[5].q,frames[5].q);
  doc.nodes[h].rotation=[1,0,0,0];
  await assert.rejects(loadRig(pack(doc,data)),/aligned forearm/);
});

test('skin calibration round trips and rejects deformation regressions on a multi-primitive rig',opts,async()=>{
  const {loadRig,retarget}=await mod('rig-solver');
  const {calibrateSkin}=await mod('rig-calibrate'),{settings}=await mod('rig-pipeline');
  const raw=fs.readFileSync(sample),a=await loadRig(raw),b=await loadRig(raw);
  const {frames}=retarget(a,b,a.animations.find(c=>c.name==='Walk_Loop'));
  const r=await calibrateSkin(raw,frames.slice(0,6),settings({repairSkin:true}));
  assert.equal(r.report.status,'review');
  const chosen=r.report.trials.find(m=>m.id===r.report.selected);
  assert.ok(chosen.eligible&&chosen.restMm<.01);
  assert.ok(chosen.stretch<=r.report.trials[0].stretch+.02);
  const {plant}=await mod('rig-ik');
  assert.throws(()=>plant(frames,b,settings({contacts:[{side:'L',start:0,end:10}]}),1),/outside/);
});
