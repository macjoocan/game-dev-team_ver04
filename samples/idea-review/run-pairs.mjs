// Use the same balance runner for both examples. Only run trusted, bundled examples.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../',import.meta.url));
export function runPairs(out, game) {
  const plan = JSON.parse(fs.readFileSync(path.join(out,'ideas.json'),'utf8'));
  if (plan.synthetic !== true) throw Error('합성 예제만 실행할 수 있습니다.');
  const call = (...args) => execFileSync(process.execPath,args,{cwd:out,encoding:'utf8'});
  call(path.join(root,'skills/balance-sim/scripts/sim-scaffold.mjs'),'--out','sim');
  fs.copyFileSync(game,path.join(out,'sim/game.mjs'));

  const {seed,runs,policy,winRate} = plan.balance;
  fs.writeFileSync(path.join(out,'sim/targets.mjs'),'export const TARGETS = '+JSON.stringify({winRate})+';\n');
  for (const c of plan.alternatives) {
    if (!/^[a-z][a-z0-9_-]*$/.test(c.id)) throw Error('예제 ID 오류');
    const run = spawnSync(process.execPath,['sim/run.mjs','--seed',String(seed),'--runs',String(runs),'--policy',policy,'--ab',c.ab,'--out',c.id],{cwd:out,encoding:'utf8'});
    if (![0,1,3].includes(run.status) || !fs.existsSync(path.join(out,c.id,'results.json'))) {
      throw Error(run.error?.message || run.stderr || run.stdout || '시뮬레이션 결과가 없습니다.');
    }
    const result = run.stdout;
    fs.writeFileSync(path.join(out,c.id,'stdout.txt'),result);
  }
}
