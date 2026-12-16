import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {starter,prepareGenres,verifyGenres,buildGenres} from '../scripts/genre-play.mjs';
import {createRun} from '../scripts/genre-core.mjs';
import {makeRng,runSeed} from '../skills/balance-sim/scripts/templates/rng.mjs';

const data=prepareGenres(starter);
const start=(i,v,round=1)=>{
  const game=data.games[i];
  return createRun(game,game.cards[v],makeRng(runSeed(data.seed,round-1)));
};
const all=[0,1,2];

test('the twelve variants share each challenge and use every mechanic twice',()=>{
  assert.equal(data.games.length,4);
  for(const [i,g] of data.games.entries()){
    for(const k of Object.keys(g.effects))assert.equal(g.cards.filter(c=>c.keys.includes(k)).length,2);
    const same=['hurdles','traps','cells','cash'][i];
    for(const v of all)assert.deepEqual(start(i,v).s[same],start(i,0).s[same]);
  }
});

test('action jump timing clears all hurdles, idle running loses, illegal jumps fail',()=>{
  for(const v of all){
    const r=start(0,v);
    while(!r.s.end){
      if(r.s.hurdles.some(o=>o.x-r.s.x>=40&&o.x-r.s.x<44))r.send('jump');
      r.send('tick');
    }
    assert.equal(r.s.end,'won');
    assert.equal(r.s.hurdles.some(o=>o.hit),false);
    assert.throws(()=>r.send('jump'));
    const lost=start(0,v);
    while(!lost.s.end)lost.send('tick');
    assert.equal(lost.s.end,'lost');
  }
  const r=start(0,2);r.send('jump');assert.throws(()=>r.send('jump'));
});

test('rogue has turn boundaries, key, floor rewards and a final exit',()=>{
  const r=start(1,0);
  assert.throws(()=>r.send('left'));
  assert.throws(()=>r.send('tick'));
  assert.throws(()=>r.send('ward'));
  for(let f=1;f<=3;f++){
    r.s.at=46;r.s.shades=[];r.s.traps=[];
    r.send('right');assert.ok(!r.s.upgrade&&!r.s.end);
    r.s.chest=46;r.send('left');assert.ok(r.s.key);
    r.send('right');
    if(f<3){assert.ok(r.s.upgrade);r.send('ward');assert.equal(r.s.level,f+1);}
  }
  assert.equal(r.s.end,'won');
});

test('puzzle has a solution within the move budget, hint and undo are limited',()=>{
  for(const v of all)for(let round=1;round<=80;round++){
    const r=start(2,v,round);
    while(!r.s.end) r.send('flip'+(31-Math.clz32(r.s.solution)));
    assert.equal(r.s.end,'won');
  }
  const r=start(2,0),cells=[...r.s.cells];
  r.send('hint');assert.throws(()=>r.send('hint'));
  r.send('flip'+r.s.tip);r.send('undo');assert.deepEqual(r.s.cells,cells);
  assert.throws(()=>start(2,2).send('hint'));
});

test('idle accrues only on ticks, purchases and cooldowns obey each kit',()=>{
  for(const v of all){
    const r=start(3,v);assert.throws(()=>r.send('hire'));
    while(!r.s.end){
      if(r.legal().includes('boost')){r.send('boost');assert.throws(()=>r.send('boost'));}
      if(r.legal().includes('hire'))r.send('hire');
      r.send('tick');
    }
    assert.equal(r.s.end,'won');
    assert.ok(r.s.cash>=0);
    const passive=start(3,v);
    while(!passive.s.end)passive.send('tick');
    assert.equal(passive.s.end,'lost');
  }
});

test('replay rejects changed inputs, state, build, and ticks in a turn-based game',()=>{
  const r=start(0,1); r.send('jump');r.send('tick');
  const row={genre:'action',id:data.games[0].cards[1].id,round:1,inputs:['jump',1],state:r.s};
  const log={version:1,kind:'genre-preview',seed:data.seed,build:data.build,runs:[row]};
  assert.equal(verifyGenres(data,log).length,1);
  assert.throws(()=>verifyGenres(data,{...log,build:'different'}));
  row.inputs[1]=2;assert.throws(()=>verifyGenres(data,log));
  row.inputs[1]=1;r.s.x=999;assert.throws(()=>verifyGenres(data,log));
  row.genre='puzzle';row.id=data.games[2].cards[0].id;row.inputs=[1];
  assert.throws(()=>verifyGenres(data,log));
});

test('genre settings and observation IDs must match, HTML treats titles as text',()=>{
  const p=structuredClone(starter);
  p.games=p.games.slice(0,1);
  p.games[0].title='</script><script>bad()';
  assert.equal(buildGenres(prepareGenres(p)).split('</script>').length,2);
  p.games[0].settings.speeed=3;assert.throws(()=>prepareGenres(p));
  delete p.games[0].settings.speeed;
  const brief=JSON.parse(fs.readFileSync(new URL('../samples/reference-ideas/brief.json',import.meta.url),'utf8'));
  p.games[0].brief=brief;assert.throws(()=>prepareGenres(p));
  delete brief.notes;delete brief.baseline;
  brief.observations.forEach((o,i)=>o.key=['air','shield','magnet'][i]);
  assert.equal(prepareGenres(p).games[0].cards.length,3);
});

test('CLI creates an editable plan and a standalone file without overwriting',t=>{
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'genre-'));
  t.after(()=>fs.rmSync(work,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../scripts/genre-play.mjs',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:work,encoding:'utf8'}).status;
  assert.equal(run('--init','plan.json'),0);
  assert.equal(run('plan.json','--out','demo.html'),0);
  assert.equal(run('plan.json','--out','demo.html'),3);
  assert.equal(fs.readFileSync(path.join(work,'demo.html'),'utf8'),buildGenres(data));
});
