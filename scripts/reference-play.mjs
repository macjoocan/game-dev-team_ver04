#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { compose } from './reference-ideas.mjs';
import { sha, requireThat as check } from './candidate-contract.mjs';
import { routeCore,defaultConfig } from './route-core.mjs';
import { makeRng,runSeed } from '../skills/balance-sim/scripts/templates/rng.mjs';
import { paintSky } from './route-sky.mjs';
import { play } from './route-view.mjs';

const read = file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const template=fs.readFileSync(new URL('./route-ui.html',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const code=[routeCore,makeRng,runSeed,paintSky,play].map(f=>f.toString().replace(/\r\n/g,'\n')).join('\n');
const effects=['bell','mend','night'];
export function prepare(input, profile={}) {
  const {cards,plan}=compose(input);
  const seed=profile.seed ?? plan.balance?.seed ?? 42;
  const course=profile.course ?? 1;
  const config={...defaultConfig,...profile.config};
  delete config.kit;
  check(profile && Object.keys(profile).every(k=>['seed','course','mapping','config'].includes(k))
    && Object.keys(profile.config??{}).every(k=>k!=='kit' && Object.hasOwn(defaultConfig,k)),'항로 설정 키를 확인하세요.');
  check(Number.isSafeInteger(seed) && seed>=0 && seed<=4294967295 && Number.isInteger(course)
    && course>=1 && course<=1000000,'시드나 항로 번호를 확인하세요.');
  check(Number.isInteger(config.stops) && config.stops>=1 && config.stops<=6 &&
    Number.isInteger(config.beats) && config.beats>=config.stops && config.beats<=20 &&
    Number.isInteger(config.hull) && config.hull>=2 && config.hull<=8,'섬 수, 종 횟수와 내구도를 확인하세요.');
  for (const k of ['storm','fog','finalStorm','finalFog']) {
    check(Number.isFinite(config[k]) && config[k]>=0 && config[k]<=1,'확률 오류 '+k);
  }
  const mapping=profile.mapping ?? {bell:'bell',mend:'mend',night:'night'};
  check(Object.keys(mapping).length===3 && effects.every(e=>Object.values(mapping).includes(e))
    && input.observations.every(r=>Object.hasOwn(mapping,r.key)),
    '각 관찰 ID에 bell, mend, night 중 하나씩 연결하세요.');
  const tools=Object.fromEntries(input.observations.map(r=>[mapping[r.key],r.name]));
  const data={title:input.title,seed,course,config,tools,
    cards:cards.map(c=>({...c,kit:c.keys.map(k=>mapping[k]).join('-')}))};
  const build=sha(JSON.stringify([plan.referenceHash,data,code,template]));
  return {...data,build};
}

export function renderPlay(data) {
  const json=JSON.stringify(data).replaceAll('<','\\u003c');
  return template.replace('/* GAME */',()=>code+'\nplay('+json+');');
}

export function verify(data,log) {
  check(log?.version===1 && log.kind==='route-preview' && log.build===data.build &&
    log.seed===data.seed && Array.isArray(log.attempts) && log.attempts.length,'항로 기록이나 빌드가 다릅니다.');
  return log.attempts.map(a=>{
    const card=data.cards.find(c=>c.id===a.id);
    check(card && Number.isInteger(a.course) && a.course>=1 && a.course<=1000000 &&
      Array.isArray(a.actions) && a.actions.length && a.actions.length<=data.config.beats+1,'항로 기록 오류');
    const game=routeCore(data.config,makeRng(runSeed(data.seed,a.course-1)));
    const state=a.actions.reduce(game.move,game.start(card.kit));
    check(isDeepStrictEqual(a.state,state),'다시 계산한 결과가 기록과 다릅니다.');
    return {id:a.id,course:a.course,delivered:state.delivered,end:state.end};
  });
}

function main() {
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{
    out:{type:'string'},rules:{type:'string'},verify:{type:'string'}
  }});
  check(p.length===1 && Boolean(v.out)!==Boolean(v.verify),
    'node scripts/reference-play.mjs brief.json [--rules route.json] (--out play.html | --verify log.json)');
  const data=prepare(read(p[0]),v.rules?read(v.rules):{});
  if (v.verify) {
    console.log(JSON.stringify(verify(data,read(v.verify)),null,2));
  } else {
    fs.writeFileSync(v.out,renderPlay(data),{flag:'wx'});
    console.log('항로 시제품 저장 · '+v.out);
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { main(); }
  catch (e) {
    console.error(e.code==='EEXIST'?'기존 파일을 덮어쓰지 않습니다.':e.message);
    process.exitCode=3;
  }
}
