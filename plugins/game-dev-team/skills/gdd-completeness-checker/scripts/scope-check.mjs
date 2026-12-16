#!/usr/bin/env node
// Scope review uses requirement IDs. It never edits the GDD or approves gameplay.
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const label = v => typeof v === 'string' && v.trim() === v && v && !/^(TBD|미정|미결|\?+|-)$/i.test(v);
const ensure = (condition, message) => { if (!condition) throw new Error(message); };
function list(values, name) {
  ensure(Array.isArray(values) && values.every(label), name + '에 빈 값 없는 문자열 배열이 필요합니다.');
  ensure(new Set(values).size === values.length, name + '에 중복 항목이 있습니다.');
  return values;
}
function ids(rows, name) {
  ensure(Array.isArray(rows), name + ' 배열이 필요합니다.');
  return list(rows.map(row => row?.id), name + '.id');
}
function getTrace(file) {
  const data = read(file);
  const requirements = ids(data?.requirements, 'requirements');
  ensure(requirements.length, '기획 표에 요구사항이 없습니다.');
  ids(data.cases, 'cases');
  const linked = new Map(requirements.map(id => [id, []]));
  for (const c of data.cases) {
    ensure(linked.has(c.requirementId), 'QA 사례의 요구사항을 찾지 못했습니다. ' + c.id);
    linked.get(c.requirementId).push(c.id);
  }
  return linked;
}

function check(plan, trace, trial) {
  const featureIds = ids(plan?.features, 'features');
  ensure(featureIds.length, '기능 목록이 비었습니다.');
  const pillars = list(plan.pillars, 'pillars');
  ensure(pillars.length && label(plan.owner), '설계 필러와 제외 결정 담당을 입력하세요.');
  const order = list(plan.cutOrder, 'cutOrder');
  const byId = new Map(plan.features.map(f => [f.id, f]));
  const dependents = new Map(featureIds.map(id => [id, []]));
  const issues = [];
  if (pillars.length < 3 || pillars.length > 4) issues.push('설계 필러는 3~4개로 정하세요.');
  if (trace) {
    const missing = [...trace.keys()].filter(id => !byId.has(id));
    const extra = featureIds.filter(id => !trace.has(id));
    ensure(!missing.length && !extra.length,
      '기획과 기능 ID가 다릅니다. 기능 목록에 없음 [' + missing + '] 기획에 없음 [' + extra + ']');
  }
  for (const f of plan.features) {
    ensure(['must','should','could','wont'].includes(f.priority), f.id + ' 우선순위를 확인하세요.');
    for (const p of list(f.pillars, f.id + '.pillars')) {
      ensure(pillars.includes(p), f.id + '에 등록하지 않은 필러가 있습니다. ' + p);
    }
    if (f.priority !== 'wont' && !f.pillars.length) issues.push(f.id + '에 연결한 필러가 없습니다.');
    for (const dep of list(f.dependsOn, f.id + '.dependsOn')) {
      ensure(byId.has(dep), f.id + '의 선행 기능을 찾지 못했습니다. ' + dep);
      dependents.get(dep).push(f.id);
    }
  }
  const withPriority = priority => featureIds.filter(id => byId.get(id).priority === priority);
  const must = withPriority('must'), could = withPriority('could'), excluded = withPriority('wont');
  if (!must.length) issues.push('필수 기능이 없습니다.');
  for (const id of [...order, ...trial]) ensure(byId.has(id), '알 수 없는 제외 대상 ' + id);
  const absent = could.filter(id => !order.includes(id));
  if (absent.length) issues.push('제외 순서에서 빠진 선택 기능 ' + absent.join(', '));
  const invalid = order.filter(id => !could.includes(id));
  if (invalid.length) issues.push('선택 기능 외의 항목이 제외 순서에 있습니다. ' + invalid.join(', '));

  // These are hard prerequisites. Report a cycle once per DFS back edge.
  const done = new Set(), active = new Set();
  function visit(id) {
    if (done.has(id) || byId.get(id).priority === 'wont') return;
    if (active.has(id)) {
      const path = [...active];
      issues.push('선행 기능 순환 ' + [...path.slice(path.indexOf(id)), id].join(' → '));
      return;
    }
    active.add(id);
    for (const dep of byId.get(id).dependsOn) visit(dep);
    active.delete(id);
    done.add(id);
  }
  for (const id of featureIds) visit(id);

  function simulate(name, cuts) {
    const removed = [...new Set([...excluded, ...cuts])];
    // Propagate outward once per blocked feature. Keep one shortest explanation.
    const cause = new Map(removed.map(id => [id, null]));
    const queue = [...removed];
    for (const id of queue) {
      for (const next of dependents.get(id)) {
        if (cause.has(next)) continue;
        cause.set(next, id);
        queue.push(next);
      }
    }
    const blocked = queue.slice(removed.length).map(id => {
      const chain = [];
      for (let at = id; at !== null; at = cause.get(at)) chain.push(at);
      return chain;
    });
    const available = plan.features.filter(f => !cause.has(f.id));
    const uncovered = pillars.filter(p => !available.some(f => f.pillars.includes(p)));
    const lostMust = must.filter(id => cause.has(id));
    const cases = trace ? queue.flatMap(id => trace.get(id)) : null;
    return { name, removed, blocked, lostMust, uncovered, cases,
      ok: !blocked.length && !lostMust.length && !uncovered.length };
  }

  const scenarios = [simulate('현재 범위', [])];
  const cuts = [];
  for (const id of order) {
    cuts.push(id);
    scenarios.push(simulate(cuts.length + '차 제외 ' + id, cuts));
  }
  if (absent.length || invalid.length) scenarios.push(simulate('선택 기능 전체 제외', could));
  if (trial.length) scenarios.push(simulate('별도 가정', trial));
  const ok = !issues.length && scenarios.every(s => s.ok);
  return { status: ok ? 'pass' : 'fail', owner: plan.owner, issues, scenarios };
}

function printReport(result) {
  console.log('기능 범위 검사 · ' + (result.status === 'pass' ? '충족' : '미달') + ' · 결정 담당 ' + result.owner);
  for (const issue of result.issues) console.log('- ' + issue);
  for (const s of result.scenarios) {
    console.log('\n' + s.name + ' · ' + (s.ok ? '제외에 따른 추가 손실 없음' : '재검토'));
    for (const [key, values] of [['제외', s.removed], ['필수 기능 손실', s.lostMust],
      ['지원 기능이 사라진 필러', s.uncovered], ['다시 볼 QA', s.cases]]) {
      if (values?.length) console.log('  ' + key + '  ' + values.join(', '));
    }
    for (const path of s.blocked) console.log('  차단된 기능과 선행 조건  ' + path.join(' → '));
  }
  console.log('\n기능 연결만 검사했습니다. 실제 플레이와 QA 결과는 별도로 확인하세요.');
}

try {
  const { values, positionals } = parseArgs({ allowPositionals:true, options:{
    draft:{type:'string'}, trace:{type:'string'}, cut:{type:'string',multiple:true}, json:{type:'boolean'}
  }});
  ensure(positionals.length === 1, 'scope-check.mjs <scope.json> [--trace trace.json] [--cut ID] [--json] 또는 --draft trace.json <새 파일>');
  const [file] = positionals;
  if (values.draft !== undefined) {
    ensure(Object.keys(values).length === 1, '초안 생성은 검사와 따로 실행하세요.');
    const features = [...getTrace(values.draft).keys()].map(id => ({id,priority:null,pillars:[],dependsOn:[]}));
    fs.writeFileSync(file, JSON.stringify({owner:null,pillars:[],features,cutOrder:[]}, null, 2)+'\n', {flag:'wx'});
    console.log('초안 ' + features.length + '건 · 우선순위와 선행 조건은 기획자가 채워야 합니다.');
  } else {
    const trace = values.trace === undefined ? null : getTrace(values.trace);
    const result = check(read(file), trace, list(values.cut ?? [], '--cut'));
    if (values.json) console.log(JSON.stringify(result,null,2));
    else printReport(result);
    process.exitCode = result.status === 'pass' ? 0 : 1;
  }
} catch (error) {
  const message = error.code === 'EEXIST' ? '이미 있는 초안은 덮어쓰지 않습니다.' : error.message;
  if (process.argv.includes('--json')) console.log(JSON.stringify({status:'unknown',message}));
  else console.error('측정 불가 · ' + message);
  process.exitCode = 3;
}
