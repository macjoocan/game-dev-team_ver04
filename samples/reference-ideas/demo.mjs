import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runPairs } from '../idea-review/run-pairs.mjs';
import { prepare, renderPlay } from '../../scripts/reference-play.mjs';
import { render } from '../../scripts/reference-board.mjs';
import { generate, compare } from '../../scripts/reference-ideas.mjs';

const here=fileURLToPath(new URL('.',import.meta.url));
const input=JSON.parse(fs.readFileSync(path.join(here,'brief.json'),'utf8'));
if (!process.argv[2]) throw Error('새 출력 폴더를 지정하세요.');
const out=path.resolve(process.argv[2]);
generate(input,out);
runPairs(out,path.join(here,'../../scripts/route-core.mjs'));
const rules=JSON.parse(fs.readFileSync(path.join(here,'route.json'),'utf8'));
fs.writeFileSync(path.join(out,'play.html'),renderPlay(prepare(input,rules)),{flag:'wx'});
const snapshot=compare(input,out);
const {result}=snapshot;
for (const r of result.rows) {
  if (!r.bot.variant) throw Error(r.bot.reason);
  console.log(result.plan.baseline,r.bot.base.p,r.id,r.bot.variant.p,r.next);
}
fs.writeFileSync(path.join(out,'board.html'),render(input,snapshot),{flag:'wx'});
fs.writeFileSync(path.join(out,'comparison.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
