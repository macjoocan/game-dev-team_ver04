#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {starter,prepareGenres} from './genre-play.mjs';
import {createRun} from './genre-core.mjs';
import {makeRng,runSeed} from '../skills/balance-sim/scripts/templates/rng.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const sha=data=>createHash('sha256').update(data).digest('hex');
const median=values=>{
  if(!values.length)return null;
  const a=values.slice().sort((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};

// Only compare complete triplets on identical inputs. Never infer a human decision from CLI results.
export function compareTrials(file){
  const rows=read(file), groups=new Map(), variants=['plain','previous','current'];
  if(!Array.isArray(rows)||!rows.length)throw Error('비교 기록 없음');
  for(const r of rows){
    const trace=path.resolve(path.dirname(file),r.trace);
    if(!r.task||!variants.includes(r.variant)||!/^[a-f0-9]{64}$/.test(r.inputHash)||
      sha(fs.readFileSync(trace))!==r.traceHash||!Number.isFinite(r.durationMs)||r.durationMs<=0||
      ![r.tokens,r.rework,r.defects].every(n=>Number.isSafeInteger(n)&&n>=0)||
      typeof r.firstApproval!=='boolean'||!Number.isInteger(r.quality)||r.quality<1||r.quality>5||
      !r.reviewer?.trim()||!r.rubric?.trim())throw Error('비교 기록 또는 근거 오류');
    const key=JSON.stringify([r.task,r.inputHash,r.rubric,r.reviewer]);
    if(!groups.has(key))groups.set(key,new Map());
    const group=groups.get(key);
    if(group.has(r.variant)||[...group.values()].some(x=>x.traceHash===r.traceHash))throw Error('중복 실행 기록');
    group.set(r.variant,r);
  }
  if([...groups.values()].some(group=>group.size!==3))throw Error('동일 과제의 세 실행 기록이 필요합니다');
  return {tasks:groups.size,rows,metrics:variants.map(variant=>{
    const a=rows.filter(r=>r.variant===variant);
    return {variant,firstApprovalRate:a.filter(r=>r.firstApproval).length/a.length,
      medians:Object.fromEntries(['durationMs','tokens','rework','defects','quality'].map(k=>[k,median(a.map(r=>r[k]))]))};
  })};
}

function scenarios(dir){
  const plan=prepareGenres(starter), runs=[];
  for(const game of plan.games)for(const card of game.cards){
    const run=createRun(game,card,makeRng(runSeed(plan.seed,0)));
    const input={action:'tick',idle:'tick',rogue:'right',puzzle:'flip0'}[game.genre];
    run.send(input);
    runs.push({genre:game.genre,id:card.id,round:1,inputs:[input==='tick'?1:input],state:run.s});
  }
  const replay={kind:'genre-preview',version:1,seed:plan.seed,build:plan.build,runs};
  fs.writeFileSync(path.join(dir,'plan.json'),JSON.stringify(starter));
  fs.writeFileSync(path.join(dir,'log.json'),JSON.stringify(replay));
  const kit=path.join(root,'skills/art-direction/references/starter-kit/ui-spec.json');
  const sprites=read(kit).sprites;
  const ledger=path.join(dir,'.review-loop');
  fs.mkdirSync(ledger);
  const contents=JSON.stringify({schemaVersion:1,items:[{id:'hero',key:'hero@1',version:1,status:'approved',artifact:'art',contentHash:sha('old')}]});
  fs.writeFileSync(path.join(ledger,'items.json'),contents);
  fs.writeFileSync(path.join(dir,'art'),'updated');
  return [
    ['review-read','skills/review-loop/scripts/review-loop.mjs',['summary','--project',dir],
      out=>fs.readFileSync(path.join(ledger,'items.json'),'utf8')===contents&&fs.readdirSync(ledger).length===1&&out.includes('review')],
    ['game-replay','scripts/genre-play.mjs',['plan.json','--verify','log.json'],out=>JSON.parse(out).length===runs.length],
    ['ui-kit','skills/ui-art-system/scripts/ui-kit-gen.mjs',[kit,'--out','ui'],()=>{
      const result=read(path.join(dir,'ui/manifest.json')).sprites;
      return result.length===sprites.length&&sprites.every(({name,w,h})=>{
        const entry=result.find(x=>x.name===name);
        if(!entry||entry.w!==w||entry.h!==h)return false;
        const png=fs.readFileSync(path.join(dir,'ui',entry.file));
        return png.readUInt32BE(16)===w&&png.readUInt32BE(20)===h;
      });
    }]
  ];
}
export function benchmark(repeat,baseline){
  if(!Number.isInteger(repeat)||repeat<1||repeat>100)throw Error('반복 횟수는 1~100입니다');
  const targets=[['current',root]],samples=[];
  if(baseline)targets.push(['previous',fs.realpathSync(baseline)]);
  for(let i=0;i<repeat;i++){
    if(i)targets.reverse();
    for(const [variant,source] of targets){
      const cwd=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'gdt-bench-')));
      try{
        for(const [task,script,args,check] of scenarios(cwd)){
          const file=path.join(source,script);
          const scriptHash=sha(fs.readFileSync(file));
          const start=performance.now();
          const r=spawnSync(process.execPath,[file,...args],{cwd,encoding:'utf8',timeout:30000});
          const durationMs=+(performance.now()-start).toFixed(2);
          let pass=false,error=r.error?.message||r.stderr.trim();
          try{pass=r.status===0&&check(r.stdout)}catch(e){error=e.message}
          samples.push({variant,task,scriptHash,iteration:i+1,durationMs,exit:r.status,pass,
            issue:pass?null:error||'출력 또는 원장 불변 조건 위반'});
        }
      }finally{fs.rmSync(cwd,{recursive:true,force:true})}
    }
  }
  const metrics=[];
  for(const [variant] of targets)for(const task of new Set(samples.map(x=>x.task))){
    const a=samples.filter(x=>x.variant===variant&&x.task===task);
    metrics.push({variant,task,passed:a.filter(x=>x.pass).length,total:a.length,medianMs:median(a.map(x=>x.durationMs))});
  }
  return {node:process.version,platform:process.platform,metrics,samples};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const {values:v}=parseArgs({options:{baseline:{type:'string'},repeat:{type:'string'},trials:{type:'string'}}});
    const trials=v.trials?compareTrials(v.trials):null;
    const cli=benchmark(Number(v.repeat??3),v.baseline);
    console.log(JSON.stringify({cli,trials},null,2));
    if(cli.samples.some(s=>s.variant==='current'&&!s.pass))process.exitCode=1;
  }catch(e){console.error(e.message);process.exitCode=3}
}
