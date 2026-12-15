import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const T=await import('three').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;});
const api=T&&await import('../skills/asset-3d-pipeline/scripts/hand-contact.mjs');
const opts={skip:!T&&'Install three to measure skin contact'};

test('hand contact CLI prints usage without a stack trace',opts,()=>{
  const cli=fileURLToPath(new URL('../skills/asset-3d-pipeline/scripts/hand-contact.mjs',import.meta.url));
  for(const [args,code] of [[[],3],[['--help'],0],[['-h'],0],[['--bad-option'],3]]){
    const {status,stdout,stderr}=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
    assert.equal(status,code);
    assert.doesNotMatch(stdout+stderr,/node:internal|    at /);
    if(args[0]!=='--bad-option')assert.match(code?stderr:stdout,/hand-contact\.mjs .*--out .*--palm/);
  }
});

test('triangle interiors detect penetration even with all corners outside the sphere',opts,()=>{
  const surface=[[-10,-10,0],[10,-10,0],[0,10,0]].map(p=>new T.Vector3(...p));
  const faces=Array.from({length:7},(_,i)=>[0,1,2,i]);
  for(const [z,expected] of [[2,-1],[3,0],[8,5]]){
    const gaps=api.distances(surface,faces,new T.Vector3(0,0,z),3);
    assert.deepEqual(gaps,Array(7).fill(expected));
    assert.equal(api.quality(gaps).depth,Math.max(0,-expected));
  }
});

test('missing hand regions cannot be counted as contact',opts,()=>{
  assert.throws(()=>api.quality([0,0,1,2,0,Infinity,0]),/missing region/);
});

test('palm field releases fingertips but preserves seams, joint ratios and unrelated bones',opts,()=>{
  const rows=[[[0,.46],[1,.36],[2,.18]],[[0,.46],[1,.36],[2,.18]],
    [[0,1]],[[0,.4],[3,.6]],[[0,.08],[2,.92]],[[2,1]]];
  const names=['RightForeArm','thumb_03_r','RightHand','LeftHand'];
  const top={groups:[[0,1],[2],[3],[4],[5]],of:[0,0,1,2,3,4],
    adj:[[1],[0,2],[1],[4],[3]].map(a=>new Set(a))};
  const rest=[0,0,0,0,95,95].map(y=>({y,z:y?0:102}));
  const out=api.palmField(top,rows,names,rest);
  assert.deepEqual(out[0],out[1]);
  assert.deepEqual(out[0].map(([b])=>b),[1,2]);
  assert.equal(out[0][0][1],out[0][1][1]*2);
  assert.deepEqual(out[4],[[2,1]]);
  for(const i of [2,3,5])assert.equal(out[i],rows[i]);
  for(const r of out)assert.ok(Math.abs(r.reduce((s,[,w])=>s+w,0)-1)<1e-6);
  assert.equal(rows[0][0][1],.46);
});

test('wrist transfer keeps duplicate vertices aligned and other influences intact',opts,()=>{
  const names=['RightHand','RightForeArm','thumb_01_r'];
  const rows=[[[0,.7],[1,.15],[2,.15]],[[0,.7],[1,.15],[2,.15]],[[1,1]]];
  const top={groups:[[0,1],[2]],adj:[new Set([1]),new Set([0])],of:[0,0,1]};
  const out=api.wristField({top},rows,names,[4,4,0],1,.5);
  assert.deepEqual(out[0],out[1]);
  assert.equal(out[0].find(([b])=>b===2)[1],.15);
  assert.ok(Math.abs(out[0].find(([b])=>b===0)[1]-.35)<1e-7);
  assert.equal(out[2],rows[2]);assert.equal(rows[0][0][1],.7);
});
