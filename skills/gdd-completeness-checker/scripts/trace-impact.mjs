#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs,isDeepStrictEqual} from 'node:util';

const usage='node trace-impact.mjs <영향표.json> --before <이전 설정.json> [--after 변경안.json] [--trace trace.json] [--out 결과.json]';
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function at(doc,pointer){
  if(typeof pointer!=='string'||!pointer.startsWith('/')||/~(?![01])/.test(pointer)) throw Error('JSON Pointer 형식을 확인하세요.');
  let value=doc;
  for(const raw of pointer.slice(1).split('/')){
    const key=raw.replaceAll('~1','/').replaceAll('~0','~');
    if(value===null||typeof value!=='object'||!Object.hasOwn(value,key)) throw Error('설정 항목 누락 '+pointer);
    value=value[key];
  }
  return value;
}
function ruleValue(doc,rule){
  if(rule.pointer!==undefined)return at(doc,rule.pointer);
  const matches=doc.requirements?.filter(r=>r.id===rule.requirementId);
  if(matches?.length!==1 || ![matches[0].rule,matches[0].acceptance].every(v=>typeof v==='string' && v.trim()))
    throw Error('정본 요구사항이 누락되었거나 중복되었습니다. '+rule.requirementId);
  return {rule:matches[0].rule,acceptance:matches[0].acceptance};
}
function inspect(mapPath,flags){
  const map=read(mapPath),base=path.dirname(path.resolve(mapPath));
  if(!map.source||!Array.isArray(map.rules)||!map.rules.length)throw Error('정본과 추적할 규칙이 필요합니다.');
  const old=read(flags.before),current=read(flags.after??path.resolve(base,map.source));
  const trace=flags.trace?read(flags.trace):null;
  if(trace && (!Array.isArray(trace.requirements)||!Array.isArray(trace.cases)))throw Error('trace의 requirements와 cases를 확인하세요.');
  const gaps=[],changes=[],ids=new Set();
  for(const r of map.rules){
    if(!r.requirementId||ids.has(r.requirementId)||!Array.isArray(r.targets)||!r.targets.length)throw Error('규칙 ID 중복 또는 연결 대상 누락');
    ids.add(r.requirementId);
    let before,after;
    try{before=ruleValue(old,r);after=ruleValue(current,r);}catch(e){gaps.push(r.requirementId+' · '+e.message);continue;}
    if(isDeepStrictEqual(before,after))continue;
    const targets=[];
    for(const t of r.targets){
      if(!t.area||!t.path||!t.check)throw Error('대상 분야·파일·확인할 내용이 필요합니다.');
      const target=path.resolve(base,t.path);
      const exists=fs.statSync(target,{throwIfNoEntry:false})?.isFile()??false;
      const linked=exists && (!t.contains || fs.readFileSync(target,'utf8').includes(t.contains));
      if(!linked)gaps.push(r.requirementId+' · '+t.area+' · '+(exists?'코드 표식 누락 ':'파일 누락 ')+t.path);
      targets.push({area:t.area,path:t.path,check:t.check,linked});
    }
    const qaCases=trace?trace.cases.filter(c=>c.requirementId===r.requirementId).map(c=>c.id):[];
    if(trace && (!trace.requirements.some(req=>req.id===r.requirementId)||!qaCases.length))gaps.push(r.requirementId+' · trace 요구사항 또는 QA 사례 누락');
    changes.push({requirementId:r.requirementId,...(r.pointer===undefined?{sourceKind:'gdd-trace'}:{pointer:r.pointer}),before,after,targets,qaCases});
  }
  return {status:gaps.length?'incomplete':changes.length?'review_required':'unchanged',source:map.source,tracked:ids.size,changes,gaps};
}
let output;
try{
  const {values,positionals}=parseArgs({allowPositionals:true,options:{before:{type:'string'},after:{type:'string'},
    trace:{type:'string'},out:{type:'string'},help:{type:'boolean',short:'h'}}});
  if(values.help){console.log(usage);process.exit(0);}
  output=values.out;
  if(positionals.length!==1||!values.before)throw Error(usage);
  const r=inspect(positionals[0],values);
  finish(r,r.status==='unchanged'?0:3);
}catch(e){finish({status:'incomplete',changes:[],gaps:[e.message]},3);}
function finish(report,code){
  const body=JSON.stringify(report,null,2)+'\n';
  if(output){
    try{fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});fs.writeFileSync(output,body);}
    catch(e){console.error('결과 저장 실패 '+e.message);process.exitCode=3;return;}
  }
  process.stdout.write(body);process.exitCode=code;
}
