#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const labels={
  launch:'실행',firstPlay:'첫 플레이',win:'승리',loss:'실패',restart:'재시작',smallScreen:'최소 화면',
  install:'신규 설치',save:'저장과 복원',background:'백그라운드 복귀',update:'이전 배포본 데이터 유지',
  rollback:'배포 중지 또는 수정 빌드 대응',production:'추가 콘텐츠 제작 기록',
  harmony:'캐릭터·배경·UI·효과의 조화',reference:'기준 자료와 실제 화면의 차이',
  timing:'동작과 피드백 타이밍',feel:'조작감과 첫 플레이의 이해도'
};
const human=['harmony','reference','timing','feel'];
const text=x=>typeof x==='string'&&x.trim().length>0;
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));

export function assess(file,feedback){
  const dir=fs.realpathSync(path.dirname(file)),data=read(file);
  if(data.version!==1||!['prototype','release'].includes(data.scope)||!text(data.platform)||
     !/^[0-9a-f]{64}$/.test(data.build)||!['save','update','background'].every(k=>typeof data.capabilities?.[k]==='boolean'))
    throw Error('빌드 해시, 대상 플랫폼, 범위 또는 지원 기능을 확인하세요');
  function evidence(e){
    if(!text(e?.file)||!e.sha256)return null;
    const name=path.resolve(dir,e.file);
    if(!fs.existsSync(name))return null;
    const real=fs.realpathSync(name);
    if(!real.startsWith(dir+path.sep)||!fs.statSync(real).isFile())return null;
    const bytes=fs.readFileSync(real);
    return bytes.length&&digest(bytes)===e.sha256?bytes:null;
  }
  const rows=[];
  function add(key,valid,result,detail=''){
    rows.push({key,label:labels[key],result:valid&&['pass','fail'].includes(result)?result:'unknown',detail});
  }
  const required=['launch','firstPlay','win','loss','restart','smallScreen'];
  if(data.scope==='release')required.push('install','rollback');
  for(const key of ['save','background','update'])if(data.capabilities[key])required.push(key);
  for(const key of required){
    const e=data.checks?.[key];
    add(key,evidence(e),e?.result,e?.file||'근거 없음');
  }
  const production=data.production;
  if(data.scope==='release'||production){
    add('production',evidence(production)&&text(production.item)&&Number.isFinite(production.minutes)&&production.minutes>0&&
      Number.isInteger(production.newCodeLines)&&production.newCodeLines>=0&&Array.isArray(production.manualSteps)&&
      production.manualSteps.every(text),'pass',production?.item||'추가 레벨·적·퍼즐 제작 기록 없음');
  }
  const captures=data.captures??[];
  const visible=captures.length>0&&captures.every(evidence);
  const signature=digest(fs.readFileSync(file));
  const signed=feedback?.signature===signature&&text(feedback.reviewer);
  for(const key of human){
    const vote=feedback?.ratings?.[key];
    add(key,signed&&visible&&text(vote?.note)&&(key!=='reference'||evidence(data.reference)),vote?.result,vote?.note||'사람 검수 대기');
  }
  const exit=rows.some(r=>r.result==='fail')?1:rows.some(r=>r.result==='unknown')?3:0;
  return {build:data.build,signature,platform:data.platform,scope:data.scope,rows,exit};
}

function render(file,report){
  const data=read(file);
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const url=e=>e&&typeof e.file==='string'&&!/^(?:[a-z]+:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(e.file)?
    e.file.split('/').map(encodeURIComponent).join('/'):'';
  const cards=(data.captures||[]).map(e=>{
    const src=url(e);
    if(!src)return '';
    const tag=/\.(webm|mp4)$/i.test(src)?'<video controls src="'+src+'"></video>':'<img loading="lazy" src="'+src+'">';
    return '<figure>'+tag+'<figcaption>'+esc(e.file)+'</figcaption></figure>';
  }).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>게임 완성도 검수</title><style>body{max-width:1280px;margin:auto;padding:24px;font:16px/1.6 system-ui;background:#101727;color:#edf3ff}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:16px}figure{margin:0;background:#19263b;padding:14px}img,video{width:100%;max-height:680px;object-fit:contain}a,.pass{color:#6de7c6}.unknown{color:#ffd47e}.fail{color:#ff9292}input,select,button{padding:10px;margin:5px;border-radius:6px}label{display:block}input{width:min(70%,460px)}</style>
<h1>게임 완성도 검수</h1><p>${esc(report.platform)} · ${report.scope} · ${report.build.slice(0,12)}</p>
<p>현재 범위의 기록을 확인합니다. 기기 배포와 재미 승인은 별도로 확인하세요.</p>
${report.rows.map(r=>'<div class="'+r.result+'">'+r.label+' · '+r.result+' · '+esc(r.detail)+'</div>').join('')}
<p><a href="${url(data.reference)}" target="_blank" rel="noopener">기준 자료 열기</a></p><section>${cards}</section>
<h2>플레이 후 평가</h2><form><label>검수자 <input name="reviewer" required></label>
${human.map(k=>'<label>'+labels[k]+' <select name="'+k+'" required><option value="">미확인</option><option value="pass">충족</option><option value="fail">수정 필요</option></select><input name="'+k+'Note" placeholder="관찰한 장면과 근거" required></label>').join('')}
<button>검수 의견 저장</button></form><script>
document.querySelector('form').onsubmit=e=>{
  e.preventDefault();
  const form=new FormData(e.target),ratings={};
  for(const k of ${JSON.stringify(human)})ratings[k]={result:form.get(k),note:form.get(k+'Note')};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({signature:'${report.signature}',reviewer:form.get('reviewer'),ratings},null,2)],{type:'application/json'}));
  a.download='feedback.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
</script>`;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const {values:v,positionals:[file]}=parseArgs({allowPositionals:true,options:{feedback:{type:'string'},html:{type:'boolean'}}});
    const report=assess(file,v.feedback?read(v.feedback):null);
    if(v.html)fs.writeFileSync(path.join(path.dirname(file),'review.html'),render(file,report));
    console.log(JSON.stringify(report,null,2));process.exitCode=report.exit;
  }catch(e){console.error(e.message);process.exitCode=3}
}
