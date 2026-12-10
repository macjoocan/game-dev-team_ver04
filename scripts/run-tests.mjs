#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const motionDir = 'skills/asset-3d-pipeline/tests';
const usage = 'node scripts/run-tests.mjs [--list] [--node | --python | --motion] [--require-all] [--report 결과.json]';
let flags;
try {
  ({ values: flags } = parseArgs({ options: {
    list: {type:'boolean'}, node: {type:'boolean'}, python: {type:'boolean'}, motion: {type:'boolean'},
    'require-all': {type:'boolean'}, report: {type:'string'}, help: {type:'boolean',short:'h'},
  }}));
  if ([flags.node, flags.python, flags.motion].filter(Boolean).length > 1) throw Error('대상을 하나만 선택하세요.');
} catch (error) { console.error(error.message, usage); process.exit(2); }
if (flags.help) { console.log(usage); process.exit(0); }

const jobs = [];
if (flags.motion) {
  jobs.push({id:'three-grip', type:'node', files:[motionDir+'/weapon-attachment.test.mjs']},
            {id:'blender-contact', type:'python', files:[motionDir+'/rig-contact.py']});
} else {
  let files;
  try { files = fs.readdirSync(path.join(root, 'test')).sort().map(name => 'test/'+name); }
  catch { console.error('테스트 디렉터리를 읽을 수 없습니다.'); process.exit(3); }
  const nodeFiles = files.filter(name => /\.test\.(mjs|js)$/.test(name));
  if (!flags.python && nodeFiles.length) jobs.push({id:'node',type:'node',files:nodeFiles});
  if (!flags.node) for (const file of files.filter(name => name.endsWith('.test.py'))) {
    jobs.push({id:file,type:'python',files:[file]});
  }
}
if (!jobs.length) { console.error('실행할 테스트를 찾지 못했습니다.'); process.exit(3); }
if (flags.list) { console.log(jobs.flatMap(job => job.files).join('\n')); process.exit(0); }
const pyCandidates = process.env.PYTHON_BIN ? [process.env.PYTHON_BIN] : ['python3','python'];
const python = jobs.some(job => job.type==='python') && pyCandidates.find(exe =>
  spawnSync(exe, ['--version'], {stdio:'ignore'}).status === 0);
const readCount = (log, regex) => Number(regex.exec(log)?.[1] ?? 0);
async function run(job) {
  const absent = reason => ({...job,status:'unavailable',reason,passed:0,failed:0,skipped:0});
  if (job.files.some(file => !fs.existsSync(path.join(root,file)))) return absent('검사 파일 누락');
  if (job.id === 'three-grip') {
    try { createRequire(import.meta.url).resolve('three'); }
    catch { return absent('Three.js 누락. 플러그인 루트에서 npm ci를 실행하세요.'); }
  }
  const node = job.type==='node', exe = node ? process.execPath : python;
  if (!exe) return absent('Python 실행 파일 누락');
  const args = node ? ['--test','--test-reporter=tap',...job.files] : job.files;
  console.log('\n'+job.id+' · '+job.files.length+'개 파일');
  const env={...process.env,PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'};
  // This subprocess is a separate top-level run, including when a caller is itself a Node test.
  if(node)delete env.NODE_TEST_CONTEXT;
  const child = spawn(exe, args, {cwd:root, stdio:['ignore','pipe','pipe'],
    env});
  const tails=['',''];
  for(const [i,stream] of [child.stdout,child.stderr].entries()){
    stream.setEncoding('utf8');stream.on('data',chunk=>{
      (i?process.stderr:process.stdout).write(chunk);
      tails[i]=(tails[i]+chunk).slice(-131072);
    });
  }
  let error;
  child.on('error',e=>{error=e;});
  const statusCode=await new Promise(resolve=>child.once('close',resolve));
  const log=tails.join('\n'), r={status:statusCode,error};
  const dep=/ModuleNotFoundError: No module named '(numpy|scipy|PIL|requests|bpy)'/.exec(log);
  if(!node && r.status!==0 && dep && !/^Ran \d+ tests? in /m.test(log))return absent('Python 패키지 누락 '+dep[1]);
  const skipped = node ? readCount(log,/^# skipped (\d+)\s*$/m)+readCount(log,/^# todo (\d+)\s*$/m) : readCount(log,/skipped=(\d+)/);
  if (!node && r.status===77) return {...job,status:'skipped',reason:log.split(/\r?\n/).find(s=>s.startsWith('SKIP:')) || '선택 환경 없음',passed:0,failed:0,skipped,exit:77};
  const failed = node ? readCount(log,/^# fail (\d+)$/m) :
    readCount(log,/failures=(\d+)/)+readCount(log,/errors=(\d+)/);
  const passed = node ? readCount(log,/^# pass (\d+)$/m) :
    Math.max(0,readCount(log,/^Ran (\d+) tests? in /m)-skipped-failed);
  let status='passed';
  if(r.status!==0)status='failed';
  else if(!passed && !skipped)status='unavailable';
  else if(skipped)status=passed?'partial':'skipped';
  return {...job,status,passed,failed,skipped,exit:r.status, ...(r.error ? {reason:r.error.message} :
    status==='unavailable' ? {reason:'실행한 사례 수를 확인할 수 없습니다.'} : {}),
    ...(log.match(/^Blender [\d.]+/m)?{runtime:log.match(/^Blender [\d.]+/m)[0]}:{})};
}
const results = [];
for(const job of jobs) results.push(await run(job));
const total = key => results.reduce((n,r)=>n+r[key],0);
const summary = '실행 통과 '+total('passed')+'사례 · 실패 '+total('failed')+'사례 · 건너뛴 사례 '+total('skipped')+
  ' · 미실행 포함 검사 묶음 '+results.filter(r=>r.skipped>0 || ['unavailable','skipped'].includes(r.status)).length+
  ' · 실패한 검사 묶음 '+results.filter(r=>r.status==='failed').length;
console.log('\n'+summary);
for (const r of results) console.log(r.id+'  '+r.status+'  '+(r.reason || ''));
const revision = spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout?.trim() || null;
const exit = results.some(r=>r.status==='failed') ? 1 : results.some(r=>r.status==='unavailable' ||
  ((flags.motion || flags['require-all']) && ['partial','skipped'].includes(r.status))) ? 3 : 0;
if (flags.report) {
  const out = path.resolve(flags.report);
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,JSON.stringify({revision,node:process.version,python:python||null,exit,results,summary},null,2)+'\n');
}
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+summary+'\n\n'+
  results.map(r=>'- '+r.id+' — '+r.status+(r.reason?' ('+r.reason+')':'')).join('\n')+'\n');
process.exitCode=exit;
