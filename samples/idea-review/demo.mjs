import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runPairs } from './run-pairs.mjs';

const here=fileURLToPath(new URL('.',import.meta.url));
const out=process.argv[2] && path.resolve(process.argv[2]);
if (!out || fs.existsSync(out)) throw Error('아직 없는 출력 폴더를 지정하세요.');
fs.mkdirSync(out,{recursive:true});
fs.copyFileSync(path.join(here,'ideas.json'),path.join(out,'ideas.json'));
runPairs(out,path.join(here,'game.mjs'));
console.log('합성 예제 두 건을 실행했습니다. 사람 기록은 만들지 않았습니다.');
