import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { review, draft } from '../scripts/idea-review.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const cli=path.join(root,'scripts/idea-review.mjs');
const temp=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'idea-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
};

// Isolated protocol fixtures only. No writes to real player records.
function fixture(t) {
  const dir=temp(t), file=path.join(dir,'ideas.json'), events=path.join(dir,'events.jsonl');
  const plan=read('samples/idea-review/ideas.json');
  plan.build='abcdef1';
  plan.synthetic=false;
  plan.alternatives.pop();
  const arm=wins=>({wins,n:1000,winRate:{p:wins/1000}});
  const bot={placeholder:false,synthetic:false,configHash:'1'.repeat(64),change:{key:'accuracy',before:0.6,after:0.7},
    meta:{seed:42,runs:1000,policy:'greedy',commit:plan.build,dirty:false,ab:'accuracy=0.7'},
    a:arm(410),b:arm(500),targets:{winRate:[0.35,0.55]}};
  const rows=[];
  function group(candidate, n, completed, hinted=false) {
    for(let i=0;i<n;i++){
      const session_id='test-session-'+rows.length, participant_id='test-person-'+rows.length;
      rows.push({event:'session_start',session_id,participant_id,source:'human',cohort:plan.cohort,
        study_id:plan.study,ab:candidate===plan.baseline?null:plan.alternatives[0].ab,
        build_version:plan.build,candidate_id:candidate});
      const step={step_id:plan.behavior.step,session_id};
      rows.push({...step,event:'ftue_step'});
      if(i<completed)rows.push({...step,event:'ftue_step_complete'});
      rows.push({event:'session_end',session_id,hinted});
    }
  }
  function run(){
    fs.writeFileSync(file,JSON.stringify(plan));
    fs.writeFileSync(events,rows.map(r=>JSON.stringify(r)).join('\n'));
    const result=path.join(dir,plan.alternatives[0].result);
    fs.mkdirSync(path.dirname(result),{recursive:true});
    fs.writeFileSync(result,JSON.stringify(bot));
    return review(file,rows.length?events:undefined);
  }
  return {dir,plan,bot,group,rows,run};
}

test('idea review: real scaffold pairs both arms and leaves synthetic play unmeasured',t=>{
  const out=path.join(temp(t),'example');
  const demo=spawnSync(process.execPath,[path.join(root,'samples/idea-review/demo.mjs'),out],{encoding:'utf8'});
  assert.equal(demo.status,0,demo.stderr);
  const result=review(path.join(out,'ideas.json'));
  assert.deepEqual(result.rows.map(r=>r.bot.code),[0,1]);
  assert.deepEqual(result.rows.map(r=>r.human.code),[3,3]);
  assert.equal(result.rows[0].bot.base.p,result.rows[1].bot.base.p);
  assert.equal(result.rows[0].bot.baselineJudge.verdict,'측정 불가');
  assert.equal(result.code,1);
  assert.equal(result.approved,false);
  const protocol=spawnSync(process.execPath,[cli,path.join(out,'ideas.json'),'--protocol'],{encoding:'utf8'});
  assert.equal(protocol.status,0);
  assert.match(protocol.stdout,/^## 참여자에게 읽어 줄 과제$/m);
  assert.match(protocol.stdout,/힌트 없이/);
});

test('idea review: an experiment becomes a non-overwriting draft without invented thresholds',t=>{
  const input='samples/candidate-harness/planning/experiment.json', output=path.join(temp(t),'ideas.json');
  const source=read(input);
  const d=draft(source);
  assert.equal(d.alternatives[0].id,'alternative');
  assert.equal(d.behavior.minPlayers,null);
  assert.equal(d.balance.seed,source.conditions.seed);
  const invoke=()=>spawnSync(process.execPath,[cli,'--draft',path.join(root,input),output],{encoding:'utf8'});
  assert.equal(invoke().status,0);
  assert.throws(()=>review(output),/가설/);
  fs.writeFileSync(output,'keep');
  assert.equal(invoke().status,3);
  assert.equal(fs.readFileSync(output,'utf8'),'keep');
});

test('idea review: a good bot result alone is unknown, not approval',t=>{
  const f=fixture(t);
  const r=f.run();
  assert.equal(r.code,3);
  assert.equal(r.rows[0].bot.code,0);
  assert.equal(r.approved,false);
  f.bot.b.wins=900; f.bot.b.winRate.p=0.9;
  assert.equal(f.run().code,1);
});

test('idea review: exclude hints and count repeated completions once',t=>{
  const f=fixture(t);
  f.group('current',60,8);
  f.group('cloud',60,52);
  f.group('cloud',2,1,true);
  const i=f.rows.findIndex(r=>r.event==='ftue_step_complete');
  f.rows.splice(i,0,f.rows[i]);
  const result=f.run(), row=result.rows[0];
  assert.equal(row.human.a.completed,8);
  assert.equal(row.human.b.hinted,2);
  assert.equal(row.human.b.n,60);
  assert.equal(result.code,0);
  assert.equal(result.approved,false);
  assert.ok(!JSON.stringify(result).includes('test-person-'));
  f.plan.behavior.direction='down';
  assert.equal(f.run().code,1);
});

test('idea review: incomplete, mixed or repeated participants invalidate the comparison',t=>{
  const f=fixture(t);
  f.group('current',31,0);f.group('cloud',31,31);
  const first=f.rows[0];
  for(const entry of [{build_version:'1234567'},{source:'bot'},{study_id:'old'},{ab:'other=1'},{cohort:'another'},{participant_id:f.rows[3].participant_id}]){
    f.rows[0]={...first,...entry};
    assert.equal(f.run().rows[0].human.code,3);
  }
  f.rows[0]=first;
  f.rows.pop();
  assert.equal(f.run().code,3);
});

test('idea review: too few participants and overlapping intervals stay unknown',t=>{
  const f=fixture(t);
  f.group('current',29,0);f.group('cloud',30,30);
  assert.equal(f.run().rows[0].human.code,3);
  f.rows.length=0;
  f.group('current',100,40);f.group('cloud',100,51);
  assert.equal(f.run().rows[0].human.code,3);
});

test('idea review: mismatched evidence never supports an idea',t=>{
  const f=fixture(t);
  for (const obj of [{placeholder:true},{synthetic:true},{configHash:null},{change:null},{targets:{winRate:[0,1]}},
    {b:{n:1000,wins:1,winRate:{p:0.5}}},...['commit','dirty','seed','runs','policy','ab'].map(k=>({meta:{...f.bot.meta,[k]:null}}))]){
    const orig=structuredClone(f.bot);
    Object.assign(f.bot,obj);
    assert.equal(f.run().rows[0].bot.code,3);
    Object.assign(f.bot,orig);
  }
});
test('idea review: cannot compare two alternatives with different baseline configurations',t=>{
  const f=fixture(t);
  f.plan.alternatives.push({id:'other',idea:'second',ab:'accuracy=0.8',result:'other.json'});
  const second=structuredClone(f.bot);
  second.meta.ab='accuracy=0.8'; second.change.after=0.8; second.configHash='2'.repeat(64);
  fs.writeFileSync(path.join(f.dir,'other.json'),JSON.stringify(second));
  assert.deepEqual(f.run().rows.map(row=>row.bot.code),[3,3]);
});
