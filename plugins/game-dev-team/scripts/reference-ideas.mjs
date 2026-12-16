#!/usr/bin/env node
// Compose two mechanics at a time. Web research and interpretation belong to the author.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { requireThat as check, sha } from './candidate-contract.mjs';
import { review } from './idea-review.mjs';
import { render } from './reference-board.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const filled = s => typeof s === 'string' && s.trim() && !/^(미정|TBD|-)$/i.test(s.trim());
const key = s => filled(s) && /^[a-z][a-z0-9_]{0,31}$/.test(s);
const distinct = rows => new Set(rows.map(s => s.trim().toLowerCase().replace(/\s+/g,' '))).size === rows.length;

export function compose(input) {
  const refs = input?.observations;
  check(input?.version === 1 && ['title','premise','loop','audience'].every(k => filled(input[k])),
    '게임 제목, 목표, 반복할 행동과 대상을 적어 주세요.');
  check(Array.isArray(refs) && refs.length === 3,'서로 다른 선택을 담은 관찰 세 개가 필요합니다.');
  for (const [i, r] of refs.entries()) {
    check(key(r?.key), '관찰 ID 오류 '+(i+1));
    for (const field of ['game','url','fact','choice','cost','hypothesis','exclude','name','rule','risk']) {
      check(filled(r[field]), r.key+' 관찰에서 빠진 항목 '+field);
    }
    check(!/[\s<>()[\]]/.test(r.url),'출처 URL의 공백이나 괄호를 인코딩해 주세요.');
    const u = new URL(r.url);
    check(u.protocol === 'https:' && !u.username && !u.password,'출처는 인증 정보 없는 HTTPS 주소로 적어 주세요.');
    check(distinct([r.fact,r.hypothesis,r.rule]),'관찰 사실, 해석과 새 규칙을 구분하세요. '+r.key);
  }
  for (const field of ['key','choice','name','rule']) {
    check(distinct(refs.map(r=>r[field])),'서로 다른 값이 필요합니다. '+field);
  }
  // Sorting makes identity independent of the order in the research notes.
  const list = [...refs].sort((a,b) => a.key < b.key ? -1 : 1);
  const cards = list.map(omit => {
    const pair = list.filter(r=>r!==omit);
    const id = pair.map(r=>r.key).join('-');
    const note = input.notes?.[id];
    if (note !== undefined) check(['title','fork','probe'].every(k=>filled(note[k])), id+'의 제목, 갈림길과 관찰 질문을 채워 주세요.');
    return {
      id, keys:pair.map(r=>r.key), omitted:omit.key,
      title:note?.title ?? pair.map(r=>r.name).join(' + '),
      fork:note?.fork ?? pair.map(r=>r.choice).join(' '),
      probe:note?.probe ?? pair.map(r=>r.name).join('와 ')+' 중 무엇을 먼저 골랐는지, 그 이유를 확인한다.',
      rules:pair.map(r=>r.rule), risks:pair.map(r=>r.risk)
    };
  }).sort((a,b) => a.id < b.id ? -1 : 1);
  check(distinct(cards.map(c=>c.title)) && distinct(cards.map(c=>c.fork)), '안별로 다른 제목과 갈림길이 필요합니다.');
  check(Object.keys(input.notes ?? {}).every(id=>cards.some(c=>c.id===id)),'메모에 알 수 없는 조합이 있습니다.');
  const baseline=input.baseline === undefined ? cards[0] : cards.find(c=>c.id===input.baseline);
  check(baseline,'기준 조합을 지정하세요. '+cards.map(c=>c.id).join(', '));
  const ordered=[baseline,...cards.filter(c=>c!==baseline)];
  const test=input.comparison;
  const plan = {
    version:1, study:test?.study ?? null, synthetic:test?.synthetic ?? null, build:test?.build ?? null,
    source:test?.source ?? null, question:test?.question ?? null, cohort:test?.cohort ?? null,
    task:test?.task ?? null, behavior:test?.behavior ?? null, balance:test?.balance ?? null,
    baseline:baseline.id, referenceHash:sha(JSON.stringify(input)),
    alternatives:ordered.slice(1).map(c=>({id:c.id,idea:c.title,ab:'kit='+c.id,result:c.id+'/results.json'}))
  };
  return {cards:ordered,plan,approved:false};
}

export function generate(input, directory) {
  const {cards,plan}=compose(input);
  const lines=['# '+input.title+' · 기획 초안', '',input.premise, '',input.loop,'','대상 · '+input.audience,'',
    '## 확인한 사실과 해석',''];
  for (const r of input.observations) {
    lines.push('### '+r.name+' · '+r.game,'','- [출처]('+r.url+')에서 확인한 내용 · '+r.fact,
      '- 플레이어의 선택 · '+r.choice+' '+r.cost, '- 재미 가설 · '+r.hypothesis,
      '- 가져오지 않은 요소 · '+r.exclude,'');
  }
  const names=new Map(input.observations.map(r=>[r.key,r.name]));
  lines.push('## 같은 목표로 비교할 세 가지 안','');
  cards.forEach((c,i)=>{
    lines.push('### '+String.fromCharCode(65+i)+'. '+c.title+(i?'':' · 기준안'),'',
      c.fork,'','- 함께 쓰는 규칙 · '+c.keys.map(k=>names.get(k)).join(', '),
      ...c.rules.map(r=>'  - '+r),'- 이번에 뺀 규칙 · '+names.get(c.omitted),
      ...c.risks.map(r=>'- 위험 · '+r),'- 관찰 · '+c.probe,'');
  });
  lines.push('두 안을 비교하면 규칙 하나가 빠지고 다른 하나가 들어간다. 개별 규칙의 효과는 따로 시험한다.',
    '사람이 핵심 컨셉을 확정하기 전까지는 검토용 초안이다.','');
  fs.mkdirSync(path.dirname(directory),{recursive:true});
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory,'concepts.md'),lines.join('\n'),{flag:'wx'});
  fs.writeFileSync(path.join(directory,'ideas.json'),JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
  return cards;
}

export function compare(input, directory, events) {
  const {cards,plan}=compose(input);
  const file=path.join(directory,'ideas.json');
  check(isDeepStrictEqual(plan,read(file)),'조사 내용이나 비교 조건이 바뀌었습니다. 새 폴더에서 다시 생성하세요.');
  const result=review(file,events);
  for (const row of result.rows) {
    if (row.bot.change) check(row.bot.change.before === plan.baseline, '시뮬레이터의 기준 조합 불일치 '+row.id);
  }
  return {cards,result};
}

function main() {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    init:{type:'boolean'},out:{type:'string'},report:{type:'string'},events:{type:'string'}
  }});
  if (values.init) {
    check(positionals.length===1 && Object.keys(values).length===1,'node scripts/reference-ideas.mjs --init brief.json');
    const empty = {
      version:1,title:'',premise:'',loop:'',audience:'',
      observations:['a','b','c'].map(key=>({key,game:'',url:'',fact:'',choice:'',cost:'',
        hypothesis:'',exclude:'',name:'',rule:'',risk:''})),
      notes:{},comparison:{study:'',synthetic:null,source:'',question:'',task:'',cohort:'',build:null,
        behavior:{step:'',direction:null,minDelta:null,minPlayers:null},
        balance:{seed:null,runs:null,policy:'',winRate:null}}
    };
    fs.writeFileSync(positionals[0],JSON.stringify(empty,null,2)+'\n',{flag:'wx'});
    console.log('빈 조사표를 만들었습니다. '+positionals[0]);
    return;
  }
  check(positionals.length===1 && values.out && (values.report || !values.events),
    'node scripts/reference-ideas.mjs brief.json --out 폴더 [--report 비교.html] [--events events.jsonl]');
  const input=read(positionals[0]);
  if (!values.report) {
    const cards=generate(input,values.out);
    console.log(cards.map(c=>c.id+' · '+c.title).join('\n'));
    console.log('검토용 초안을 저장했습니다. '+values.out);
    return;
  }
  const snapshot=compare(input,values.out,values.events);
  fs.writeFileSync(values.report,render(input,snapshot),{flag:'wx'});
  console.log('비교 화면 저장 · '+values.report);
  for (const r of snapshot.result.rows) console.log(r.id+' · '+r.next);
  process.exitCode=snapshot.result.code;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { main(); }
  catch (e) {
    console.error('측정 불가 · '+(e.code==='EEXIST'?'기존 파일과 폴더를 덮어쓰지 않습니다.':e.message));
    process.exitCode=3;
  }
}
