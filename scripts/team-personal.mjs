// Derive recommendations from live, explicitly linked ledgers. Nothing here approves or executes a proposal.
import fs from 'node:fs';
import path from 'node:path';
import { readProfile, safeText } from './personal-store.mjs';

const slug = x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x);
const normalize = x => x.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const tokens = x => [...new Set(normalize(x).match(/[a-z0-9]{2,}|[가-힣]{2,}/g) ?? [])].slice(0, 64);
const key = x => typeof x === 'string' && /^[\w.-]{1,80}$/.test(x);
export function validPractice(p) {
  return p && slug(p.skill) && slug(p.pattern) && safeText(p.method) && safeText(p.check)
    && ['success', 'failure'].includes(p.outcome);
}

function rank(words, fields) {
  const text = normalize(fields.join(' '));
  const matched = words.filter(word => text.includes(word));
  // Korean particles frequently differ between a title and a recorded lesson.
  const partial = words.filter(w => /^[가-힣]{3,}$/.test(w) && !matched.includes(w) && text.includes(w.slice(0, -1)));
  return { score: matched.length * 2 + partial.length, matched: [...matched, ...partial] };
}

function preferences(votes, words) {
  const groups = new Map();
  for (const v of votes) {
    const id = JSON.stringify([normalize(v.topic), normalize(v.choice)]);
    if (!groups.has(id)) groups.set(id, { topic: v.topic, choice: v.choice, prefer: 0, avoid: 0, records: [] });
    const group = groups.get(id);
    group[v.vote]++;
    group.records.push(v);
  }
  return [...groups.values()].map(g => ({
    ...g, signal: g.prefer && g.avoid ? 'conflict' : g.prefer ? 'prefer' : 'avoid',
    ...rank(words, [g.topic, g.choice, ...g.records.map(v => v.reason)])
  })).filter(g => !words.length || g.score).sort((a,b) => b.score - a.score || b.records.length - a.records.length);
}

function propose(cases) {
  const patterns = new Map(), drafts = [], held = [];
  for (const c of cases) {
    if (!c.practice) continue;
    const id = c.practice.skill + '.' + c.practice.pattern;
    if (!patterns.has(id)) patterns.set(id, []);
    patterns.get(id).push(c);
  }
  for (const [id, rows] of patterns) {
    const { skill, pattern, method, check } = rows[0].practice;
    const sources = rows.map(c => ({ project: c.project, taskId: c.taskId, lessonId: c.lessonId,
      outcome: c.practice.outcome, sha256: c.sha256 }));
    const conflicts = rows.some(c => c.practice.outcome === 'failure' || c.practice.method !== method || c.practice.check !== check);
    if (conflicts) {
      held.push({ id, reason: '실패 기록이 있거나 절차와 검사 방법이 다릅니다.', sources });
      continue;
    }
    const completed = rows.filter(c => c.completed);
    // A second receipt for the same task or a copy of the same file is not a second trial.
    if (new Set(completed.map(c => c.sha256)).size < 2 ||
        new Set(completed.map(c => c.project + '/' + c.taskId)).size < 2) continue;
    drafts.push({ id, skill, pattern, status: 'proposed', sources: sources.filter((_,i) => rows[i].completed),
      markdown: ['## ' + pattern + ' 개선안 (사람 검토 전)', '', '적용 대상은 ' + skill + '입니다.',
        '', '1. ' + method, '2. ' + check, '', '근거가 된 작업', ...completed.map(c =>
          '- ' + c.project + ' / ' + c.taskId + ' / ' + c.lessonId + ' / ' + c.sha256.slice(0,12))].join('\n') });
  }
  return { drafts, held };
}

function recommendations(work, handoff, report, words, locked) {
  const rows = [];
  function add(priority, kind, id, next) {
    rows.push({ priority, kind, id, next });
  }
  if (locked) add(0, 'review-lock', 'review', '검수 기록에 잠금이 남아 있습니다. 검수 상태를 다시 확인하세요.');
  else if (handoff.review.status !== 'recorded') add(0, 'unknown', 'review', '검수 기록을 확인하세요.');
  if (!handoff.pipeline.openGates) add(0, 'unknown', 'gates', '열린 게이트를 확인할 수 없습니다. 단계 기록을 확인하세요.');
  for (const gate of handoff.pipeline.openGates ?? []) {
    add(1, 'gate', typeof gate === 'string' ? gate : gate.id, '사람에게 결정을 요청하세요.');
  }
  for (const t of [...work.tasks ?? []].reverse()) {
    if (t.status === 'blocked') add(1, 'blocked', t.id, t.reason + ' / ' + t.next);
    else if (t.status !== 'done') {
      const relevant = rank(words, [t.title, t.next]).score;
      add(relevant ? 2 : 5, t.status, t.id, t.next);
    }
    if (t.evidence.some(e => e.freshness !== 'same') || (t.status === 'done' && !t.evidence.length))
      add(4, 'evidence', t.id, '근거 파일을 다시 확인하세요.');
  }
  const current = new Map();
  if (!locked) for (const item of handoff.review.items ?? []) {
    const match = /^(.*)@(\d+)$/.exec(item.key);
    const id = match?.[1] ?? item.key, version = Number(match?.[2] ?? 0);
    if (!current.has(id) || current.get(id).version < version) current.set(id, {item, version});
  }
  for (const {item} of current.values()) {
    if (item.recordedStatus === 'revise') add(1, 'revise', item.key, '수정 요청을 확인하세요.');
  }
  for (const source of report.sources) {
    if (source.status !== 'recorded') add(3, 'source', source.project, '작업 원장과 빠진 근거를 확인하세요.');
  }
  for (const g of report.preferences) if (g.signal === 'conflict') add(2, 'preference', g.topic, g.choice + '에 대한 의견이 엇갈립니다.');
  for (const item of report.held) add(3, 'held', item.id, item.reason);
  for (const item of report.drafts) add(3, 'draft', item.id, '스킬 개선안을 검토하세요.');
  return rows.sort((a,b) => a.priority - b.priority);
}

export function personalBrief({root, work, handoff, focus, readWork, profile}) {
  try {
    const db = profile ?? readProfile(root);
    const current = db.projects.find(p => p.root === root);
    if (!current) return { status: 'off' };
    const projects = db.projects.filter(p => p.group === current.group);
    const active = (work.tasks ?? []).filter(t => t.status !== 'done');
    const latest = [...(work.events ?? [])].reverse().map(e => active.find(t => t.id === e.taskId)).find(Boolean) ?? active.at(-1);
    const query = focus ?? (latest ? latest.title + ' ' + latest.next : '');
    const words = tokens(query);
    const sources = [], cases = [], excluded = [];
    const locked = fs.existsSync(path.join(root, '.review-loop', 'write.lock'));
    for (const p of projects) {
      let ledger;
      try {
        if (fs.realpathSync(p.root) !== p.root) throw Error('Moved project');
        ledger = p === current ? work : readWork(p.root, true);
      } catch { ledger = {}; }
      const tasks = new Map((ledger.tasks ?? []).map(t => [t.id,t]));
      const source = { project: p.name, status: ledger.status ?? 'unknown', included: 0, excluded: 0 };
      sources.push(source);
      for (const proposal of ledger.lessonProposals ?? []) {
        const { id, taskId, note, evidence, practice } = proposal;
        const task = tasks.get(taskId);
        if (!task || !key(id) || !safeText(note) || !safeText(task.title) || !safeText(evidence.path) ||
            evidence.freshness !== 'same' || (practice !== undefined && !validPractice(practice))) {
          source.excluded++;
          excluded.push({ project: p.name, taskId, reason: evidence.freshness !== 'same' ? evidence.freshness : 'filtered' });
          continue;
        }
        source.included++;
        const record = { project: p.name, taskId, lessonId: id, title: task.title, note, status: 'proposed',
          path: evidence.path, sha256: evidence.sha256, completed: task.status === 'done' &&
            task.evidence.length > 0 && task.evidence.every(e => e.freshness === 'same') &&
            task.evidence.some(e => e.sha256 === evidence.sha256 && e.path === evidence.path) };
        if (practice) {
          const { skill, pattern, method, check, outcome } = practice;
          record.practice = { skill, pattern, method, check, outcome };
        }
        cases.push({ ...record, ...rank(words, [task.title, note, practice?.pattern, practice?.skill, practice?.method, practice?.check]) });
      }
    }
    const votes = db.votes.filter(v => v.project === current.name ||
      (v.scope === 'group' && projects.some(p => p.name === v.project)));
    const report = { project: current.name, group: current.group, profileRevision: db.revision, focus: query,
      status: locked || handoff.collectionStatus === 'unknown' || sources.some(s => s.status !== 'recorded' || s.excluded) ? 'partial' : 'ready',
      sources, excluded, preferences: preferences(votes, words),
      memories: cases.reverse().filter(c => !words.length || c.score).sort((a,b) => b.score - a.score).slice(0, 6),
      rules: locked ? [] : (handoff.review.rules ?? []).filter(r => r.status === 'active' && r.approvedBy === 'human'),
      ...propose(cases), advisoryOnly: true, approvalRevalidated: false };
    report.inbox = recommendations(work, handoff, report, words, locked);
    return report;
  } catch {
    return { status: 'unknown', message: '개인 기록 읽기에 실패했습니다. 원본을 보존하고 연결 정보를 확인하세요.' };
  }
}
