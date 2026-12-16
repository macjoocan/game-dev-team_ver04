#!/usr/bin/env node
// Read-only comparison. No process execution, changes to playfeel.md or approval writes.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { inside, sha, requireThat as check } from './candidate-contract.mjs';
import { judgeAgainstTarget, wilson, pct } from './lib-stats.mjs';
import { aggregate } from './candidate-adapters.mjs';

const text = s => typeof s === 'string' && s.trim() === s && !!s && !/^(미정|TBD|미결|-)$/i.test(s);
const id = s => text(s) && /^[\w.-]+$/.test(s);
const count = n => Number.isSafeInteger(n) && n >= 2;
const validRate = n => Number.isFinite(n) && n >= 0 && n <= 1;
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const unique = a => new Set(a).size === a.length;
const status = code => ({0:'충족',1:'미달',3:'측정 불가'})[code];

export function draft(experiment) {
  const {domain,candidates,baseline,purpose,conditions,checks} = experiment;
  check(domain === 'planning' && Array.isArray(candidates) && [2,3].includes(candidates.length)
    && candidates.every(c => id(c?.id)) && unique(candidates.map(c => c.id))
    && candidates.some(c => c.id === baseline),'기준안과 대안이 있는 기획 실험을 지정하세요.');
  const balance = checks?.find(c => c.adapter === 'balance-sim');
  return {version:1,synthetic:conditions?.synthetic === true,source:null,study:experiment.id ?? null,task:null,question:purpose ?? null,baseline,
    build:null,cohort:null,behavior:{step:null,direction:null,minDelta:null,minPlayers:null},
    balance:{seed:conditions?.seed ?? null,runs:conditions?.runs ?? null,policy:conditions?.policy ?? null,
      winRate:balance?.target ?? null},
    alternatives:candidates.filter(c => c.id !== baseline).map(c =>
      ({id:c.id,idea:c.difference ?? null,ab:null,result:c.id+'/results.json'}))};
}

function validate(p) {
  check(p?.version === 1 && typeof p.synthetic === 'boolean' && text(p.source)
    && id(p.study) && text(p.task) && text(p.question) && text(p.cohort) && id(p.baseline),'가설, 과제, 회차 ID, 출처, 참여 집단, 기준안과 예제 여부를 확인하세요.');
  check(p.synthetic || (text(p.build) && /^[0-9a-f]{7,40}$/.test(p.build)),'실측에는 빌드 커밋이 필요합니다.');
  const h = p.behavior, b = p.balance;
  check(text(h?.step) && ['up','down'].includes(h.direction) && validRate(h.minDelta)
    && h.minDelta > 0 && count(h.minPlayers),'행동 단계, 방향, 최소 변화량, 집단별 최소 인원을 확인하세요.');
  check(Number.isSafeInteger(b?.seed) && count(b.runs) && text(b.policy) && Array.isArray(b.winRate)
    && b.winRate.length === 2 && b.winRate.every(validRate) && b.winRate[0] < b.winRate[1],
    '시드, 판수, 정책, 목표 승률 구간을 확인하세요.');
  const a = p.alternatives;
  check(Array.isArray(a) && [1,2].includes(a.length) && a.every(c => id(c?.id) && text(c.idea)
    && text(c.result) && text(c.ab) && /^[^=\s]+=[^=\s]+$/.test(c.ab))
    && unique([p.baseline,...a.map(c=>c.id)]) && unique(a.map(c=>c.ab)) && unique(a.map(c=>c.result)),
    '서로 다른 대안 1~2개에 ID, 아이디어, 변경값, 결과 경로를 지정하세요.');
}

function rate(arm, runs) {
  check(arm?.n === runs && Number.isSafeInteger(arm.wins) && arm.wins >= 0 && arm.wins <= runs
    && arm.winRate?.p === arm.wins/runs,'승리 수와 판수 또는 승률이 일치하지 않습니다.');
  return wilson(arm.wins, runs);
}

function balance(plan, candidate, raw) {
  const data = JSON.parse(raw);
  const {meta,change,configHash} = data;
  const {seed,runs,policy,winRate} = plan.balance;
  check(data.placeholder === false && data.synthetic === plan.synthetic && meta?.seed === seed && meta.runs === runs && meta.policy === policy
    && JSON.stringify(data.targets?.winRate) === JSON.stringify(winRate),'임시 로직 또는 시드·판수·정책·목표 불일치');
  check(plan.synthetic || (meta.commit === plan.build && meta.dirty === false),'빌드가 다르거나 미커밋 변경이 있습니다.');
  const [key,value] = candidate.ab.split('=');
  const after = Number.isNaN(Number(value)) ? value : Number(value);
  check(typeof after !== 'number' || Number.isFinite(after),'유한한 변경값이 필요합니다.');
  check(meta.ab === candidate.ab && change?.key === key && Object.hasOwn(change,'before')
    && change.before !== after && change.after === after && typeof after === typeof change.before
    && ['string','number'].includes(typeof after) && typeof configHash === 'string' && /^[a-f0-9]{64}$/.test(configHash),
    '기준 설정 또는 A/B 변경값을 확인하세요.');
  const base = rate(data.a,runs), variant = rate(data.b,runs);
  const baselineJudge = judgeAgainstTarget(base,winRate);
  const judge = judgeAgainstTarget(variant,winRate);
  const code = {'충족':0,'미달':1,'측정 불가':3}[judge.verdict];
  return {code,base,variant,baselineJudge,reason:judge.why,configHash,change,sha256:sha(raw)};
}

// Only completed, unassisted, independent sessions belong in the comparison.
// A step completion is a binary outcome per participant, never an event count.
function observations(plan, raw) {
  const groups = new Map([plan.baseline,...plan.alternatives.map(c=>c.id)].map(k=>[k,{n:0,completed:0,hinted:0,unreached:0}]));
  const assignments = new Map([[plan.baseline,null],...plan.alternatives.map(c=>[c.id,c.ab])]);
  const sessions = new Map(), participants = new Set();
  for (const [i,line] of raw.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let e;
    try { e=JSON.parse(line); } catch { throw Error('이벤트 JSON 형식 오류 '+(i+1)+'행'); }
    const sid=e?.session_id;
    check(text(sid) && text(e.event),'이벤트 또는 세션 ID 누락 '+(i+1)+'행');
    if (e.event === 'session_start') {
      check(e.source === 'human' && e.build_version === plan.build && e.cohort === plan.cohort
        && e.study_id === plan.study && groups.has(e.candidate_id) && e.ab === assignments.get(e.candidate_id),
        '사람 기록의 회차, 빌드, 집단, 후보 조건 또는 출처 불일치');
      check(text(e.participant_id) && !participants.has(e.participant_id) && !sessions.has(sid),
        '같은 참여자나 세션이 중복됐거나 익명 식별자가 없습니다.');
      participants.add(e.participant_id);
      sessions.set(sid,{candidate:e.candidate_id,participant:e.participant_id});
      continue;
    }
    const session = sessions.get(sid);
    check(session && !session.closed,'시작 전 또는 종료 후 이벤트 '+(i+1)+'행');
    for (const [k,v] of Object.entries({candidate_id:session.candidate,build_version:plan.build,
      participant_id:session.participant,cohort:plan.cohort,source:'human',study_id:plan.study,ab:assignments.get(session.candidate)})) {
      check(!Object.hasOwn(e,k) || e[k] === v,'세션 도중 조건 변경 '+(i+1)+'행');
    }
    if (e.hinted === true) session.assisted=true;
    if (e.event === 'session_end') {
      check(typeof e.hinted === 'boolean','진행자의 힌트 여부가 없습니다.');
      session.closed=true;
      const g=groups.get(session.candidate);
      if (session.assisted) g.hinted++;
      else if (!session.reached) g.unreached++;
      else { g.n++; if (session.completed) g.completed++; }
    } else if (['ftue_step','ftue_step_complete'].includes(e.event)) {
      check(text(e.step_id),'단계 ID가 없습니다.');
      if (e.step_id !== plan.behavior.step) continue;
      if (e.event === 'ftue_step') session.reached=true;
      else { check(session.reached,'도달 기록이 없는 완료 이벤트입니다.'); session.completed=true; }
    }
  }
  check([...sessions.values()].every(s=>s.closed),'종료되지 않은 세션이 있습니다.');
  return groups;
}

function compare(groups, plan, id, problem) {
  if (!groups) return {code:3,reason:problem};
  const a=groups.get(plan.baseline), b=groups.get(id);
  const {minPlayers,direction,minDelta}=plan.behavior;
  if (Math.min(a.n,b.n)<minPlayers) return {code:3,a,b,reason:'집단별 최소 인원이 부족합니다.'};
  const base=wilson(a.completed,a.n), variant=wilson(b.completed,b.n);
  const [from,to]=direction==='up'?[base,variant]:[variant,base];
  // Compare endpoints conservatively. This range is not a CI for the difference.
  const low=to.lo-from.hi, high=to.hi-from.lo;
  const code=low>=minDelta?0:high<minDelta?1:3;
  return {code,a,b,base,variant,delta:variant.p-base.p,low,high,
    reason:code===0?'목표 변화량을 충족했습니다.':code===1?'목표 변화량에 미달했습니다.':'변화 범위가 목표에 걸칩니다.'};
}

export function review(file, eventsFile) {
  const root=path.dirname(path.resolve(file));
  const rawPlan=read(file), plan=JSON.parse(rawPlan);
  validate(plan);
  let groups, eventsHash, problem=plan.synthetic?'합성 예제는 사람 검증을 하지 않습니다.':'사람 플레이 기록이 없습니다.';
  if (eventsFile && !plan.synthetic) {
    try {
      const raw=read(eventsFile);
      eventsHash=sha(raw);
      groups=observations(plan,raw);
    } catch (err) { problem=err instanceof SyntaxError?'이벤트 형식 오류':err.message; }
  }
  const rows = plan.alternatives.map(c=>{
    let bot;
    try { bot=balance(plan,c,read(inside(root,c.result))); }
    catch (err) { bot={code:3,reason:err instanceof SyntaxError?'시뮬레이션 JSON 형식 오류':err.message}; }
    return {...c,bot,human:compare(groups,plan,c.id,problem)};
  });
  const known=rows.filter(r=>r.bot.base);
  if (!known.every(r=>r.bot.configHash===known[0].bot.configHash && r.bot.base.p===known[0].bot.base.p)) {
    for (const r of known) {r.bot.code=3; r.bot.reason='대안별 기준 설정 또는 기준 승률이 다릅니다.';}
  }
  for (const r of rows) {
    r.code=aggregate([r.bot.code,r.human.code]);
    r.next=r.bot.code===1?'밸런스 재검토':r.human.code===1?'행동 가설 재검토':
      r.bot.code===3?'봇 증거 확인':r.human.code===3?'사람 플레이 확인':'사람 검토 후보';
  }
  return {plan,planHash:sha(rawPlan),eventsHash,rows,code:aggregate(rows.map(r=>r.code)),approved:false};
}

function format(result) {
  const {plan:p, rows}=result, h=p.behavior, b=p.balance;
  const cell=v=>String(v).replaceAll('|','／').replace(/[\r\n]/g,' ');
  const band=x=>x ? pct(x.p)+' ('+pct(x.lo)+'~'+pct(x.hi)+')':'—';
  const people=g=>g ? g.completed+'/'+g.n:'—';
  const lines=[
    '# 기획안 비교'+(p.synthetic?' · 합성 예제':''),
    '', '## 주장',p.question,
    '대안별 검사 결과입니다. 채택과 게임성 승인은 사람이 결정합니다.',
    '', '## 증거',
    '| 대안 | 기준 봇 승률 | 대안 봇 승률 | 밸런스 | 행동 완료 인원 (기준 / 대안) | 행동 가설 | 다음 검토 |',
    '|---|---|---|---|---|---|---|',
    ...rows.map(r=>'| '+[r.id+' · '+cell(r.idea),band(r.bot.base)+(r.bot.baselineJudge?' · '+r.bot.baselineJudge.verdict:''),band(r.bot.variant),status(r.bot.code),
      people(r.human.a)+' / '+people(r.human.b),status(r.human.code),r.next].join(' | ')+' |'),
    '', '## 기준',
    '- '+cell(p.source)+' · 회차 '+p.study+' · 기준안 '+p.baseline+' · 빌드 '+(p.build??'예제'),
    '- '+b.policy+' · 시드 '+b.seed+' · 각 '+b.runs+'판 · 목표 승률 '+pct(b.winRate[0])+'~'+pct(b.winRate[1]),
    '- '+cell(p.cohort)+' · '+cell(h.step)+' 완료율 '+(h.direction==='up'?'증가':'감소')+
      ' 목표 '+(h.minDelta*100).toFixed(1)+'%p · 집단별 최소 '+h.minPlayers+'명',
    '', '## 공백과 후속 확인'
  ];
  for (const r of rows) {
    const {bot,human}=r;
    lines.push('- '+r.id+' ('+cell(r.ab)+') · '+cell(bot.reason)+' / '+cell(human.reason));
    if (human.a) lines.push('  - 힌트 제공 '+human.a.hinted+'/'+human.b.hinted+'명 · 미도달 '+
      human.a.unreached+'/'+human.b.unreached+'명 제외 (기준/대안)');
    if (human.base) lines.push('  - 사람 완료율 '+band(human.base)+' / '+band(human.variant)+
      ' · 대안과 기준 차이 '+(human.delta*100).toFixed(1)+'%p');
  }
  lines.push('', '## 잔여 위험',
    '괄호는 각 비율의 95% 구간입니다. 단계 도달자만 비교하므로 도달 전 이탈은 따로 확인하세요.',
    '행동의 변화만으로 재미나 인과관계를 확정할 수 없습니다. 실제 플레이에서 선택한 이유를 확인하세요.');
  return lines.join('\n');
}

function protocol(p) {
  validate(p);
  const h=p.behavior;
  const ids=[p.baseline,...p.alternatives.map(c=>c.id)];
  return [
    '# 플레이 관찰 계획 · '+p.study+(p.synthetic?' · 합성 예제':''),
    '', '## 참여자에게 읽어 줄 과제',p.task,
    '', '## 진행자만 확인할 내용',
    p.question,
    '- 대상 '+p.cohort+' · 빌드 '+(p.build??'예제'),
    '- 한 사람은 한 안만 봅니다. 각 안에 다른 참여자를 배정하세요.',
    '- 안마다 힌트 없이 단계에 도달한 참여자 '+h.minPlayers+'명 이상을 확보하세요.',
    '- '+h.step+' 단계 완료율이 기준보다 '+(h.minDelta*100).toFixed(1)+'%p 이상 '+
       (h.direction==='up'?'높아지는지':'낮아지는지')+' 봅니다.',
    '- 선택 전에 막힌 지점과 첫 행동을 적고, 끝난 뒤 선택한 이유를 물어보세요.',
    '', '| 후보 | 적용값 | 도달 | 완료 | 힌트 | 관찰한 행동과 이유 |',
    '|---|---|---|---|---|---|',
    ...ids.map((k,i)=>'| '+k+' | '+(i?p.alternatives[i-1].ab:'기본값')+' | | | | |'),
    '', '관찰 전에는 빈칸을 채우지 마세요. 판정에는 익명 세션 이벤트를 사용합니다.'
  ].join('\n');
}

function main() {
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    draft:{type:'string'},protocol:{type:'boolean'},events:{type:'string'},json:{type:'boolean'}
  }});
  check(positionals.length===1,'node scripts/idea-review.mjs ideas.json [--protocol] [--events events.jsonl] [--json] 또는 --draft experiment.json 새파일.json');
  const [file]=positionals;
  if (values.draft !== undefined) {
    check(Object.keys(values).length===1,'초안 생성과 비교는 따로 실행하세요.');
    const plan=draft(JSON.parse(read(values.draft)));
    fs.writeFileSync(file,JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
    console.log('초안을 만들었습니다. 가설과 검증 기준을 정한 뒤 비교하세요.');
    return;
  }
  if (values.protocol) {
    check(Object.keys(values).length===1,'관찰 계획 출력과 결과 검사는 따로 실행하세요.');
    console.log(protocol(JSON.parse(read(file))));
    return;
  }
  const result=review(file,values.events);
  console.log(values.json ? JSON.stringify(result,null,2) : format(result));
  process.exitCode=result.code;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { main(); } catch (err) {
    const reason=err.code==='EEXIST'?'기존 파일을 덮어쓰지 않습니다.':err.message;
    if (process.argv.includes('--json')) console.log(JSON.stringify({code:3,reason,approved:false}));
    else console.error('측정 불가 · '+reason);
    process.exitCode=3;
  }
}
