// User-owned registry. No credentials, remote services, or copies of project ledgers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const max=2*1024*1024;
const need=(state,message)=>{ if(!state)throw Error(message); };
const key=x=>typeof x==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(x);
const secret=/(?:\b(?:password|token|secret|api[_ -]?key|authorization)\s*[:=]|\bbearer\s+|gh[pousr]_|sk-[a-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.+-]+@[\w.-]+\.\w+)/i;
export const safeText=x=>typeof x==='string' && !!x.trim() && x.length<=320 && !secret.test(x) && !/[\x00-\x1f]/.test(x);
const inside=(root,dir)=>{
  const rel=path.relative(root,dir);
  return !rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel));
};
function home(root){
  const dir=path.resolve(process.env.GDT_PERSONAL_HOME||path.join(os.homedir(),'.game-dev-team','personal'));
  need(!inside(root,dir),'개인 저장소는 프로젝트 밖에 두세요.');
  for(let p=dir;;p=path.dirname(p)){
    try{need(!fs.lstatSync(p).isSymbolicLink(),'개인 저장소 연결 경로는 지원하지 않습니다.');}
    catch(e){if(e.code!=='ENOENT')throw e;}
    if(path.dirname(p)===p)break;
  }
  return dir;
}
function check(db,dir){
  need(db?.version===1&&Number.isSafeInteger(db.revision)&&db.revision>=0&&Array.isArray(db.projects)&&Array.isArray(db.votes),'개인 기록을 읽을 수 없습니다.');
  const names=new Set(),roots=new Set(),ids=new Set();
  for(const p of db.projects){
    need(key(p.name)&&key(p.group)&&path.isAbsolute(p.root)&&!inside(p.root,dir)&&
      !names.has(p.name)&&!roots.has(p.root),'프로젝트 연결 정보를 확인하세요.');
    names.add(p.name);roots.add(p.root);
  }
  for(const v of db.votes){
    const id=JSON.stringify([v.project,v.id]);
    need(names.has(v.project)&&key(v.id)&&!ids.has(id)&&['prefer','avoid'].includes(v.vote)&&
      ['project','group'].includes(v.scope)&&[v.topic,v.choice,v.reason,v.source,v.at].every(safeText),'취향 기록을 확인하세요.');
    ids.add(id);
  }
  return db;
}
export function readProfile(root){
  const dir=home(root),file=path.join(dir,'profile.json');
  let stat;
  try{stat=fs.lstatSync(file);}catch(e){
    if(e.code==='ENOENT')return {version:1,revision:0,projects:[],votes:[]};
    throw e;
  }
  need(stat.isFile()&&stat.size<=max,'개인 기록의 형식이나 크기를 확인하세요.');
  return check(JSON.parse(fs.readFileSync(file,'utf8')),dir);
}

export function updateProfile(project,action,o){
  const root=fs.realpathSync(project),dir=home(root);
  need(fs.statSync(root).isDirectory(),'프로젝트 폴더를 지정하세요.');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const lock=path.join(dir,'write.lock');
  const fd=fs.openSync(lock,'wx',0o600);
  let temp;
  try{
    const db=readProfile(root);
    const current=db.projects.find(p=>p.root===root);
    if(action==='connect'){
      need(key(o.name)&&key(o.group)&&!current,'고유 이름과 공유 그룹이 필요합니다. 중복 연결은 허용하지 않습니다.');
      need(!db.projects.some(p=>p.name===o.name||inside(root,p.root)||inside(p.root,root)),'이름이 같거나 프로젝트 경로가 겹칩니다.');
      db.projects.push({name:o.name,group:o.group,root});
    }else{
      need(current,'먼저 이 프로젝트를 연결하세요.');
      if(action==='disconnect'){
        need(o.name===current.name,'해제할 프로젝트 이름이 일치하지 않습니다.');
        db.projects=db.projects.filter(p=>p!==current);
        db.votes=db.votes.filter(v=>v.project!==current.name);
      }else if(action==='prefer'){
        need([o.topic,o.choice,o.reason,o.source].every(safeText),'주제, 선택지, 이유와 출처를 한 줄씩 적으세요. 개인정보나 인증정보는 제외합니다.');
        db.votes.push({project:current.name,id:o.id,topic:o.topic.trim(),choice:o.choice.trim(),
          vote:o.vote,reason:o.reason.trim(),source:o.source.trim(),scope:o.scope??'project',at:new Date().toISOString()});
      }else{
        need(action==='forget'&&key(o.id),'삭제할 기록 ID를 지정하세요.');
        const before=db.votes.length;
        db.votes=db.votes.filter(v=>v.project!==current.name||v.id!==o.id);
        need(before>db.votes.length,'해당 기록이 없습니다.');
      }
    }
    db.revision++;
    check(db,dir);
    const text=JSON.stringify(db,null,2)+'\n';
    need(Buffer.byteLength(text)<=max,'개인 기록이 2 MiB를 넘습니다.');
    temp=path.join(dir,'profile-'+randomUUID()+'.tmp');
    fs.writeFileSync(temp,text,{flag:'wx',mode:0o600});
    fs.renameSync(temp,path.join(dir,'profile.json'));temp=null;
    return {action,project:current?.name??o.name,profileRevision:db.revision,gateApprovalChanged:false};
  }finally{
    if(temp&&fs.existsSync(temp)) fs.unlinkSync(temp);
    fs.closeSync(fd);fs.unlinkSync(lock);
  }
}
