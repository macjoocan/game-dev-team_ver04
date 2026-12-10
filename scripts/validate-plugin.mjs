// 플러그인 무결성 검사 — 참조와 실체를 기계적으로 대조한다.
//
// v0.8.0에서 "에이전트가 존재하지 않는 스킬 4개를 참조하고 있었다"는 결함이 나왔다(REVIEW.md B-2).
// frontmatter의 `skills:`/`tools:`는 틀려도 조용히 무시되기 때문에, 사람이 눈으로 보는 한
// 같은 결함이 반복된다. 이 스크립트가 그 대조를 대신한다.
//
// 훅과 달리 이건 **차단하는 게이트**다. CI와 릴리즈 전에 돌리고, 실패하면 exit 1.
//   node scripts/validate-plugin.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const errors = [];
const warns = [];
const err = (where, msg) => errors.push({ where, msg });
const warn = (where, msg) => warns.push({ where, msg });

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const read = (p) => fs.readFileSync(p, 'utf8');
const exists = (p) => fs.existsSync(p);
const dirs = (p) =>
  exists(p) ? fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
const mdFiles = (p) =>
  exists(p) ? fs.readdirSync(p).filter((f) => f.endsWith('.md')) : [];

/**
 * 최소 YAML frontmatter 파서.
 * 이 레포가 실제로 쓰는 문법만 다룬다: 스칼라, 접힌 블록(`>`), `- ` 리스트.
 * 의존성 0을 유지하려고 직접 짰다 — 범용 YAML이 필요해지면 그때 파서를 넣어라.
 */
function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const out = {};
  const lines = m[1].split(/\r?\n/);
  let key = null;
  let mode = null; // 'fold' | 'list'

  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) continue;

    if (mode === 'fold' && /^\s+\S/.test(line)) {
      out[key] += (out[key] ? ' ' : '') + line.trim();
      continue;
    }
    if (mode === 'list' && /^\s*-\s+/.test(line)) {
      out[key].push(line.replace(/^\s*-\s+/, '').trim());
      continue;
    }

    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) {
      mode = null;
      continue;
    }
    key = kv[1];
    const val = kv[2].trim();
    if (val === '>' || val === '|' || val === '>-' || val === '|-') {
      out[key] = '';
      mode = 'fold';
    } else if (val === '') {
      out[key] = [];
      mode = 'list';
    } else {
      out[key] = val;
      mode = null;
    }
  }
  return out;
}

// ── 1. 스킬 ───────────────────────────────────────────────────────────────
const skillDirs = dirs(path.join(ROOT, 'skills')).sort();
const skillNames = new Set(skillDirs);

for (const d of skillDirs) {
  const p = path.join(ROOT, 'skills', d, 'SKILL.md');
  if (!exists(p)) {
    err(`skills/${d}`, 'SKILL.md 가 없다. 스킬 디렉터리는 SKILL.md 를 반드시 가진다.');
    continue;
  }
  const fm = frontmatter(read(p));
  if (!fm) {
    err(rel(p), 'frontmatter(--- 블록)가 없다.');
    continue;
  }
  if (!fm.name) err(rel(p), 'frontmatter 에 `name` 이 없다.');
  else if (fm.name !== d) err(rel(p), `frontmatter name(\`${fm.name}\`)이 디렉터리명(\`${d}\`)과 다르다.`);
  if (!fm.description) err(rel(p), 'frontmatter 에 `description` 이 없다 — 없으면 스킬이 트리거되지 않는다.');
  else if (String(fm.description).length < 40)
    warn(rel(p), 'description 이 너무 짧다. 트리거 문구가 들어가야 자동 호출된다.');
}

// ── 2. 에이전트 ───────────────────────────────────────────────────────────
// 공식 서브에이전트 툴 목록(code.claude.com/docs/en/sub-agents#available-tools).
// `Skill` 이 빠져 있어서 정당한 배선에도 경고가 떴고, 그게 수정을 막고 있었다(REVIEW.md B-7).
const KNOWN_TOOLS = new Set([
  'Read', 'Grep', 'Glob', 'Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit',
  'WebFetch', 'WebSearch', 'TodoWrite', 'Skill', 'ToolSearch',
  'EnterWorktree', 'ExitWorktree', 'Monitor', 'TaskStop', 'SendMessage', 'Artifact',
]);

const agentFiles = mdFiles(path.join(ROOT, 'agents')).sort();
for (const f of agentFiles) {
  const p = path.join(ROOT, 'agents', f);
  const fm = frontmatter(read(p));
  const base = f.replace(/\.md$/, '');
  if (!fm) {
    err(rel(p), 'frontmatter 가 없다.');
    continue;
  }
  if (!fm.name) err(rel(p), 'frontmatter 에 `name` 이 없다.');
  else if (fm.name !== base) err(rel(p), `frontmatter name(\`${fm.name}\`)이 파일명(\`${base}\`)과 다르다.`);
  if (!fm.description) err(rel(p), 'frontmatter 에 `description` 이 없다.');

  // 핵심 검사: 존재하지 않는 스킬 참조. 조용히 무시되는 결함이라 기계로만 잡힌다.
  for (const s of Array.isArray(fm.skills) ? fm.skills : []) {
    if (!skillNames.has(s)) {
      err(rel(p), `존재하지 않는 스킬을 참조한다: \`${s}\`. 번들하거나 참조를 지워라.`);
    }
  }

  const tools = String(fm.tools || '').split(',').map((t) => t.trim()).filter(Boolean);
  for (const t of tools) {
    if (!KNOWN_TOOLS.has(t)) warn(rel(p), `알 수 없는 툴 이름: \`${t}\` (오타면 조용히 무시된다).`);
  }
  // 산출물을 파일로 남기라고 지시받은 에이전트가 쓸 수단이 없으면 그 지시는 죽은 지시다.
  const body = read(p).replace(/^---[\s\S]*?---/, '');
  if (/작성한다|남긴다|기록한다|문서로/.test(body) && tools.length && !tools.includes('Write')) {
    warn(rel(p), '본문이 문서 작성을 지시하는데 `tools:` 에 Write 가 없다.');
  }
}

// ── 3. 훅 ────────────────────────────────────────────────────────────────
const hooksPath = path.join(ROOT, 'hooks', 'hooks.json');
let hookCount = 0;
if (!exists(hooksPath)) {
  warn('hooks/hooks.json', '훅 설정이 없다.');
} else {
  let cfg = null;
  try {
    cfg = JSON.parse(read(hooksPath));
  } catch (e) {
    err('hooks/hooks.json', `JSON 파싱 실패: ${e.message}`);
  }
  for (const [event, entries] of Object.entries(cfg?.hooks || {})) {
    for (const entry of entries || []) {
      for (const h of entry.hooks || []) {
        hookCount++;
        for (const a of h.args || []) {
          const m = /^\$\{CLAUDE_PLUGIN_ROOT\}\/(.+)$/.exec(String(a));
          if (m && !exists(path.join(ROOT, m[1]))) {
            err('hooks/hooks.json', `${event}: 존재하지 않는 스크립트를 가리킨다 → ${m[1]}`);
          }
        }
        // Windows Codex 는 훅 명령을 cmd 로 돌린다. `${VAR:-...}` 같은 bash 문법은 글자 그대로
        // 경로가 돼 매번 exit 1("Hook failed")이 난다. 셸 확장 없이 node 가 환경변수를 읽게 쓴다.
        const cmd = String(h.command || '');
        if (/\$\{|\$[A-Z_]/.test(cmd)) {
          err('hooks/hooks.json', `${event}: 셸 변수 확장은 Windows(cmd)에서 안 된다 → ${cmd}`);
        }
        for (const s of cmd.matchAll(/'scripts','([^']+)'/g)) {
          if (!exists(path.join(ROOT, 'scripts', s[1]))) {
            err('hooks/hooks.json', `${event}: 존재하지 않는 스크립트를 가리킨다 → scripts/${s[1]}`);
          }
        }
      }
    }
  }
}

// ── 4. 매니페스트 ─────────────────────────────────────────────────────────
const pluginPath = path.join(ROOT, '.claude-plugin', 'plugin.json');
const marketPath = path.join(ROOT, '.claude-plugin', 'marketplace.json');
let pluginName = null;
if (!exists(pluginPath)) {
  err('.claude-plugin/plugin.json', '플러그인 매니페스트가 없다.');
} else {
  try {
    const pj = JSON.parse(read(pluginPath));
    pluginName = pj.name;
    if (!pj.name) err('plugin.json', '`name` 이 없다.');
    if (!pj.version) err('plugin.json', '`version` 이 없다.');
    else if (!/^\d+\.\d+\.\d+/.test(pj.version)) err('plugin.json', `version 이 semver 가 아니다: ${pj.version}`);
  } catch (e) {
    err('plugin.json', `JSON 파싱 실패: ${e.message}`);
  }
}
if (exists(marketPath)) {
  try {
    const mj = JSON.parse(read(marketPath));
    for (const p of mj.plugins || []) {
      if (pluginName && p.name !== pluginName) {
        err('marketplace.json', `플러그인 이름이 plugin.json(\`${pluginName}\`)과 다르다: \`${p.name}\``);
      }
      const src = String(p.source || '');
      if (src.startsWith('./') && !exists(path.join(ROOT, src))) {
        err('marketplace.json', `source 경로가 없다: ${src}`);
      }
    }
  } catch (e) {
    err('marketplace.json', `JSON 파싱 실패: ${e.message}`);
  }
}

// ── 5. 커맨드 (있을 때만) ─────────────────────────────────────────────────
const cmdFiles = mdFiles(path.join(ROOT, 'commands')).sort();
for (const f of cmdFiles) {
  const p = path.join(ROOT, 'commands', f);
  const fm = frontmatter(read(p));
  if (!fm?.description) err(rel(p), 'frontmatter 에 `description` 이 없다 — 커맨드 목록에 설명이 안 뜬다.');
}

// ── 6. README ↔ 실체 ──────────────────────────────────────────────────────
// 문서가 개수를 말하면 그 개수는 검증 가능한 주장이다. 늘려놓고 문서를 안 고치는 게 흔한 사고.
const readmePath = path.join(ROOT, 'README.md');
if (exists(readmePath)) {
  const readme = read(readmePath);

  const sm = /###\s*스킬\s*(\d+)\s*개/.exec(readme);
  if (!sm) warn('README.md', '"스킬 N개" 헤딩을 못 찾았다 — 개수 대조를 건너뛴다.');
  else if (Number(sm[1]) !== skillDirs.length)
    err('README.md', `"스킬 ${sm[1]}개"라고 적혀 있는데 실제는 ${skillDirs.length}개다.`);

  const hm = /###\s*훅\s*(\d+)\s*개/.exec(readme);
  if (hm && Number(hm[1]) !== hookCount)
    err('README.md', `"훅 ${hm[1]}개"라고 적혀 있는데 hooks.json 의 훅은 ${hookCount}개다.`);

  const cm = /###\s*커맨드\s*(\d+)\s*개/.exec(readme);
  if (cm && Number(cm[1]) !== cmdFiles.length)
    err('README.md', `"커맨드 ${cm[1]}개"라고 적혀 있는데 실제는 ${cmdFiles.length}개다.`);

  const am = /###\s*역할\s*에이전트\s*(\d+)\s*개/.exec(readme);
  if (am && Number(am[1]) !== agentFiles.length)
    err('README.md', `"역할 에이전트 ${am[1]}개"라고 적혀 있는데 실제는 ${agentFiles.length}개다.`);

  // 스킬 목록 불릿이 실재하는 스킬을 가리키는가 + 빠진 스킬은 없는가.
  const listed = new Set();
  for (const m of readme.matchAll(/^-\s+\*\*`([a-z0-9-]+)`\*\*/gm)) listed.add(m[1]);
  for (const n of listed) {
    if (!skillNames.has(n)) err('README.md', `존재하지 않는 스킬을 목록에 적었다: \`${n}\``);
  }
  for (const n of skillDirs) {
    if (!listed.has(n)) warn('README.md', `스킬 \`${n}\` 이 README 목록에 없다.`);
  }
}

// ── 7. Codex 매니페스트 버전 일치 (있을 때만) ─────────────────────────────
// 이 레포는 Claude(.claude-plugin)와 Codex(.codex-plugin)를 겸용한다.
// 버전 bump를 한쪽만 하는 사고가 실제로 있었다(리뷰 기록) — 기계로 잡는다.
const codexPath = path.join(ROOT, '.codex-plugin', 'plugin.json');
if (exists(codexPath) && exists(pluginPath)) {
  try {
    const cj = JSON.parse(read(codexPath));
    const pj = JSON.parse(read(pluginPath));
    if (cj.version !== pj.version) {
      err('.codex-plugin/plugin.json', `버전 불일치: claude=${pj.version} vs codex=${cj.version} — 둘 다 bump해라.`);
    }
  } catch (e) {
    err('.codex-plugin/plugin.json', `JSON 파싱 실패: ${e.message}`);
  }
}

// ── 7b. 스킬 스크립트가 문서에 노출돼 있나 ────────────────────────────────
// v0.14~v0.18에서 스크립트 5개(1,003줄)가 어느 문서에도 안 적혀 도달 불가 상태였다(REVIEW.md B-7).
// 에이전트는 SKILL.md 만 읽는다 — 거기 없는 스크립트는 존재하지 않는 것과 같다.
for (const d of skillDirs) {
  const scriptDir = path.join(ROOT, 'skills', d, 'scripts');
  if (!exists(scriptDir)) continue;
  const docs = [path.join(ROOT, 'skills', d, 'SKILL.md')];
  const refDir = path.join(ROOT, 'skills', d, 'references');
  if (exists(refDir)) for (const f of mdFiles(refDir)) docs.push(path.join(refDir, f));
  const corpus = docs.filter(exists).map(read).join('\n');
  for (const f of fs.readdirSync(scriptDir)) {
    if (!/\.(mjs|js|ps1)$/.test(f)) continue;
    if (!corpus.includes(f)) {
      err(`skills/${d}`, `\`scripts/${f}\` 가 SKILL.md·references 어디에도 없다 — 에이전트가 못 찾는다. 문서에 쓰거나 스크립트를 지워라.`);
    }
  }
}

// ── 7b-2. 게이트 판정 도구가 Codex 규칙서(AGENTS.md)에도 있나 ─────────────
// Codex 로는 **스킬만** 배포된다(에이전트·훅·커맨드 미지원). 그래서 훅이 강제해주는 게 없고
// AGENTS.md 가 유일한 규칙 전달 경로다. 실제로 아트 판정 도구 3종이 추가됐는데 AGENTS.md 는
// 그걸 몰랐다 — Claude 쪽 SKILL.md 만 갱신하고 Codex 규칙서가 뒤처지는 드리프트다(§10).
//
// 대상은 **게이트 판정에 쓰이는 도구**만이다. 모든 스크립트를 AGENTS.md 에 요구하지 않는다
// (그건 요약 문서의 역할이 아니다 — 생성 도구는 §7b 가 SKILL.md 에서 잡는다).
// 판정 도구는 **자동으로 찾는다.** 손으로 관리하는 목록은 샜다 — v0.28~v0.30 에서
// cast-distinct·pixel-contract 가 목록에 안 들어가 AGENTS.md 에 0회로 남았는데
// 검사는 통과했다(REVIEW.md B-16). 이 레포의 판정 도구는 예외 없이
// '측정 불가'(exit 3) 계약을 가지므로 그걸 표식으로 쓴다.
const EXIT3 = /process\.exit\(3\)/;
const scanDirs = [path.join(ROOT, 'scripts')];
for (const d of skillDirs) scanDirs.push(path.join(ROOT, 'skills', d, 'scripts'));
const GATE_TOOLS = [];
for (const dir of scanDirs) {
  if (!exists(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.mjs')) continue;
    if (EXIT3.test(read(path.join(dir, f)))) GATE_TOOLS.push(f);
  }
}
// 하네스 생성기는 스스로 3 을 안 낸다 — 계약은 생성물(run.mjs)이 진다. 그래서 명시한다.
for (const t of ['sim-scaffold.mjs', 'econ-scaffold.mjs']) {
  if (!GATE_TOOLS.includes(t)) GATE_TOOLS.push(t);
}
const agentsMdPath = path.join(ROOT, 'AGENTS.md');
if (exists(agentsMdPath)) {
  const agentsMd = read(agentsMdPath);
  const missingTools = GATE_TOOLS.filter((t) => !agentsMd.includes(t));
  if (missingTools.length) {
    err('AGENTS.md', `게이트 판정 도구가 Codex 규칙서에 없다: ${missingTools.join(', ')} — Codex 는 훅이 없어 AGENTS.md 가 유일한 전달 경로다(ORCHESTRATION.md §10).`);
  }
}

// ── 7c. 라우팅표 소유권 ↔ 에이전트 실제 도달 가능성 ───────────────────────
// `skills:` 는 **선주입**일 뿐이고, 목록에 없는 스킬을 런타임에 부르려면 `tools:` 에 `Skill` 이
// 있어야 한다. 그래서 ORCHESTRATION 라우팅표가 소유자로 지목했는데 선주입도 없고 Skill 도 없으면
// 그 소유권은 문서상으로만 존재한다. 실제로 7건이 그 상태였다(REVIEW.md B-7).
const ALIAS = { meta: 'meta-economy-designer', designer: 'game-designer' };
const orchPath = path.join(ROOT, 'ORCHESTRATION.md');
if (exists(orchPath)) {
  const agentInfo = new Map();
  for (const f of agentFiles) {
    const fm = frontmatter(read(path.join(ROOT, 'agents', f)));
    if (!fm) continue;
    const toolList = String(fm.tools || '').split(',').map((t) => t.trim()).filter(Boolean);
    agentInfo.set(f.replace(/\.md$/, ''), {
      preload: Array.isArray(fm.skills) ? fm.skills : [],
      // tools 를 생략하면 전체 상속이므로 Skill 도 있다
      canInvoke: toolList.length === 0 || toolList.includes('Skill'),
    });
  }
  for (const m of read(orchPath).matchAll(/`([a-z0-9-]+)`\(([^)]+)\)/g)) {
    if (!skillNames.has(m[1])) continue;
    for (const raw of m[2].split('+').map((s) => s.trim())) {
      const info = agentInfo.get(ALIAS[raw] || raw);
      if (!info) continue; // 오케스트레이터 등 에이전트가 아닌 소유자
      if (!info.preload.includes(m[1]) && !info.canInvoke) {
        err('ORCHESTRATION.md', `\`${m[1]}\` 소유자로 \`${ALIAS[raw] || raw}\` 를 적었는데 그 에이전트는 못 쓴다: \`skills:\` 선주입에도 없고 \`tools:\` 에 \`Skill\` 도 없다.`);
      }
    }
  }
}

// ── 8. 미러 드리프트 (plugins/game-dev-team 이 있을 때만) ────────────────
// 루트가 정본, plugins/는 Codex 로컬 마켓플레이스용 미러. sync-plugin.ps1 을 안 돌리고
// 커밋하면 두 설치본이 조용히 갈라진다. PowerShell 없는 CI에서도 잡히도록 여기서 대조한다.
import crypto from 'node:crypto';
const MIRROR = path.join(ROOT, 'plugins', 'game-dev-team');
if (exists(MIRROR)) {
  const CANON_DIRS = ['agents', 'skills', 'hooks', 'commands', 'scripts', '.claude-plugin', '.codex-plugin'];
  const CANON_FILES = ['README.md', 'USAGE.md', 'INSTALL.md', 'ORCHESTRATION.md', 'REVIEW.md', 'AGENTS.md', 'CLAUDE.md', 'package.json', 'package-lock.json'];
  const hashFile = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const treeMap = (base, relDir) => {
    const out = new Map();
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else out.set(path.relative(base, p).split(path.sep).join('/'), hashFile(p));
      }
    };
    const abs = path.join(base, relDir);
    if (fs.existsSync(abs)) walk(abs);
    return out;
  };
  const driftItems = new Set();
  for (const d of CANON_DIRS) {
    const a = treeMap(ROOT, d);
    const b = treeMap(MIRROR, d);
    if (a.size !== b.size) { driftItems.add(d); continue; }
    for (const [k, v] of a) if (b.get(k) !== v) { driftItems.add(d); break; }
  }
  for (const f of CANON_FILES) {
    const a = path.join(ROOT, f), b = path.join(MIRROR, f);
    const ha = exists(a) ? hashFile(a) : null;
    const hb = exists(b) ? hashFile(b) : null;
    if (ha !== hb) driftItems.add(f);
  }
  if (driftItems.size) {
    err('plugins/game-dev-team', `미러 드리프트: ${[...driftItems].join(', ')} — scripts/sync-plugin.ps1 로 재생성해라.`);
  }
}

// ── 9. CI 워크플로의 bash -e 호환성 ──────────────────────────────────────
// GitHub Actions 는 run: 블록을 `bash -e` 로 돈다. 그래서 `cmd; code=$?` 는
// cmd 가 비영점이면 그 줄에서 스텝이 죽고, 바로 다음 줄의 `test $code -eq 3` 은
// 실행조차 안 된다. 이 레포는 "exit 3(측정 불가)을 기대하는" 검사가 여럿이라
// 이 형태를 쓰면 CI 가 통째로 빨개진다 — v0.27.1 에서 실제로 그랬다(REVIEW.md B-13).
// 맨 bash 로 재현하면 통과하므로 사람 눈으로는 안 잡힌다. 그래서 여기서 막는다.
const WF_DIR = path.join(ROOT, '.github', 'workflows');
if (exists(WF_DIR)) {
  for (const wf of fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f))) {
    const rel = `.github/workflows/${wf}`;
    const lines = read(path.join(WF_DIR, wf)).split(/\r?\n/);
    lines.forEach((ln, i) => {
      if (/^\s*#/.test(ln)) return; // 주석 안의 설명은 통과시킨다
      if (/;\s*code=\$\?/.test(ln) || /;\s*(?:rc|status|ec)=\$\?/.test(ln)) {
        err(rel, `${i + 1}행: \`; code=$?\` 는 bash -e 에서 그 줄에서 죽는다 — \`code=0; cmd || code=$?\` 로 써라.`);
      }
    });
  }
}

// ── 10. test/ 의 테스트가 CI 에서 실제로 도는가 ──────────────────────────
// 손으로 나열하는 목록은 샌다. CI 가 테스트 파일명을 나열하는 사이 test/ 에 4개가 더
// 생겼고 **한 번도 안 돌았다**(REVIEW.md B-20). 통과하고 있었으니 아무도 몰랐다.
//
// 처음엔 여기서 "워크플로가 각 파일을 덮는가"를 텍스트로 검사하려 했는데 두 번 연속
// 거짓 통과했다 — 스텝 `name:` 의 글롭, 그리고 `echo "FAIL: test/*.test.mjs"` 의 글롭이
// 커버리지로 잡혔다. "언급된 문자열"과 "파일을 고르는 문자열"은 텍스트로 구분되지 않는다.
// 그래서 목록 자체를 없앴다: `scripts/run-tests.mjs` 가 test/ 를 글롭한다.
// 여기서는 **러너가 존재하고, CI 가 그걸 부르고, 러너가 파일명을 나열하지 않는가**만 본다.
const RUNNER = 'scripts/run-tests.mjs';
const WF_DIR2 = path.join(ROOT, '.github', 'workflows');
if (exists(WF_DIR2)) {
  const runnerPath = path.join(ROOT, RUNNER);
  if (!exists(runnerPath)) {
    err(RUNNER, '테스트 러너가 없다 — CI 가 돌릴 대상을 스스로 찾지 못한다.');
  } else {
    // 러너가 파일명을 박아두면 글롭의 의미가 사라진다.
    const runnerSrc = read(runnerPath);
    const hard = [...runnerSrc.matchAll(/['"`]test\/[A-Za-z0-9._-]+\.test\.[a-z]+['"`]/g)].map((m) => m[0]);
    if (hard.length) {
      err(RUNNER, `러너가 테스트 파일명을 박아두고 있다: ${hard.join(', ')} — test/ 를 읽어서 찾아라.`);
    }

    let callsRunner = false;
    for (const wf of fs.readdirSync(WF_DIR2).filter((f) => /\.ya?ml$/.test(f))) {
      for (const ln of read(path.join(WF_DIR2, wf)).split(/\r?\n/)) {
        const t = ln.trim();
        if (!t || t.startsWith('#')) continue;      // 주석은 실행되지 않는다
        if (/^-?\s*name:/.test(t)) continue;        // 스텝 이름도 실행되지 않는다
        // 정규식 대신 포함 검사 — 이스케이프 한 글자가 날아가면 조용히 못 찾는다(실제로 겪었다).
        if (t.includes(RUNNER) && /(^|\s)node(\s|$)/.test(t)) callsRunner = true;
      }
    }
    if (!callsRunner) {
      err('.github/workflows', `CI 가 \`node ${RUNNER}\` 를 부르지 않는다 — 테스트가 안 돈다.`);
    }

    // 러너가 0개를 찾고 조용히 통과하는 걸 막는다(빈 결과 = 검사기 고장).
    const td = path.join(ROOT, 'test');
    if (exists(td)) {
      const n = fs.readdirSync(td).filter((f) => /\.test\.(mjs|js|py)$/.test(f)).length;
      if (n === 0) err('test/', 'test/ 에 테스트 파일이 하나도 없다 — 러너가 빈 집합을 돌린다.');
    }
  }
}


// ── 결과 ─────────────────────────────────────────────────────────────────
const line = (x) => `  ${x.where}: ${x.msg}`;

if (warns.length) {
  console.log(`\n⚠  경고 ${warns.length}건`);
  warns.forEach((w) => console.log(line(w)));
}
if (errors.length) {
  console.log(`\n✗  오류 ${errors.length}건`);
  errors.forEach((e) => console.log(line(e)));
  console.log(
    `\n검사 실패. 에이전트 ${agentFiles.length} · 스킬 ${skillDirs.length} · 훅 ${hookCount} · 커맨드 ${cmdFiles.length}\n`
  );
  process.exit(1);
}

console.log(
  `\n✓  검사 통과 — 에이전트 ${agentFiles.length} · 스킬 ${skillDirs.length} · 훅 ${hookCount} · 커맨드 ${cmdFiles.length}` +
    (warns.length ? ` (경고 ${warns.length}건)` : '') +
    '\n'
);
