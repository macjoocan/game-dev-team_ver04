import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { compose, compare, generate } from '../scripts/reference-ideas.mjs';
import { render } from '../scripts/reference-board.mjs';

const folder=fileURLToPath(new URL('../samples/reference-ideas/',import.meta.url));
const sample=()=>JSON.parse(fs.readFileSync(path.join(folder,'brief.json'),'utf8'));
function temp(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reference-ideas-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return path.join(dir,'study');
}

test('three observations yield every pair once, with no automatic adoption',()=>{
  const p=sample();
  delete p.notes;
  delete p.comparison;
  const {cards,plan,approved}=compose(p);
  assert.equal(approved,false);
  assert.deepEqual(cards.map(c=>c.id),['bell-mend','bell-night','mend-night']);
  assert.equal(plan.behavior,null);
  assert.equal(plan.balance,null);
  assert.deepEqual(plan.alternatives.map(a=>a.ab),['kit=bell-night','kit=mend-night']);
  for (const c of cards) assert.equal(new Set([...c.keys,c.omitted]).size,3);
  p.observations.reverse();
  assert.deepEqual(compose(p).cards,cards);
  p.baseline='mend-night';
  assert.equal(compose(p).cards[0].id,p.baseline);
});

test('reject ambiguous or unverifiable source records',()=>{
  for(const edit of [
    p=>p.observations.pop(),
    p=>p.observations[0].url='javascript:1',
    p=>p.observations[0].cost=' ',
    p=>p.observations[1].key=p.observations[0].key,
    p=>p.observations[0].rule=p.observations[0].fact,
    p=>p.observations[0].choice=p.observations[2].choice,
    p=>p.notes['mend-night'].fork=p.notes['bell-night'].fork,
    p=>p.baseline='missing'
  ]) {
    const p=sample();
    edit(p);
    assert.throws(()=>compose(p));
  }
});

test('no output overwrite, no silent reuse after changing research or plan',t=>{
  const dir=temp(t), p=sample();
  generate(p,dir);
  assert.throws(()=>generate(p,dir),/EEXIST/);
  assert.equal(compare(p,dir).result.code,3);
  const edited=sample();
  edited.observations[0].fact+=' (수정)';
  assert.throws(()=>compare(edited,dir),/바뀌었/);
  const ideas=path.join(dir,'ideas.json');
  fs.writeFileSync(ideas,'{}');
  assert.throws(()=>compare(p,dir),/바뀌었/);
});

test('board encodes text, renders missing data without zeroes, and switches views offline',t=>{
  const dir=temp(t),p=sample();
  p.title='<img src=x onerror="alert(1)">';
  generate(p,dir);
  const html=render(p,compare(p,dir));
  assert.ok(!html.includes('<img'));
  assert.equal(html.match(/<article>/g).length,3);
  assert.equal(html.match(/<strong>—<\/strong>/g).length,3);
  const buttons=['rules','watch','all'].map(view=>({dataset:{view},
    setAttribute(k,v){this[k]=v;}, click(){this.onclick();}}));
  const document={querySelectorAll:()=>buttons,body:{dataset:{}}};
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],{document},{timeout:1000});
  assert.equal(document.body.dataset.mode,'rules');
  buttons[1].click();
  assert.equal(document.body.dataset.mode,'watch');
  assert.equal(buttons[1]['aria-pressed'],'true');
  assert.equal(buttons[0]['aria-pressed'],'false');
  buttons[2].click();
  assert.equal(document.body.dataset.mode,'all');
});

test('real seeded scaffold checks three kits and rejects swapped baseline evidence',t=>{
  const dir=temp(t),p=sample();
  const demo=spawnSync(process.execPath,[path.join(folder,'demo.mjs'),dir],{encoding:'utf8'});
  assert.equal(demo.status,0,demo.stderr);
  const {result}=compare(p,dir);
  assert.equal(result.code,3);
  assert.deepEqual(result.rows.map(r=>r.bot.code),[0,3]);
  assert.deepEqual(result.rows.map(r=>r.human.code),[3,3]);
  assert.equal(result.rows[0].bot.base.p,result.rows[1].bot.base.p);
  const file=path.join(dir,'bell-night/results.json');
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  data.change.before='different';
  fs.writeFileSync(file,JSON.stringify(data));
  assert.throws(()=>compare(p,dir),/기준 조합/);
});
test('the CLI creates an empty worksheet only once, with no invented research',t=>{
  const file=temp(t);
  const init=()=>spawnSync(process.execPath,[path.join(folder,'../../scripts/reference-ideas.mjs'),'--init',file]);
  assert.equal(init().status,0);
  const p=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(p.observations.length,3);
  assert.ok(p.observations.every(r=>r.fact==='' && r.url===''));
  assert.equal(p.comparison.balance.seed,null);
  assert.throws(()=>compose(p));
  fs.writeFileSync(file,'unchanged');
  assert.equal(init().status,3);
  assert.equal(fs.readFileSync(file,'utf8'),'unchanged');
});
