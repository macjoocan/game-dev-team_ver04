import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {assess} from '../scripts/game-quality.mjs';
import {benchmark,compareTrials} from '../scripts/team-benchmark.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
function folder(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'team-quality-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return name=>path.join(dir,name);
}
test('benchmarks enforce repeat counts and run three isolated tasks',()=>{
  assert.throws(()=>benchmark(0));
  const r=benchmark(1);
  assert.equal(r.samples.length,3);
  for(const s of r.samples)assert.ok(s.pass&&s.durationMs>0,JSON.stringify(s));
});
test('workflow comparison requires distinct verified traces and a common task',t=>{
  const p=folder(t);
  const rows=['plain','previous','current'].map(variant=>{
    fs.writeFileSync(p(variant),variant);
    return {task:'demo',variant,inputHash:sha('input'),trace:variant,traceHash:sha(variant),
      durationMs:30,tokens:45,defects:0,rework:1,firstApproval:false,quality:3,reviewer:'test',rubric:'rubric'};
  });
  const compare=()=>{fs.writeFileSync(p('trials.json'),JSON.stringify(rows));return compareTrials(p('trials.json'))};
  assert.equal(compare().metrics[0].firstApprovalRate,0);
  rows[0].inputHash=sha('other');assert.throws(compare);
  rows[0].inputHash=sha('input');fs.writeFileSync(p('current'),'tampered');assert.throws(compare);
});
test('quality distinguishes missing approvals, edited evidence, recorded failures and release scope',t=>{
  const p=folder(t),file=p('report.json');
  fs.writeFileSync(p('clip'),'bytes');
  const item={file:'clip',sha256:sha('bytes'),result:'pass'};
  const data={version:1,build:sha('game'),platform:'web',scope:'prototype',captures:[item],reference:item,
    capabilities:{save:false,background:false,update:false},
    checks:Object.fromEntries(['launch','firstPlay','win','loss','restart','smallScreen'].map(k=>[k,{...item}]))};
  function save(){fs.writeFileSync(file,JSON.stringify(data))}
  save();const r=assess(file);
  assert.equal(r.exit,3);
  const feedback={signature:r.signature,reviewer:'test',ratings:Object.fromEntries(['harmony','reference','timing','feel'].map(k=>[k,{result:'pass',note:'test'}]))};
  assert.equal(assess(file,feedback).exit,0);
  fs.writeFileSync(p('clip'),'changed');assert.equal(assess(file,feedback).exit,3);
  fs.writeFileSync(p('clip'),'bytes');data.checks.loss.result='fail';save();assert.equal(assess(file,feedback).exit,1);
  data.checks.loss.result='pass';data.scope='release';data.capabilities.update=true;save();
  const release=assess(file,feedback);
  assert.equal(release.exit,3);
  assert.ok(['install','update','rollback','production','feel'].every(key=>release.rows.some(x=>x.key===key&&x.result==='unknown')));
});
