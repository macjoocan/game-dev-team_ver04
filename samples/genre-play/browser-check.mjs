import {chromeBin} from '../../scripts/qa-environment.mjs';
import {chromium} from 'playwright-core';
import {strict as assert} from 'node:assert';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {starter,prepareGenres,verifyGenres,buildGenres} from '../../scripts/genre-play.mjs';
import {createRun} from '../../scripts/genre-core.mjs';
import {makeRng,runSeed} from '../../skills/balance-sim/scripts/templates/rng.mjs';
function safePath(s,goal){
  const queue=[{pos:s.at,path:[],cost:0}],seen=new Set();
  while(queue.length){
    queue.sort((a,b)=>a.cost-b.cost||a.path.length-b.path.length);
    const {pos,path,cost}=queue.shift();
    if(pos===goal)return path;
    const t=path.length,key=pos+48*(t%8);
    if(seen.has(key))continue;
    seen.add(key);
    for(const [action,d] of Object.entries({up:-8,down:8,left:-1,right:1})){
      const next=pos+d;
      if(next<0||next>=48||Math.abs(next%8-pos%8)>1)continue;
      const hits=s.traps.includes(next)||s.shades.some(p=>[t,t+1].some(i=>p-p%8+(p+i)%8===next));
      queue.push({pos:next,path:[...path,action],cost:cost+Number(hits)});
    }
  }
  throw Error('path not found');
}
const output=process.argv[2];
if(!output)throw Error('결과를 저장할 새 폴더를 지정하세요.');
fs.mkdirSync(output,{recursive:false});
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const app='samples/genre-play/index.html';
const records=[];
const browser=await chromium.launch({executablePath:chromeBin(),headless:true});
try {
 const p=await browser.newPage({viewport:{width:1380,height:860}});
 p.setDefaultTimeout(4500);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const txt=q=>p.locator(q).innerText();
 const click=q=>p.locator(q).click();
 const sel=(q,i)=>click(q+' button:nth-child('+i+')');
 const shot=name=>p.screenshot({path:path.join(output,name+'.png'),fullPage:true});
 await p.clock.install({time:new Date('2026-01-01T00:00:00Z')});
 await p.clock.pauseAt(new Date('2026-01-01T00:00:05Z'));
 await p.goto(pathToFileURL(path.resolve('samples/genre-play/index.html')).href);
 await shot('action');
 for(let i=1;i<=4;i++){
   await sel('nav',i);
   for(let v=1;v<=3;v++){
     await sel('#cards',v);
     assert.match(await txt('#status'),/준비/);
     if(i===1){
       await sel('#controls',1);
       await p.clock.runFor(1600);
       await p.keyboard.press('Space');
       await p.clock.runFor(320);
       if(v===1)await shot('action-jump');
       if(v===1){
         await p.evaluate(()=>{
           Object.defineProperty(document,'hidden',{value:true,configurable:true});
           document.dispatchEvent(new Event('visibilitychange'));
           delete document.hidden;
           document.dispatchEvent(new Event('visibilitychange'));
         });
       }else await sel('#controls',2);
       assert.match(await txt('#status'),/일시정지/);
     }
     if(i===2){
       await p.keyboard.press('ArrowRight');
       await sel('#controls',3);
       if(v===1)await shot('rogue');
     }
     if(i===3){
       await sel('#grid',5);
       if(v===1){await sel('#controls',1);await sel('#controls',2);}
       if(v===2)await shot('puzzle');
     }
     if(i===4){
       await sel('#controls',1);
       await p.clock.runFor(7100);
       await sel('#controls',1);
       if(v===3)await sel('#controls',2);
       await p.clock.runFor(1000);
       if(v===3)await shot('idle');
     }
   }
   await click('#compare');
   assert.equal(await p.locator('dialog section').count(),3);
   assert.ok(!(await txt('#results')).includes('시작 전'));
   await click('#close');
   await sel('#cards',1);
   if(i===4 || i===1)assert.match(await txt('#status'),/일시정지/);
 }
 const plan=prepareGenres(starter);
 for(const [i,game] of plan.games.entries()){
   await sel('nav',i+1);await sel('#cards',1);await click('#retry');
   const r=createRun(game,game.cards[0],makeRng(runSeed(plan.seed,0)));
   if(i===0){
     await sel('#controls',1);
     await p.clock.runFor(15000);
     assert.match(await txt('#status'),/실패/);
   } else if(i===1){
     while(!r.s.end){
       for(const k of safePath(r.s,r.s.key?47:r.s.chest)){
         r.send(k);await p.keyboard.press('Arrow'+k[0].toUpperCase()+k.slice(1));
       }
       if(r.s.upgrade){r.send('ward');await sel('#controls',2);}
     }
   } else if(i===2){
     while(!r.s.end){
       const cell=31-Math.clz32(r.s.solution);
       r.send('flip'+cell);await sel('#grid',cell+1);
     }
   } else {
     await sel('#controls',1);
     for(let j=0;j<12 && !(await txt('#status')).includes('성공');j++){
       await p.clock.runFor(5000);
       if((await txt('#status')).includes('성공'))break;
       if(await p.locator('#controls button').first().isEnabled())await sel('#controls',1);
     }
   }
   if(i>0)assert.match(await txt('#status'),/성공/);
   await shot(game.genre+'-end');
   await click('#retry');
   assert.match(await txt('#status'),/준비/);
   records.push({genre:game.genre,outcome:i===0?'lost':'won',restart:true});
   if(game.genre==='puzzle'){
     for(let k=0;k<game.settings.scramble;k++)await sel('#grid',1);
     assert.match(await txt('#status'),/실패/);
     await shot('puzzle-loss');
     await click('#retry');assert.match(await txt('#status'),/준비/);
     records.push({genre:game.genre,outcome:'lost',restart:true});
   }
 }
 await click('#retry');await click('#next');assert.match(await txt('#seed'),/2번째/);
 const download=p.waitForEvent('download');await click('#save');
 await (await download).saveAs(path.join(output,'log.json'));
 await p.setViewportSize({width:360,height:800});
 for(let i=1;i<=4;i++){
   await sel('nav',i);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
   if(i===3){await click('#retry');await sel('#grid',4);await shot('mobile');}
   await shot(plan.games[i-1].genre+'-mobile');
 }
 assert.deepEqual(errors,[]);
 const replay=verifyGenres(plan,JSON.parse(fs.readFileSync(path.join(output,'log.json'),'utf8')));
 for(const r of records)assert.ok(replay.some(a=>a.genre===r.genre&&a.end===r.outcome));
 const evidence=file=>({file,sha256:hash(path.join(output,file))});
 fs.copyFileSync('samples/genre-play/VISUAL_DESIGN.md',path.join(output,'visual.md'));
 fs.writeFileSync(path.join(output,'smoke.json'),JSON.stringify({records,build:hash(app),replay:evidence('log.json'),
   viewport:[360,800],background:'simulated visibilitychange',errors},null,2));
 // Test the cost of one data-only variation independently of the original play log.
 const start=performance.now();
 const extra=structuredClone(starter);
 extra.games=extra.games.filter(g=>g.genre==='puzzle');
 extra.games[0].settings.scramble++;
 const extraPlan=prepareGenres(extra),puzzle=extraPlan.games[0];
 const extraFile=path.join(output,'extra-puzzle.html');
 fs.writeFileSync(extraFile,buildGenres(extraPlan));
 await p.goto(pathToFileURL(path.resolve(extraFile)).href);
 const run=createRun(puzzle,puzzle.cards[0],makeRng(runSeed(extraPlan.seed,0)));
 const inputs=[];
 while(!run.s.end){
   const cell=31-Math.clz32(run.s.solution);
   inputs.push(cell);run.send('flip'+cell);await sel('#grid',cell+1);
 }
 assert.match(await txt('#status'),/성공/);
 assert.deepEqual(errors,[]);
 const durationMs=performance.now()-start;
 fs.writeFileSync(path.join(output,'production.json'),JSON.stringify({extra,inputs,durationMs,
   output:evidence('extra-puzzle.html'),outcome:run.s.end,measurement:'automated build and play only'},null,2));
 const report={version:1,production:{...evidence('production.json'),item:'추가 퍼즐 자동 생성과 플레이',minutes:durationMs/60000,newCodeLines:0,manualSteps:[]},build:hash(app),platform:'Web / Chromium '+browser.version(),scope:'prototype',
   capabilities:{save:false,background:true,update:false},records,
   checks:Object.fromEntries(['launch','firstPlay','win','loss','restart','smallScreen','background'].map(k=>[k,{result:'pass',...evidence('smoke.json')}])),
   captures:fs.readdirSync(output).filter(f=>f.endsWith('.png')).map(evidence),reference:evidence('visual.md')};
 fs.writeFileSync(path.join(output,'quality.json'),JSON.stringify(report,null,2));
 console.log('PASS additional puzzle, 12 variants, five endings, 4 comparisons, keyboard, pause, restart, next round, download, 360px, no browser errors');
} finally {await browser.close()}
