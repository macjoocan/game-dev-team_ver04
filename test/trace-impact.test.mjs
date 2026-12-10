import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const cli=path.join(root,'skills/gdd-completeness-checker/scripts/trace-impact.mjs');
const sample=path.join(root,'samples/silver-stage-01');
function check(t,edit,extra=[]){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'impact-rule-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const config=JSON.parse(fs.readFileSync(path.join(sample,'config.json'),'utf8'));
  edit(config);
  const proposed=path.join(dir,'proposal.json');fs.writeFileSync(proposed,JSON.stringify(config));
  const r=spawnSync(process.execPath,[cli,path.join(sample,'impact-map.json'),'--before',path.join(sample,'config.json'),'--after',proposed,...extra],{encoding:'utf8'});
  return {code:r.status,...JSON.parse(r.stdout)};
}
test('first slash timing invalidates six specific review targets',t=>{
  const r=check(t,c=>{c.attacks[0].impactMs+=20;});
  assert.equal(r.code,3);assert.equal(r.status,'review_required');
  assert.equal(r.changes[0].after-r.changes[0].before,20);
  assert.deepEqual(r.changes[0].targets.map(t=>t.area),['충돌 판정','적 피격','이펙트','소리','기준 GIF','회귀 검사']);
  assert.ok(r.changes[0].targets.every(t=>t.linked));
});
test('a change to running speed does not invalidate first slash timing',t=>{
  const r=check(t,c=>{c.player.runSpeed++;});assert.equal(r.code,0);assert.deepEqual(r.changes,[]);
});
test('deleted rule input requires investigation',t=>{
  const r=check(t,c=>{delete c.attacks[0].impactMs;});assert.equal(r.code,3);assert.equal(r.status,'incomplete');assert.ok(r.gaps.length);
});
test('maps design changes to existing trace case IDs',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'impact-cases-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const trace=path.join(dir,'trace.json'),id='stage01.slash1.impact';
  fs.writeFileSync(trace,JSON.stringify({requirements:[{id}],cases:[{id:'first.contact',requirementId:id}]}));
  const r=check(t,c=>{c.attacks[0].impactMs++;},['--trace',trace]);
  assert.deepEqual(r.changes[0].qaCases,['first.contact']);assert.deepEqual(r.gaps,[]);
});
test('GDD row moves are ignored and acceptance edits follow the stable requirement ID',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'impact-markdown-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const write=(name,body)=>fs.writeFileSync(path.join(dir,name),body);
  const stage=(name,text)=>{
    const source=path.join(dir,name+'.md'),out=path.join(dir,name+'.json');
    fs.writeFileSync(source,text);
    const r=spawnSync(process.execPath,[path.join(path.dirname(cli),'trace-draft.mjs'),source,out],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);return out;
  };
  const table='| ID | 규칙 | 수용 기준 |\n| --- | --- | --- |\n| slash | 첫 접촉 | 피격 1회 |\n';
  const before=stage('before',table),moved=stage('moved','설명\n\n'+table),changed=stage('changed',table.replace('피격 1회','첫 틱에 피격 1회'));
  write('map.json',JSON.stringify({source:'before.json',rules:[{requirementId:'slash',targets:[{area:'QA',path:'before.md',check:'피격 반응 확인'}]}]}));
  const run=after=>spawnSync(process.execPath,[cli,path.join(dir,'map.json'),'--before',before,'--after',after],{encoding:'utf8'});
  assert.equal(run(moved).status,0);
  const updated=run(changed);assert.equal(updated.status,3);
  assert.equal(JSON.parse(updated.stdout).changes[0].after.acceptance,'첫 틱에 피격 1회');
});
