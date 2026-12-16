import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Quaternion,Vector3} from 'three';
import {unpack} from './motion-filter.mjs';

// Only the tightly packed LINEAR accessors emitted by rig-pipeline.
function animationChannels(buf){
  const {doc,bin}=unpack(buf),clip=doc.animations[0];
  function read(id,width){
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
    if(a.componentType!==5126||v.byteStride||a.sparse)throw Error('Expected packed float keys');
    return Array.from({length:a.count},(_,i)=>Array.from({length:width},(_,j)=>
      bin.readFloatLE((v.byteOffset??0)+(a.byteOffset??0)+4*(width*i+j))));
  }
  return clip.channels.map(({sampler,target})=>{
    const {input,output}=clip.samplers[sampler];
    return {name:doc.nodes[target.node].name,kind:target.path,times:read(input,1).flat(),
      values:read(output,target.path==='rotation'?4:3)};
  });
}

export function godotProbe(dir,exe){
  const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json'),'utf8'));
  const ids=['base','soft','strong'];
  const models=ids.map(id=>report.models.find(m=>m.id===id));
  const times=models[0].rows.map(r=>r.t);
  const joints=Object.fromEntries(['handR','handL','footR','footL'].map(k=>[k,report.target.joints[k].name]));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'gdt-motion-'));
  try{
    const channels={};
    for(const m of models){
      const file=m.id+'.glb',buf=fs.readFileSync(path.join(dir,file));
      if(createHash('sha256').update(buf).digest('hex')!==m.sha256)throw Error('Changed GLB '+file);
      fs.writeFileSync(path.join(tmp,file),buf);
      channels[m.id]=animationChannels(buf);
    }
    fs.writeFileSync(path.join(tmp,'project.godot'),'config_version=5\n[application]\nconfig/name="RigProbe"\n');
    fs.copyFileSync(fileURLToPath(new URL('./rig-godot.gd',import.meta.url)),path.join(tmp,'check.gd'));
    fs.writeFileSync(path.join(tmp,'probe.json'),JSON.stringify({ids,clip:report.clip,times,joints,channels}));
    function run(...args){
      const r=spawnSync(exe,['--headless','--path',tmp,...args],{encoding:'utf8',timeout:120000,windowsHide:true});
      if(r.error)throw r.error;
      if(r.status!==0||/^(SCRIPT )?ERROR:/m.test(r.stderr))throw Error('Godot import or playback failed '+r.status+' '+r.stderr.slice(-800));
    }
    run('--import');run('--script','res://check.gd');
    const data=JSON.parse(fs.readFileSync(path.join(tmp,'result.json'),'utf8'));
    const tolerance={positionMm:2,rotationDeg:2};
    let flagged=0;
    for(const m of models){
      const model=data.models[m.id];
      model.native={samples:model.native,length:model.length};
      for(const output of [model.native,model]){
        const rows=output.samples;
        if(rows.length!==times.length||Math.abs(output.length-times.at(-1))>.001)throw Error('Godot sampling or duration mismatch');
        output.sourceSha256=m.sha256;
        output.samples=times.map((t,i)=>{
          const pose=m.rows[i].pose,errors={};
          for(const [k,v] of Object.entries(rows[i])){
            const positionMm=new Vector3(...pose.p[k]).distanceTo(new Vector3(...v))*1000;
            const rotationDeg=k.startsWith('hand')?new Quaternion(...pose.q[k.at(-1)]).angleTo(new Quaternion(...v.slice(3)).normalize())*180/Math.PI:0;
            if(!Number.isFinite(positionMm+rotationDeg))throw Error('Non-finite engine pose');
            errors[k]=k.startsWith('hand')?{positionMm,rotationDeg}:{positionMm};
          }
          const flags=Object.keys(errors).filter(k=>errors[k].positionMm>tolerance.positionMm||errors[k].rotationDeg>tolerance.rotationDeg);
          return {t,errors,flags};
        });
        output.flagged=output.samples.filter(r=>r.flags.length).length;
        if(output===model)flagged+=output.flagged;
        for(const field of Object.keys(tolerance)){
          let peak={value:0};
          for(const {t,errors} of output.samples)for(const [k,values] of Object.entries(errors))
            if(values[field]>peak.value)peak={value:values[field],t,joint:k};
          output[field]=peak;
        }
        console.log('Godot',data.version,m.id,output===model?'restored':'default',output.flagged+'/'+times.length,'flagged',output.positionMm.value.toFixed(3),'mm',output.rotationDeg.value.toFixed(3),'deg');
      }
      if(!model.flagged)fs.copyFileSync(path.join(tmp,m.id+'.res'),path.join(dir,m.id+'.res'));
    }
    fs.writeFileSync(path.join(dir,'godot.json'),JSON.stringify({...data,tolerance,flagged},null,2));
    return flagged?1:0;
  }finally{
    if(path.dirname(tmp)===path.resolve(os.tmpdir())&&/^gdt-motion-[a-zA-Z0-9]{6}$/.test(path.basename(tmp)))
      fs.rmSync(tmp,{recursive:true,force:true});
  }
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{process.exitCode=godotProbe(process.argv[2],process.argv[3]??'godot')}
  catch(e){console.error(e.message);process.exitCode=3}
}
