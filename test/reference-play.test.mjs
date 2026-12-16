import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { prepare, renderPlay, verify } from '../scripts/reference-play.mjs';
import { defaultConfig, routeCore, simulateRun } from '../scripts/route-core.mjs';
import { makeRng, runSeed } from '../skills/balance-sim/scripts/templates/rng.mjs';

const brief=fileURLToPath(new URL('../samples/reference-ideas/brief.json',import.meta.url));
const input=JSON.parse(fs.readFileSync(brief,'utf8'));
const data=prepare(input,{course:52});
const game=routeCore(data.config,makeRng(runSeed(data.seed,51)));
const act=(i,steps)=>steps.reduce(game.move,game.start(data.cards[i].kit));

test('the interactive engine preserves all three original seeded samples',()=>{
  const wins=data.cards.map(({kit})=>{
    let n=0;
    for(let i=0;i<1000;i++){
      const rng=makeRng(runSeed(42,i));
      const r=simulateRun({rng,config:{...defaultConfig,kit},policy:{name:'greedy'}});
      if (r.win) n++;
    }
    return n;
  });
  assert.deepEqual(wins,[338,399,525]);
});

test('one weather sequence supports detour, lost time, return, repair, crash and win',()=>{
  const steps=['detour','fly','fly','fly','fly'];
  assert.equal(act(0,steps).end,'deadline');
  assert.equal(act(1,steps).end,null);
  assert.equal(act(1,[...steps,'overtime']).end,'win');
  assert.equal(act(1,[...steps,'return']).end,'return');
  assert.equal(act(2,['fly','repair']).hull,2);
  assert.equal(act(2,Array(5).fill('fly')).end,'hull');
  assert.throws(()=>act(0,['repair']));
  assert.throws(()=>act(0,['detour','detour']));
  assert.throws(()=>act(2,['detour']));
  assert.throws(()=>act(1,['overtime']));
  assert.throws(()=>act(1,[...steps,'return','fly']));
});

test('the HTML embeds inert data and rejects unsupported mechanics and ranges',()=>{
  const html=renderPlay(prepare({...input,title:'</script><script>bad()'}));
  assert.equal(html.match(/<\/script>/g).length,1);
  assert.doesNotMatch(html,/<script>bad/);
  assert.ok(html.includes('function routeCore'));
  for(const profile of [{mapping:{bell:'night',night:'night',mend:'mend'}},
    {course:0},{seed:-2},{config:{stops:8}},{config:{fog:1.1}},{config:{beats:2}},{config:{unknown:1}}]){
    assert.throws(()=>prepare(input,profile));
  }
  const d=prepare(input,{mapping:{bell:'mend',mend:'night',night:'bell'},config:{fog:0}});
  assert.equal(d.cards[0].kit,'mend-night');
  assert.equal(d.config.fog,0);
});

test('replay checks the build, legal choices and final state including unfinished attempts',()=>{
  const actions=['detour','fly'];
  const log={version:1,kind:'route-preview',build:data.build,seed:data.seed,
    attempts:[{course:52,id:data.cards[1].id,actions,state:act(1,actions)}]};
  assert.equal(verify(data,log)[0].delivered,1);
  assert.throws(()=>verify({...data,build:'other'},log));
  assert.throws(()=>verify(data,{...log,attempts:[]}));
  log.attempts[0].state.hull=0;
  assert.throws(()=>verify(data,log));
  actions.push('overtime');
  assert.throws(()=>verify(data,log));
});

test('offline CLI never overwrites the previous artifact',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'play-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const out=path.join(dir,'flight.html');
  const cli=fileURLToPath(new URL('../scripts/reference-play.mjs',import.meta.url));
  const build=()=>spawnSync(process.execPath,[cli,brief,'--out',out]);
  assert.equal(build().status,0);
  assert.equal(fs.readFileSync(out,'utf8'),renderPlay(prepare(input)));
  assert.equal(build().status,3);
});
