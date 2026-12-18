import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const runner=fileURLToPath(new URL('../scripts/run-tests.mjs',import.meta.url));
const python=[process.env.PYTHON_BIN,'python3','python'].filter(Boolean).find(exe=>spawnSync(exe,['--version']).status===0);
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'test-execution-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const sub of ['scripts','test'])fs.mkdirSync(path.join(root,sub));
  fs.copyFileSync(path.join(path.dirname(runner),'qa-environment.mjs'),path.join(root,'scripts/qa-environment.mjs'));
  fs.copyFileSync(runner,path.join(root,'scripts/run-tests.mjs'));
  return root;
}
function run(root,args,env={}){
  const out=path.join(root,'report.json');
  const isolated={...process.env};
  delete isolated.GITHUB_STEP_SUMMARY;
  const r=spawnSync(process.execPath,['scripts/run-tests.mjs',...args,'--report',out],{cwd:root,env:{...isolated,...env},encoding:'utf8'});
  assert.ok(fs.existsSync(out),r.stdout+r.stderr);
  return {code:r.status,report:JSON.parse(fs.readFileSync(out,'utf8')),log:r.stdout+r.stderr};
}
test('missing interpreter is distinguishable from a failing test',t=>{
  const root=fixture(t);fs.writeFileSync(path.join(root,'test/any.test.py'),'raise AssertionError()');
  const r=run(root,['--python'],{PYTHON_BIN:path.join(root,'missing-python')});
  assert.equal(r.code,3);assert.equal(r.report.results[0].status,'unavailable');
});
test('optional Blender skip is visible in CI and blocks a strict request', {skip:!python},t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'test/any.test.py'),"print('SKIP: Blender unavailable')\nprint('OK (skipped=3)')\nraise SystemExit(77)");
  const summary=path.join(root,'summary.md'),env={PYTHON_BIN:python,GITHUB_STEP_SUMMARY:summary};
  const r=run(root,['--python'],env);
  assert.equal(r.code,0);assert.equal(r.report.results[0].skipped,3);
  assert.match(fs.readFileSync(summary,'utf8'),/skipped/);assert.doesNotMatch(r.log,/전부 통과/);
  assert.equal(run(root,['--python','--require-all'],env).code,3);
});
test('a failing Node assertion is a failure even with a skipped case',t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'test/mixed.test.mjs'),"import {test} from 'node:test';test('pass',()=>{});test.skip('skip',()=>{});test('fail',()=>{throw Error('regression');});");
  const r=run(root,['--node']);
  assert.equal(r.code,1);const result=r.report.results[0];
  assert.deepEqual([result.status,result.passed,result.failed,result.skipped],['failed',1,1,1]);
});
test('a suite with successful and skipped cases reports partial execution',t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'test/partial.test.mjs'),"import {test} from 'node:test';test('pass',()=>{});test.skip('skip',()=>{});");
  const r=run(root,['--node','--require-all']);
  assert.equal(r.code,3);assert.equal(r.report.results[0].status,'partial');
  assert.deepEqual([r.report.results[0].passed,r.report.results[0].skipped],[1,1]);
});
