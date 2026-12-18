import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../skills/review-loop/scripts/review-loop.mjs',import.meta.url));
function project(t){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'review-test-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=p=>path.join(root,p);
  const run=(cmd,...args)=>spawnSync(process.execPath,[cli,cmd,'--project',root,...args],{encoding:'utf8'});
  const add=()=>assert.equal(run('add','--id','hero','--type','ui','--title','Hero','--artifact','art','--preview','preview').status,0);
  return {root,file,run,add};
}
test('review reads never create a ledger or replace a missing original with its preview',t=>{
  const {file,run,add}=project(t);
  assert.equal(run('verify').status,3);
  assert.equal(fs.existsSync(file('.review-loop')),false);
  fs.writeFileSync(file('preview'),'ok');
  add();
  assert.equal(run('verify').status,3);
  fs.writeFileSync(file('art'),'1');
  add();
  assert.equal(run('verify').status,0);
  assert.equal(run('verify','--history').status,3);
  fs.writeFileSync(file('.review-loop/items.json'),'{');
  assert.equal(run('summary').status,3);
  assert.notEqual(run('add','--id','z','--type','ui','--title','z').status,0);
  assert.equal(fs.readFileSync(file('.review-loop/items.json'),'utf8'),'{');
});
test('live review binds decisions to visible bytes and invalidates only real approvals once',async t=>{
  const {root,file,run,add}=project(t);
  fs.writeFileSync(file('art'),'a');add();
  const server=spawn(process.execPath,[cli,'serve','--project',root,'--port','0']);
  try{
    const base=String((await once(server.stdout,'data'))[0]).match(/http:\/\/[^\s]+/)[0];
    const state=async()=> (await fetch(base+'/api/state')).json();
    const {currentHash}= (await state()).items[0];
    const post=()=>fetch(base+'/api/review',{method:'POST',body:JSON.stringify({itemKey:'hero@1',currentHash,decision:'approve'})});
    assert.equal((await post()).status,200);
    const snapshot=()=>['items.json','reviews.jsonl'].map(k=>fs.readFileSync(file('.review-loop/'+k),'utf8'));
    const original=snapshot();
    fs.writeFileSync(file('art'),'b');
    assert.equal((await post()).status,409);
    assert.equal((await state()).items[0].status,'review');
    assert.equal(run('verify').status,1);
    assert.deepEqual(snapshot(),original);
    for(let i=0;i<2;i++)assert.equal(run('reconcile').status,0);
    assert.equal((await state()).reviews.filter(r=>r.decision==='invalidated').length,1);
    fs.writeFileSync(file('art'),'a');add();
    assert.equal((await post()).status,409);
  }finally{server.kill();await once(server,'close')}
});
