#!/usr/bin/env node
import fs from 'node:fs';
import {parseArgs,isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
import {makeRng,runSeed} from '../skills/balance-sim/scripts/templates/rng.mjs';
import {requireThat as check,sha} from './candidate-contract.mjs';
import {compose} from './reference-ideas.mjs';
import {createRun} from './genre-core.mjs';
import {drawStage} from './genre-art.mjs';
import {mount} from './genre-view.mjs';

const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
export const starter=read(new URL('./genre-starter.json',import.meta.url));
const contract={
  action:{name:'액션',effects:{air:'두 번 점프',shield:'하트 +1',magnet:'별 자석'},
    range:{hp:[1,6],speed:[3,6],count:[4,30]},
    guide:'자동으로 달려요. 가시를 뛰어넘어 결승선까지 가세요. 별은 추가 점수예요.'},
  rogue:{name:'로그라이크',effects:{heart:'시작 하트 +1',tonic:'물약 회복 +1',boots:'층마다 보호막 +1'},
    range:{hp:[1,12],floors:[1,6],traps:[1,15]},
    guide:'황금 열쇠를 찾아 오른쪽 아래 문으로 가세요. 유령은 매 턴 오른쪽으로 한 칸 움직여요. 가시와 유령을 피하세요.'},
  puzzle:{name:'퍼즐',effects:{hint:'힌트 두 번',undo:'취소 두 번',spare:'여유 세 수'},
    range:{scramble:[2,12]},
    guide:'칸을 누르면 그 칸과 상하좌우가 함께 바뀌어요. 모든 별을 켜세요.'},
  idle:{name:'방치형',effects:{sale:'설비 25% 할인',gear:'설비당 생산 +1',boost:'가속 가능'},
    range:{target:[50,3000],base:[1,10],price:[4,50],step:[1,30],limit:[15,180]},
    guide:'시간 안에 누적 생산 목표를 채우세요. 설비 한 대마다 초당 두 조각을 더 만들어요. 가속을 쓰면 5초 동안 두 배로 생산해요. 15초 뒤 다시 쓸 수 있어요.'}
};
const html=fs.readFileSync(new URL('./genre-ui.html',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const code=[makeRng,runSeed,createRun,drawStage,mount].map(f=>f.toString().replace(/\r\n/g,'\n')).join('\n');
function fields(obj,keys){
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).every(k=>keys.includes(k)),'설정 항목이 잘못되었습니다. '+keys.join(', '));
}
export function prepareGenres(plan){
  fields(plan,['version','seed','games']);
  check(plan.version===1 && Number.isInteger(plan.seed) && plan.seed>=0 && plan.seed<=4294967295,'시드를 확인하세요.');
  check(Array.isArray(plan.games) && plan.games.length>=1 && plan.games.length<=4 &&
    new Set(plan.games.map(game=>game.genre)).size===plan.games.length,'장르는 중복 없이 1~4개를 고르세요.');
  const games=plan.games.map(game=>{
    fields(game,['genre','title','settings','brief']);
    const {genre,settings,brief}=game;
    check(Object.hasOwn(contract,genre),'지원하지 않는 장르입니다.');
    const {range,effects,guide,name}=contract[genre];
    const keys=Object.keys(effects);
    fields(settings,Object.keys(range));
    for(const [k,[lo,hi]] of Object.entries(range)){
      check(Number.isInteger(settings[k]) && settings[k]>=lo && settings[k]<=hi,genre+' · '+k+' 범위 '+lo+'~'+hi);
    }
    const title=brief?.title??game.title;
    check(typeof title==='string' && title.trim().length>0,'제목이 필요합니다.');
    let cards;
    if(brief!==undefined){
      cards=compose(brief).cards.map(({keys,id,title,probe})=>({keys,id,title,probe}));
      check(cards.every(c=>c.keys.every(k=>keys.includes(k))),'관찰 ID를 장르 기능과 맞추세요. '+keys.join(', '));
    } else {
      cards=[[0,1],[0,2],[1,2]].map(indices=>{
        const pair=indices.map(i=>keys[i]);
        return {keys:pair,id:pair.join('-'),title:pair.map(k=>effects[k]).join(' + ')};
      });
    }
    return {genre,title,settings,cards,effects,guide,name};
  });
  const build=sha(JSON.stringify([games,plan.seed,html,code]));
  return {games,seed:plan.seed,build};
}
export function buildGenres(data){
  return html.replace('/* GAME */',()=>code+'\nmount('+JSON.stringify(data).replaceAll('<','\\u003c')+');');
}
export function verifyGenres(data,log){
  check(log?.kind==='genre-preview' && log.version===1 && log.build===data.build &&
    log.seed===data.seed && Array.isArray(log.runs) && log.runs.length>0,'기록과 기획안의 빌드를 확인하세요.');
  return log.runs.map(entry=>{
    const game=data.games.find(g=>g.genre===entry.genre);
    const card=game?.cards.find(c=>c.id===entry.id);
    check(card && Number.isInteger(entry.round) && entry.round>=1 && entry.round<=1000000 &&
      Array.isArray(entry.inputs) && entry.inputs.length,'시도 정보가 잘못되었습니다.');
    const run=createRun(game,card,makeRng(runSeed(data.seed,entry.round-1)));
    for(const input of entry.inputs){
      if(typeof input==='string'){
        check(input!=='tick','시간 입력은 정수로 기록합니다.');
        run.send(input);
      } else {
        check(Number.isInteger(input) && input>=1 && input<=10000,'시간 기록 오류');
        for(let i=0;i<input;i++)run.send('tick');
      }
    }
    check(isDeepStrictEqual(run.s,entry.state),'최종 상태가 다릅니다. '+entry.genre+' '+entry.id);
    return {genre:entry.genre,id:entry.id,round:entry.round,end:run.s.end||'playing',stats:run.stats()};
  });
}
function main(){
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{
    init:{type:'boolean'},out:{type:'string'},verify:{type:'string'}
  }});
  check(p.length===1 && [v.init,v.out,v.verify].filter(Boolean).length===1,
    'node scripts/genre-play.mjs plan.json (--init | --out index.html | --verify record.json)');
  if(v.init) return fs.writeFileSync(p[0],JSON.stringify(starter,null,2)+'\n',{flag:'wx'});
  const data=prepareGenres(read(p[0]));
  if(v.verify) console.log(JSON.stringify(verifyGenres(data,read(v.verify)),null,2));
  else {
    fs.writeFileSync(v.out,buildGenres(data),{flag:'wx'});
    console.log('장르 '+data.games.length+'개 · 기획안 '+data.games.length*3+'개 · '+v.out);
  }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{main();}catch(e){console.error(e.code==='EEXIST'?'기존 파일을 덮어쓰지 않습니다.':e.message);process.exitCode=3;}
}
