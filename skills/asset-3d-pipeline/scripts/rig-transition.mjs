import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadRig,retarget,pos,sides} from './rig-solver.mjs';
import {applyPose} from './rig-contact.mjs';

export function sequence(source,specFile){
  const spec=JSON.parse(fs.readFileSync(specFile,'utf8').replace(/^\uFEFF/,''));
  if(spec.outputInterpolation!=='LINEAR'||!spec.name||spec.followThrough)throw Error('Use a named LINEAR transition');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'gdt-clip-')),dest=path.join(temp,'motion.glb');
  try{
    const r=spawnSync('python',[fileURLToPath(new URL('./bake-motion-transition.py',import.meta.url)),source,specFile,dest],
      {encoding:'utf8',timeout:120000,windowsHide:true});
    if(r.error)throw r.error;
    if(r.status!==0)throw Error('Transition bake failed: '+r.stderr.slice(-500));
    return {spec,raw:fs.readFileSync(dest),clip:spec.name+'_Inertial'};
  }finally{
    if(fs.existsSync(dest))fs.unlinkSync(dest);
    fs.rmdirSync(temp);
  }
}

export async function compareCuts(spec,source,target,clip,o){
  const a=await loadRig(source,o.sourceMap),b=await loadRig(target,o.targetMap);
  const results=[];
  let key=0;
  for(const [i,part] of spec.segments.entries()){
    if(i)results.push({key,t:key/spec.fps,clip:part.clip,blendFrames:part.blendFrames??0});
    key+=part.frames;
  }
  for(const [name,id] of [['cut',spec.name+'_Cut'],['inertial',clip]]){
    const {frames}=retarget(a,b,a.animations.find(c=>c.name===id));
    for(const row of results){
      const before=frames[row.key-1],after=frames[row.key];
      applyPose(b,before);
      const joints=sides.flatMap(s=>['hand'+s,'foot'+s]);
      const prev=joints.map(k=>pos(b.bones[k]));
      applyPose(b,after);
      row[name]=Object.fromEntries(joints.map((k,i)=>[k,pos(b.bones[k]).distanceTo(prev[i])*1000]));
    }
  }
  return results;
}
