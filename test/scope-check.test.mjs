import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const dir = fileURLToPath(new URL('../skills/gdd-completeness-checker/', import.meta.url));
const script = path.join(dir, 'scripts/scope-check.mjs');
const run = (...args) => spawnSync(process.execPath, [script, ...args], {encoding:'utf8'});
function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-'));
  t.after(() => fs.rmSync(temp, {recursive:true,force:true}));
  const file = path.join(temp, 'scope.json');
  const trace = path.join(temp, 'trace.json');
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'references/scope-example.json'), 'utf8'));
  const check = (...args) => {
    fs.writeFileSync(file, JSON.stringify(data));
    const result = run(file,'--json',...args);
    return {code:result.status, ...JSON.parse(result.stdout)};
  };
  return {data,check,file,trace,temp};
}

test('scope: the example preserves every pillar through cumulative cuts', t => {
  const {check} = fixture(t);
  const r = check();
  assert.equal(r.code,0);
  assert.deepEqual(r.scenarios.map(s => s.removed), [['guild'],['guild','postcard'],['guild','postcard','journal']]);
  assert.equal(r.scenarios[0].cases,null);
});
test('scope: a wrong cut order breaks an intermediate stage only', t => {
  const {data,check} = fixture(t);
  data.cutOrder.reverse();
  const r = check();
  assert.equal(r.code,1);
  assert.deepEqual(r.scenarios[1].blocked,[['postcard','journal']]);
  assert.ok(r.scenarios[2].ok);
});
test('scope: a trial starts at baseline and propagates to QA cases', t => {
  const {data,check,trace} = fixture(t);
  fs.writeFileSync(trace,JSON.stringify({requirements:data.features.map(({id})=>({id})),
    cases:[{id:'Q1',requirementId:'postcard'},{id:'Q2',requirementId:'forecast'}]}));
  const r = check('--trace',trace,'--cut','route');
  assert.equal(r.code,1);
  const trial = r.scenarios.at(-1);
  assert.deepEqual(trial.removed,['guild','route']);
  assert.deepEqual(trial.lostMust,['route','cargo']);
  assert.deepEqual(trial.uncovered,['항로 선택','화물 관리']);
  assert.deepEqual(trial.cases,['Q1']);
  assert.ok(trial.blocked.some(path => path.join('/')==='postcard/journal/route'));
  assert.equal(r.scenarios[0].ok,true);
});
test('scope: a single combined cut can remove the last supporting feature', t => {
  const {data,check} = fixture(t);
  data.features[3].pillars.push('화물 관리');
  const trial = check('--cut','cargo','--cut','detour').scenarios.at(-1);
  assert.deepEqual(trial.uncovered,['화물 관리']);
});
test('scope: removed prerequisites, cycles and unmapped features cannot pass', t => {
  const {data,check} = fixture(t);
  data.features[0].dependsOn=['guild'];
  data.features[1].pillars=[];
  data.features[4].dependsOn=['postcard'];
  const r = check();
  assert.equal(r.code,1);
  assert.match(r.issues.join(' '),/순환/);
  assert.match(r.issues.join(' '),/forecast/);
  assert.deepEqual(r.scenarios[0].lostMust,['route','cargo']);
});
test('scope: omitting an optional feature from the order cannot hide a broken plan', t => {
  const {data,check} = fixture(t);
  data.cutOrder=['postcard'];
  data.features[0].dependsOn=['journal'];
  const r = check();
  assert.equal(r.code,1);
  assert.deepEqual(r.scenarios.at(-1).lostMust,['route','cargo']);
});
test('scope: invalid type, unknown link or duplicate ID is not measurable', t => {
  const {data,check} = fixture(t);
  assert.equal(check('--cut','missing').code,3);
  data.features[0].dependsOn=['unknown'];
  assert.equal(check().code,3);
  data.features[0].dependsOn=[];
  data.features[0].pillars='항로 선택';
  assert.equal(check().code,3);
  data.features[0].pillars=['항로 선택'];
  data.features.push(data.features[0]);
  assert.equal(check().code,3);
});
test('scope: GDD table draft keeps IDs, invents no priorities and never overwrites', t => {
  const {file,trace,temp,check} = fixture(t);
  const md = path.join(temp,'design.md');
  fs.writeFileSync(md,'| ID | 규칙 | 수용 기준 |\n| --- | --- | --- |\n| R1 | 경로 선택 | 항로가 바뀐다 |\n');
  const draft = spawnSync(process.execPath,[path.join(dir,'scripts/trace-draft.mjs'),md,trace]);
  assert.equal(draft.status,0);
  assert.equal(run('--draft',trace,file).status,0);
  const raw = fs.readFileSync(file,'utf8');
  assert.deepEqual(JSON.parse(raw).features,[{id:'R1',priority:null,pillars:[],dependsOn:[]}]);
  assert.equal(run(file).status,3);
  assert.equal(run('--draft',trace,file).status,3);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  const mismatch = check('--trace',trace);
  assert.equal(mismatch.code,3);
  assert.match(mismatch.message,/R1/);
});
