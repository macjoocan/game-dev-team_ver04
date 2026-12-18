import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { briefProject, updateWork } from '../scripts/team-work.mjs';
import { updateProfile } from '../scripts/personal-store.mjs';

const cli = fileURLToPath(new URL('../scripts/team-work.mjs', import.meta.url));
function setup(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'personal-test-')));
  const old = process.env.GDT_PERSONAL_HOME;
  const home = path.join(base, 'data');
  process.env.GDT_PERSONAL_HOME = home;
  t.after(() => {
    if (old === undefined) delete process.env.GDT_PERSONAL_HOME;
    else process.env.GDT_PERSONAL_HOME = old;
    fs.rmSync(base, { recursive: true, force: true });
  });
  function project(name, group = 'related') {
    const root = path.join(base, name);
    fs.mkdirSync(path.join(root, 'docs', 'pipeline'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/pipeline/state.json'), '{"openGates":[]}');
    fs.mkdirSync(path.join(root, '.review-loop'));
    for (const [key, data] of Object.entries({ items: [], rules: [] }))
      fs.writeFileSync(path.join(root, '.review-loop', key + '.json'), JSON.stringify({ [key]: data }));
    fs.writeFileSync(path.join(root, '.review-loop/reviews.jsonl'), '');
    if (group) updateProfile(root, 'connect', { name, group });
    return root;
  }
  return { home, a: project('alpha'), b: project('beta'), project };
}
function run(root, action, ...args) {
  return spawnSync(process.execPath, [cli, action, '--project', root, ...args], { encoding: 'utf8', timeout: process.platform === 'win32' ? 30000 : 12000 });
}
const write = (root, action, id, extra = {}) => {
  const file = path.join(root, '.team-work/state.json');
  const revision = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)).revision : undefined;
  return updateWork(root, action, { id, revision, actor: 'codex', ...extra });
};
const add = (root, id) => write(root, 'add', id, { title: '손목 가중치', next: '손목을 확인한다.', role: 'artist' });
const practice = { skill: 'asset-3d-pipeline', pattern: 'wrist', method: '손목 가중치를 나눈다.', check: '회전을 확인한다.', outcome: 'success' };
function lesson(root, id, data, extra = {}) {
  add(root, id);
  const file = id + '.txt';
  fs.writeFileSync(path.join(root, file), data);
  write(root, 'evidence', id, { file });
  write(root, 'checkpoint', id, { status: 'done', next: '검토 요청' });
  write(root, 'lesson', id, { file, note: '회전 오류 수정', ...practice, ...extra });
}
const vote = { id: 'pref', vote: 'prefer', topic: '걷기', choice: '24장', source: '비교 검토', reason: '자연스럽다.' };
const inspect = (root, focus = '') => briefProject(root, focus).personal;

test('memory only crosses opted-in group boundaries and keeps its source', t => {
  const { a, b, project } = setup(t);
  const c = project('elsewhere', 'other'), unlinked = project('offline', null);
  lesson(b, 'rig', 'B');
  lesson(c, 'hidden', 'C');
  add(a, 'current');
  assert.deepEqual(inspect(unlinked), { status: 'off' });
  const report = inspect(a, '손목이');
  assert.equal(report.status, 'ready');
  assert.deepEqual(report.memories.map(m => [m.project,m.taskId,m.status]), [['beta','rig','proposed']]);
  assert.equal(report.memories[0].sha256.length, 64);
  assert.deepEqual(inspect(a, '보상').memories, []);
  assert.equal(JSON.stringify(report).includes(b), false);
  assert.equal(briefProject(a).personal.memories[0].taskId, 'rig');
  updateProfile(b, 'disconnect', { name: 'beta' });
  assert.deepEqual(inspect(a).memories, []);
});

test('preferences preserve conflicting votes, default privacy and deletion', t => {
  const { a, b } = setup(t);
  updateProfile(a, 'prefer', vote);
  assert.throws(() => updateProfile(a, 'prefer', vote));
  assert.deepEqual(inspect(b).preferences, []);
  updateProfile(b, 'prefer', { ...vote, vote: 'avoid', reason: '속도가 느리다.', scope: 'group' });
  const p = inspect(a, '걷기').preferences[0];
  assert.deepEqual([p.signal, p.prefer, p.avoid], ['conflict',1,1]);
  assert.equal(p.records.length, 2);
  assert.deepEqual(inspect(a, '골드').preferences, []);
  updateProfile(b, 'forget', { id: vote.id });
  assert.equal(inspect(a).preferences[0].signal, 'prefer');
  assert.throws(() => updateProfile(a, 'prefer', { ...vote, id: 'two', source: 'token=example' }));
  updateProfile(a, 'disconnect', { name: 'alpha' });
  updateProfile(a, 'connect', { name: 'alpha', group: 'related' });
  assert.deepEqual(inspect(a).preferences, []);
});

test('only distinct verified receipts on completed work draft a proposal, failure holds it', t => {
  const { a, b } = setup(t);
  lesson(a, 'first', 'proof A');
  lesson(b, 'second', 'proof A');
  assert.deepEqual(inspect(a).drafts, []);
  lesson(b, 'third', 'proof B');
  const [draft] = inspect(a).drafts;
  assert.equal(draft.status, 'proposed');
  const preview = run(a, 'personal', '--draft', draft.id);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.stdout.trim(), draft.markdown);
  assert.match(preview.stdout, /회전을 확인한다/);
  assert.ok(!fs.existsSync(path.join(a,'skills')));
  lesson(a, 'fourth', 'proof C', { outcome: 'failure' });
  assert.equal(inspect(a).held[0].id, draft.id);
  assert.equal(inspect(a).drafts.length, 0);
  assert.equal(run(a, 'personal', '--draft', draft.id).status, 3);
});

test('invalid or stale proof and corrupt peer do not produce recommendations', t => {
  const { a, b } = setup(t);
  lesson(a, 'first', 'A');
  lesson(b, 'second', 'B');
  assert.throws(() => write(a, 'lesson', 'first', { file: 'first.txt', note: 'result', skill: 'art' }));
  fs.writeFileSync(path.join(b,'second.txt'), 'changed');
  assert.deepEqual(inspect(a).drafts, []);
  assert.equal(inspect(a).excluded[0].reason, 'changed');
  fs.unlinkSync(path.join(b,'second.txt'));
  assert.equal(inspect(a).excluded[0].reason, 'missing');
  fs.writeFileSync(path.join(b,'.team-work/state.json'), '{');
  assert.equal(inspect(a).status, 'partial');
  assert.deepEqual(inspect(a).memories.map(c => c.project), ['alpha']);
});

test('blocked tasks, open gates and revise requests surface without changing approval', t => {
  const { a, b } = setup(t);
  add(a, 'busy'); add(b, 'other');
  write(a, 'checkpoint', 'busy', { status: 'blocked', reason: '원화 대기', next: '파일 확인' });
  fs.writeFileSync(path.join(a,'docs/pipeline/state.json'), '{"openGates":["art"]}');
  const items = path.join(a,'.review-loop/items.json');
  fs.writeFileSync(items, '{"items":[{"key":"hero@1","status":"revise"}]}');
  const rules = path.join(a,'.review-loop/rules.json');
  fs.writeFileSync(rules, '{"rules":[{"text":"local","status":"active","approvedBy":"human"}]}');
  assert.deepEqual(inspect(a).inbox.map(r => r.kind), ['gate','blocked','revise']);
  assert.equal(inspect(a).rules[0].text,'local');
  assert.equal(inspect(b).rules.length, 0);
  fs.writeFileSync(path.join(a,'.review-loop/write.lock'), '');
  assert.equal(inspect(a).rules.length,0);
  assert.equal(inspect(a).inbox[0].kind, 'review-lock');
  assert.equal(JSON.parse(fs.readFileSync(items)).items[0].status,'revise');
});

test('CLI returns suggestions on add and handoff and watch suppresses identical ticks', t => {
  const { a,b } = setup(t);
  lesson(b, 'rig', 'B');
  const args = ['--id','task','--next','손목 검사','--role','qa','--actor','codex'];
  const res = run(a,'add',...args,'--title','손목');
  assert.equal(res.status,0,res.stderr);
  assert.equal(JSON.parse(res.stdout).personal.memories[0].taskId,'rig');
  const handoff = run(a,'handoff',...args,'--note','검수','--revision','1');
  assert.equal(JSON.parse(handoff.stdout).personal.memories[0].taskId,'rig');
  const watch = run(a,'watch','--cycles','2','--interval','1');
  assert.equal(watch.status,0,watch.stderr);
  assert.equal(watch.stdout.trim().split('\n').length,1);
  assert.equal(JSON.parse(watch.stdout).inbox[0].id,'task');
  assert.equal(run(a,'watch','--cycles','0').status,1);
});

test('profile corruption, lock and invalid storage do not corrupt the ledger or overwrite data', t => {
  const { a, home } = setup(t);
  const lock = path.join(home,'write.lock');
  fs.writeFileSync(lock,'hold');
  assert.throws(() => updateProfile(a,'prefer',vote));
  assert.equal(fs.readFileSync(lock,'utf8'),'hold');
  fs.unlinkSync(lock);
  const file = path.join(home,'profile.json');
  fs.writeFileSync(file,'{');
  assert.throws(() => updateProfile(a,'prefer',vote));
  assert.equal(fs.readFileSync(file,'utf8'),'{');
  assert.equal(inspect(a).status,'unknown');
  const res = run(a,'add','--id','task','--title','test','--role','qa','--next','verify','--actor','codex');
  assert.equal(JSON.parse(res.stdout).revision,1);
  assert.equal(JSON.parse(res.stdout).personal.status,'unknown');
  process.env.GDT_PERSONAL_HOME = path.join(a,'data');
  assert.throws(() => updateProfile(a,'connect',{ name: 'z', group: 'z' }));
});

test('only latest numeric versions enter the revision inbox',t=>{
  const {a}=setup(t);
  const items=[['hero@10','review'],['hero@2','revise'],['map@1','revise']].map(([key,status])=>({key,status}));
  fs.writeFileSync(path.join(a,'.review-loop/items.json'),JSON.stringify({items}));
  const tasks=inspect(a).inbox.filter(x=>x.kind==='revise');
  assert.equal(tasks.length,1);
  assert.match(JSON.stringify(tasks),/map@1/);
});
