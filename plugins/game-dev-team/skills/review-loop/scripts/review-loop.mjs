#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const argv=process.argv.slice(2), command=argv[0];
const opt=(n,d=null)=>{const i=argv.indexOf(n);return i>=0?argv[i+1]:d};
const target=path.resolve(opt('--project','.'));
const project=fs.existsSync(target)?fs.realpathSync(target):target, dir=path.join(project,'.review-loop');
const files={config:path.join(dir,'config.json'),items:path.join(dir,'items.json'),reviews:path.join(dir,'reviews.jsonl'),rules:path.join(dir,'rules.json')};
const now=()=>new Date().toISOString();
const readJson=(p,d)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){if(e.code==='ENOENT')return d;throw e}};
const atomic=(p,v)=>{const t=`${p}.tmp-${process.pid}`;fs.writeFileSync(t,JSON.stringify(v,null,2)+'\n');fs.renameSync(t,p)};
const git=()=>{try{return execFileSync('git',['rev-parse','--short','HEAD'],{cwd:project,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{return null}};
function init(){fs.mkdirSync(dir,{recursive:true});if(!fs.existsSync(files.config))atomic(files.config,{schemaVersion:1,title:path.basename(project)+' Review Board'});if(!fs.existsSync(files.items))atomic(files.items,{schemaVersion:1,items:[]});if(!fs.existsSync(files.reviews))fs.writeFileSync(files.reviews,'');if(!fs.existsSync(files.rules))atomic(files.rules,{schemaVersion:1,rules:[]});console.log(`initialized ${dir}`)}
function relativeSafe(p){if(!p)return null;const a=path.resolve(project,p),r=path.relative(project,a);if(r.startsWith('..')||path.isAbsolute(r))throw new Error(`project 밖 경로: ${p}`);return r.split(path.sep).join('/')}
function add(){init();const id=opt('--id'),type=opt('--type'),title=opt('--title');if(!id||!type||!title)throw new Error('add에는 --id --type --title이 필요하다');const db=readJson(files.items,{items:[]});const prior=db.items.filter(x=>x.id===id);const version=Number(opt('--version',Math.max(0,...prior.map(x=>Number(x.version)||0))+1));const key=`${id}@${version}`;if(!Number.isSafeInteger(version)||version<1)throw Error('version은 양의 정수여야 합니다');if(db.items.some(x=>x.key===key))throw new Error(`이미 등록됨: ${key}`);const item={key,id,version,type,title,status:'review',preview:relativeSafe(opt('--preview')),comparePreview:relativeSafe(opt('--compare')),artifact:relativeSafe(opt('--artifact')),qa:relativeSafe(opt('--qa')),harness:opt('--harness','unknown'),commit:git(),createdAt:now()};item.contentHash=contentHash(item.artifact || item.preview);db.items.push(item);atomic(files.items,db);console.log(`added ${key}`)}
/**
 * 산출물의 내용 해시. 파일이면 바이트, 폴더면 **정렬된 상대경로+내용**을 순서대로 넣는다.
 * 경로를 같이 넣어야 파일 이름만 바뀐 것도 잡힌다. 없으면 null(= 측정 불가).
 */
function contentHash(rel){
  if(!rel)return null;
  const abs=path.join(project,relativeSafe(rel));
  let st;try{st=fs.statSync(abs);relativeSafe(fs.realpathSync(abs))}catch(e){if(e.code==='ENOENT')return null;throw e}
  const h=crypto.createHash('sha256');
  if(st.isFile()){h.update(fs.readFileSync(abs));return h.digest('hex')}
  const list=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const q=path.join(d,e.name);if(e.isSymbolicLink())throw Error("검수 폴더에 심볼릭 링크가 있습니다 "+q);if(e.isDirectory())walk(q);else if(e.isFile())list.push(q)}})(abs);
  for(const f of list.sort()){h.update(path.relative(abs,f).split(path.sep).join('/'));h.update('\0');h.update(fs.readFileSync(f));h.update('\0')}
  return h.digest('hex');
}

function writeLocked(fn){
  fs.mkdirSync(dir,{recursive:true});
  const lock=path.join(dir,'write.lock');
  const fd=fs.openSync(lock,'wx');
  try{return fn()}finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
function reviews(){
  if(!fs.existsSync(files.reviews))return [];
  return fs.readFileSync(files.reviews,'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
}
function inspect(db){
  if(!Array.isArray(db.items))throw Error('items.json 형식 오류');
  const versions=new Map();
  for(const x of db.items){
    if(!x.id||!Number.isSafeInteger(x.version)||x.version<1||x.key!==x.id+'@'+x.version)throw Error('검수 키 오류 '+x.key);
    versions.set(x.id,Math.max(versions.get(x.id)||0,x.version));
  }
  return db.items.map(x=>{
    const currentHash=contentHash(x.artifact || x.preview);
    const integrity=!currentHash?'missing':!x.contentHash?'unverified':currentHash===x.contentHash?'same':'changed';
    const latest=x.version===versions.get(x.id);
    return {...x,latest,currentHash,integrity,contentMissing:!currentHash,recordedStatus:x.status,
      status:x.status==='approved'&&integrity!=='same'?'review':x.status};
  });
}
function reconcile(){
  const db=readJson(files.items,null);
  if(!db)throw Error('검수 원장이 없습니다');
  const events=[],rows=inspect(db);
  for(const [i,x] of rows.entries()){
    if(x.recordedStatus!=='approved'||x.integrity!=='changed')continue;
    const item=db.items[i];
    item.invalidatedAt=now();
    item.status='review';
    events.push({id:crypto.randomUUID(),itemKey:x.key,decision:'invalidated',previousStatus:x.recordedStatus,
      previousHash:x.contentHash,currentHash:x.currentHash,comment:'승인 이후 원본 변경',reviewer:'system',createdAt:item.invalidatedAt});
  }
  if(events.length){
    fs.appendFileSync(files.reviews,events.map(e=>JSON.stringify(e)+'\n').join(''));
    atomic(files.items,db);
  }
  console.log('승인 무효화 '+events.length+'건');
}
function summary(verify=false){
  const board=state(),all=board.items,latest=all.filter(i=>i.latest);
  const rows=argv.includes('--history')?all:latest;
  const count=kind=>rows.filter(x=>x.integrity===kind).length;
  const stats={total:all.length,latest:latest.length,checked:rows.length,missing:count('missing'),
    changed:count('changed'),unverified:count('unverified'),revise:rows.filter(x=>x.status==='revise').length};
  if(argv.includes('--json'))console.log(JSON.stringify({...board,items:rows,stats},null,2));
  else{
    console.log('# Review Loop · '+path.basename(project));
    for(const x of rows){
      const r=board.reviews.findLast(r=>r.itemKey===x.key&&r.reviewer!=='system');
      console.log('- '+x.key+' '+x.status+' ['+x.integrity+'] '+(x.artifact||x.preview||'경로 없음')+(r?' · '+r.decision+' '+(r.comment||r.tags?.join(', ')||''):''));
    }
    for(const rule of board.rules.filter(r=>r.status==='active'))console.log('규칙 '+rule.text);
    console.log(JSON.stringify(stats));
  }
  if(verify)process.exitCode=stats.changed?1:(!rows.length||stats.missing||stats.unverified)?3:0;
}
const mime=p=>({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.json':'application/json','.glb':'model/gltf-binary','.blend':'application/octet-stream'}[path.extname(p).toLowerCase()]||'application/octet-stream');
const send=(res,code,body,type='application/json; charset=utf-8')=>{res.writeHead(code,{'content-type':type,'cache-control':'no-store'});res.end(typeof body==='string'?body:JSON.stringify(body))};
const body=req=>new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>1e6)req.destroy()});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'))}catch(e){reject(e)}})});
function state(){return{config:readJson(files.config,{}),items:inspect(readJson(files.items,{items:[]})),reviews:reviews(),rules:readJson(files.rules,{rules:[]}).rules}}
async function api(req,res){
  const u=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&u.pathname==='/api/state')return send(res,200,state());
  if(req.method==='GET'&&u.pathname==='/vendor/model-viewer.min.js'){
    const viewer = new URL('./vendor/model-viewer.min.js', import.meta.url);
    try {
      const bytes = await fs.promises.readFile(viewer);
      res.writeHead(200, {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'max-age=86400'});
      return res.end(bytes);
    } catch (error) {
      if (error.code === 'ENOENT') return send(res, 404, {error: 'model-viewer not installed'});
      throw error;
    }
  }
  if(req.method==='GET'&&u.pathname==='/file'){
    try{const rel=relativeSafe(u.searchParams.get('path')),p=path.join(project,rel);relativeSafe(fs.realpathSync(p));if(!fs.statSync(p).isFile())throw 0;res.writeHead(200,{'content-type':mime(p)});return fs.createReadStream(p).pipe(res)}catch{return send(res,404,{error:'file not found'})}
  }
  if(req.method==='POST'&&u.pathname==='/api/review'){
    const b=await body(req),decisions=new Set(['approve','revise','reject']);if(!b.itemKey||!decisions.has(b.decision))return send(res,400,{error:'itemKey/decision invalid'});
    return writeLocked(()=>{
    const db=readJson(files.items,{items:[]}),item=db.items.find(x=>x.key===b.itemKey);if(!item)return send(res,404,{error:'item not found'});
    const current=inspect({items:db.items.filter(x=>x.id===item.id)}).find(x=>x.key===item.key);
    if(!current.latest || !current.currentHash || current.currentHash!==b.currentHash)
      return send(res,409,{error:'최신 버전과 원본을 다시 확인하세요.'});
    const scores={};
    for(const k of ['style','identity','readability','motion']){
      if(b.scores?.[k]==null||b.scores[k]==='')continue;
      const score=Number(b.scores[k]);
      if(!Number.isInteger(score)||score<1||score>5)return send(res,400,{error:'점수 범위는 1~5입니다.'});
      scores[k]=score;
    }
    const review={id:`review-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,itemKey:b.itemKey,contentHash:current.currentHash,decision:b.decision,scores,tags:Array.isArray(b.tags)?b.tags.slice(0,12):[],comment:String(b.comment||'').slice(0,2000),ruleCandidate:String(b.ruleCandidate||'').slice(0,500),reviewer:'human',createdAt:now()};
    fs.appendFileSync(files.reviews,JSON.stringify(review)+'\n');item.status=b.decision==='approve'?'approved':b.decision==='reject'?'rejected':'revise';item.contentHash=current.currentHash;delete item.contentMissing;delete item.invalidatedAt;atomic(files.items,db);return send(res,200,review);
    });
  }
  if(req.method==='POST'&&u.pathname==='/api/rule'){
    const b=await body(req);if(!b.text||!b.sourceReviewId)return send(res,400,{error:'text/sourceReviewId required'});return writeLocked(()=>{if(!reviews().some(r=>r.id===b.sourceReviewId&&r.reviewer==='human'))return send(res,400,{error:'사람 검수 근거 없음'});const db=readJson(files.rules,{rules:[]});const rule={id:`rule-${Date.now()}`,text:String(b.text).slice(0,500),sourceReviewId:b.sourceReviewId,status:'active',approvedBy:'human',createdAt:now()};db.rules.push(rule);atomic(files.rules,db);return send(res,200,rule);});
  }
  send(res,404,{error:'not found'});
}
const html=String.raw`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Review Loop</title><style>
:root{color-scheme:dark;--bg:#0c111b;--panel:#151d2b;--line:#29364c;--text:#eaf0fa;--muted:#91a0b8;--accent:#5dc2ff;--ok:#48d597;--warn:#ffb84d;--bad:#ff667a}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 10% 0,#17243b,var(--bg) 40%);font:14px system-ui;color:var(--text)}header{position:sticky;top:0;z-index:3;padding:18px 24px;background:#0c111be8;border-bottom:1px solid var(--line);backdrop-filter:blur(12px)}h1{margin:0 0 10px;font-size:22px}.filters{display:flex;gap:8px;flex-wrap:wrap}button,select,input,textarea{font:inherit;color:inherit;background:#111827;border:1px solid var(--line);border-radius:8px;padding:8px}button{cursor:pointer}.filters button.active{border-color:var(--accent);color:var(--accent)}main{padding:22px;display:grid;grid-template-columns:repeat(auto-fill,minmax(560px,1fr));gap:18px}.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:hidden}.head{padding:14px;display:flex;justify-content:space-between;gap:10px}.meta,.latest{color:var(--muted);font-size:12px}.status{font-weight:700}.approved{color:var(--ok)}.revise{color:var(--warn)}.rejected{color:var(--bad)}.media{height:460px;background:linear-gradient(45deg,#101622 25%,#172031 25%,#172031 50%,#101622 50%,#101622 75%,#172031 75%);background-size:24px 24px;display:flex;align-items:center;justify-content:center;gap:8px}.media img,.media video{max-width:100%;max-height:100%;image-rendering:auto}.mv{width:100%;height:100%;display:flex;flex-direction:column}.mv model-viewer{flex:1;width:100%;min-height:0;background:#1b2332}.mvbar{display:flex;gap:8px;align-items:center;padding:6px 8px;background:#0f1522}.mvbar select,.mvbar button{padding:4px 8px}.mvhint{color:var(--muted);font-size:12px}.media.compare>.mv{max-width:49%}.media:has(.mv){height:560px}.media a{display:flex;max-width:100%;max-height:100%;height:100%;align-items:center;justify-content:center;cursor:zoom-in}.media.compare>a{max-width:49%}.media.compare>*{max-width:49%}.empty{color:var(--muted)}form{padding:14px;display:grid;gap:10px;border-top:1px solid var(--line)}.scores{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.scores label{display:flex;justify-content:space-between;align-items:center;color:var(--muted)}textarea{min-height:64px;resize:vertical}.actions{display:flex;gap:8px}.actions button{flex:1}.approve{border-color:var(--ok)}.reviseBtn{border-color:var(--warn)}.reject{border-color:var(--bad)}a{color:var(--accent)}#stats{color:var(--muted)}</style></head><body><header><h1 id="title">Review Loop</h1><div class="filters"><button data-filter="all" class="active">전체</button><button data-filter="2d">2D</button><button data-filter="3d">3D</button><button data-filter="other">기타</button><span id="stats"></span></div></header><main id="cards"></main><script type="module" src="/vendor/model-viewer.min.js"></script><script>
function wireViewers(){document.querySelectorAll('.mv').forEach(box=>{const mv=box.querySelector('model-viewer'),sel=box.querySelector('.mvanim'),btn=box.querySelector('.mvplay');if(!mv||box.dataset.wired)return;box.dataset.wired=1;mv.addEventListener('load',()=>{const names=(mv.availableAnimations||[]).filter(n=>!/baselayer/i.test(n));sel.innerHTML=names.map(n=>'<option>'+esc(n)+'</option>').join('');const first=names.find(n=>/idle/i.test(n))||names[0];if(first){sel.value=first;mv.animationName=first;mv.play()}});sel.addEventListener('change',()=>{mv.animationName=sel.value;mv.play();btn.textContent='일시정지'});btn.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(mv.paused){mv.play();btn.textContent='일시정지'}else{mv.pause();btn.textContent='재생'}})})}
let S,filter='all';const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const kind=t=>/model|3d|blend|glb/i.test(t)?'3d':/sprite|image|ui|icon|vfx|2d/i.test(t)?'2d':'other';const file=p=>'/file?path='+encodeURIComponent(p);function media(i){let a=[];for(const p of [i.comparePreview,i.preview].filter(Boolean)){if(/\.(glb|gltf)$/i.test(p))a.push('<div class="mv"><model-viewer src="'+file(p)+'" camera-controls autoplay shadow-intensity="0.6" exposure="1.1" interaction-prompt="none" camera-orbit="25deg 78deg auto"></model-viewer><div class="mvbar"><select class="mvanim" title="동작"></select><button type="button" class="mvplay">일시정지</button><span class="mvhint">끌어서 돌리기 · 휠로 확대</span></div></div>');else if(/\.(mp4|webm)$/i.test(p))a.push('<video controls loop muted src="'+file(p)+'"></video>');else a.push('<a href="'+file(p)+'" target="_blank" title="크게 보기"><img src="'+file(p)+'"></a>')}return a.length?'<div class="media '+(a.length>1?'compare':'')+'">'+a.join('')+'</div>':'<div class="media empty">프리뷰 없음</div>'}function render(){document.querySelector('#title').textContent=S.config.title||'Review Loop';const latest=S.items.filter(i=>i.latest),items=latest.filter(i=>filter==='all'||kind(i.type)===filter);document.querySelector('#stats').textContent='검토 '+latest.filter(i=>i.status==='review'||i.status==='revise').length+' · 승인 '+latest.filter(i=>i.status==='approved').length;document.querySelector('#cards').innerHTML=items.map(i=>{const rs=S.reviews.filter(r=>r.itemKey===i.key),r=rs.at(-1);return '<article class="card"><div class="head"><div><b>'+esc(i.title)+'</b><div class="meta">'+esc(i.key)+' · '+esc(i.type)+' · '+esc(i.harness)+' · '+esc(i.integrity)+'</div></div><span class="status '+i.status+'">'+esc(i.status)+'</span></div>'+media(i)+'<form data-key="'+esc(i.key)+'"><div class="scores">'+['style','identity','readability','motion'].map(k=>'<label>'+k+'<select name="'+k+'"><option value="">미평가</option>'+[1,2,3,4,5].map(n=>'<option>'+n+'</option>').join('')+'</select></label>').join('')+'</div><input name="tags" placeholder="태그: 얼굴, 실루엣, 타이밍"><textarea name="comment" placeholder="수정 의견"></textarea><input name="rule" placeholder="반복되면 규칙 후보로 남길 문장"><div class="actions"><button class="approve" data-d="approve" '+(i.currentHash?'':'disabled')+'>승인</button><button class="reviseBtn" data-d="revise">수정</button><button class="reject" data-d="reject">폐기</button></div>'+(i.artifact?'<a href="'+file(i.artifact)+'">산출물 열기</a>':'')+(r?'<div class="latest">최근: '+esc(r.decision)+' · '+esc(r.comment||r.tags?.join(', '))+'</div>':'')+'</form></article>'}).join('')||'<p>등록된 항목이 없습니다.</p>';wireViewers();document.querySelectorAll('form').forEach(f=>f.addEventListener('click',async e=>{const d=e.target.dataset.d;if(!d)return;e.preventDefault();const q=n=>f.elements[n].value;const response=await fetch('/api/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({itemKey:f.dataset.key,currentHash:S.items.find(i=>i.key===f.dataset.key).currentHash,decision:d,scores:{style:q('style'),identity:q('identity'),readability:q('readability'),motion:q('motion')},tags:q('tags').split(',').map(x=>x.trim()).filter(Boolean),comment:q('comment'),ruleCandidate:q('rule')})});if(!response.ok)alert((await response.json()).error);else await load()}))}async function load(){S=await(await fetch('/api/state')).json();render()}document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));render()});load();</script></body></html>`;
function serve(){const port=Number(opt('--port','4177')),host=opt('--host','127.0.0.1');const server=http.createServer((req,res)=>{if(req.url==='/'&&req.method==='GET')return send(res,200,html,'text/html; charset=utf-8');api(req,res).catch(e=>send(res,500,{error:e.message}))}).listen(port,host,()=>console.log(`Review Loop: http://${host}:${server.address().port}\nproject: ${project}`))}
if(!command||['-h','--help','help'].includes(command)){console.log('usage: review-loop.mjs <init|add|summary|verify|reconcile|serve> --project <path> [--history] [--json]');process.exit(command?0:2)}
try{if(command==='init')writeLocked(init);else if(command==='add')writeLocked(add);else if(command==='reconcile')writeLocked(reconcile);else if(command==='summary')summary();else if(command==='verify')summary(true);else if(command==='serve')serve();else throw new Error(`unknown command: ${command}`)}catch(e){console.error(e.message);process.exit(['summary','verify','reconcile'].includes(command)?3:1)}
