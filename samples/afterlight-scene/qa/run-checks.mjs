import {spawnSync} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';
const out='samples/afterlight-scene/qa';const sample='samples/afterlight-scene';
const jobs=[['model',['--test',`${sample}/model.test.mjs`]],['feel',['skills/polish/scripts/feel-audit.mjs',`${sample}/feel.json`]],['hero',['skills/sprite-pipeline/scripts/sprite-qa.mjs',`${sample}/assets/hero`,'--out',`${out}/hero`]],['enemy',['skills/sprite-pipeline/scripts/sprite-qa.mjs',`${sample}/assets/enemy`,'--out',`${out}/enemy`]],['cvd',['skills/visual-qa/scripts/cvd-check.mjs',`${sample}/palette.json`,'--pairs',`${sample}/cvd-pairs.json`,'--out',`${out}/cvd`]]];
const results=[];
for(const [id,args] of jobs){const r=spawnSync(process.execPath,args,{encoding:'utf8'});fs.writeFileSync(path.join(out,id+'.log'),r.stdout+r.stderr);results.push({id,exitCode:r.status,error:r.error?.message||null,log:id+'.log'});}
fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({createdAt:new Date().toISOString(),results},null,2));console.log(JSON.stringify(results,null,2));
