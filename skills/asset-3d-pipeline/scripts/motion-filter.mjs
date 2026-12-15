// Usage: node motion-filter.mjs source.glb --out review --clip Attack --hold 0.6,0.733333
// Requires three. Inputs are self-contained GLB 2.0, linear rotation channels.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {AnimationMixer, LoopOnce, Quaternion, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const sha = data => createHash('sha256').update(data).digest('hex');

export function unpack(raw) {
  check(raw.toString('ascii', 0, 4)==='glTF' && raw.readUInt32LE(4)===2 &&
    raw.readUInt32LE(8)===raw.length && raw.readUInt32LE(16)===0x4e4f534a, 'Invalid GLB');
  const end = 20 + raw.readUInt32LE(12);
  const doc = JSON.parse(raw.subarray(20,end));
  const bin = raw.subarray(end+8);
  check(raw.readUInt32LE(end+4)===0x004e4942 && raw.readUInt32LE(end)===bin.length &&
    doc.buffers.length===1 && !doc.buffers[0].uri && doc.buffers[0].byteLength<=bin.length &&
    !doc.bufferViews.some(v=>v.extensions?.EXT_meshopt_compression), 'Requires plain embedded binary');
  return {doc,bin};
}

export function pack(doc,bin) {
  const source = Buffer.from(JSON.stringify(doc));
  const size = Math.ceil(source.length/4)*4;
  const header = Buffer.alloc(size+28,0x20);
  [0x46546c67,2,header.length+bin.length,size,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,i*4));
  source.copy(header,20);
  header.writeUInt32LE(bin.length,size+20);
  header.writeUInt32LE(0x004e4942,size+24);
  return Buffer.concat([header,bin]);
}

function values(doc,bin,index,width) {
  const a = doc.accessors[index], v = doc.bufferViews[a.bufferView];
  const offset = a.byteOffset??0, stride = v.byteStride??width*4;
  check(!a.sparse && a.componentType===5126 && a.type===(width===4?'VEC4':'SCALAR') &&
    a.count>0 && offset+(a.count-1)*stride+width*4<=v.byteLength, 'Expected float animation data');
  return Array.from({length:a.count},(_,i)=>Array.from({length:width},(_,j)=>
    bin.readFloatLE((v.byteOffset??0)+offset+i*stride+j*4)));
}

// Freeze both keys bracketing a protected time to preserve the interpolated pose.
export function filterRotations(times,values,holds,strength) {
  check(strength>=0 && strength<=1 && times.length===values.length &&
    times.every((t,i)=>Number.isFinite(t)&&(!i||t>times[i-1])), 'Invalid filter settings or time keys');
  const quats=values.map(v=>{
    const q=new Quaternion(...v);
    check(Math.abs(q.length()-1)<0.002,'Invalid rotation');
    return q.normalize();
  });
  let changed=0;
  const keys=values.map((v,i)=>{
    if (!i || i===times.length-1 || holds.some(t=>times[i-1]<=t && times[i+1]>=t)) return v;
    const fraction=(times[i]-times[i-1])/(times[i+1]-times[i-1]);
    const target=quats[i-1].clone().slerp(quats[i+1],fraction);
    const current=quats[i].clone().slerp(target,strength);
    if (current.angleTo(quats[i])<1e-6) return v;
    changed++;
    return current.normalize().toArray();
  });
  return {keys,changed};
}

export function makeCandidate(raw,{clip,bones,holds,strength}) {
  const {doc,bin}=unpack(raw);
  const matches=doc.animations.filter(a=>a.name===clip);
  check(matches.length===1,'Missing or ambiguous clip: '+clip);
  const [animation]=matches, found=new Set(), chunks=[bin], stats={};
  let size=bin.length;
  // Append independent samplers only for changed channels. Other clips may share data.
  for(const ch of animation.channels){
    const name=doc.nodes[ch.target.node]?.name;
    if(ch.target.path!=='rotation'||!bones.includes(name))continue;
    check(!found.has(name),'Ambiguous bone: '+name);
    found.add(name);
    const s=animation.samplers[ch.sampler];
    check((s.interpolation??'LINEAR')==='LINEAR','Only linear rotations can be filtered');
    const t=values(doc,bin,s.input,1).flat();
    const old=values(doc,bin,s.output,4);
    const {keys,changed}=filterRotations(t,old,holds,strength);
    stats[name]=changed;
    if(!changed)continue;
    const chunk=Buffer.alloc(keys.length*16);
    keys.flat().forEach((v,i)=>chunk.writeFloatLE(v,4*i));
    const view=doc.bufferViews.push({buffer:0,byteLength:chunk.length,byteOffset:size})-1;
    const output=doc.accessors.push({bufferView:view,componentType:5126,type:'VEC4',count:keys.length})-1;
    if(animation.channels.some(other=>other!==ch && other.sampler===ch.sampler)){
      ch.sampler=animation.samplers.push({...s,output})-1;
    }else s.output=output;
    chunks.push(chunk);
    size+=chunk.length;
  }
  check(found.size===bones.length && found.size>0,'Missing rotation channels for requested bones');
  doc.buffers[0].byteLength=size;
  return {bytes:pack(doc,Buffer.concat(chunks)),changedKeys:stats};
}

async function measure(bytes,{clip,bones,holds,fps}) {
  const {doc,bin}=unpack(bytes);
  for(const m of doc.meshes??[])for(const p of m.primitives)delete p.material;
  for(const k of ['images','textures','materials','samplers'])delete doc[k];
  const lean=pack(doc,bin);
  const {scene,animations,parser}=await new GLTFLoader().parseAsync(
    lean.buffer.slice(lean.byteOffset,lean.byteOffset+lean.byteLength),'');
  const selected=animations.filter(a=>a.name===clip);
  check(selected.length===1,'Missing or ambiguous clip');
  const [motion]=selected, mixer=new AnimationMixer(scene);
  check(motion.duration>0 && motion.duration*fps<=100000 &&
    holds.every(t=>Number.isFinite(t)&&t>=0&&t<=motion.duration),'Check clip length and protected times');
  const action=mixer.clipAction(motion).setLoop(LoopOnce,1);
  action.clampWhenFinished=true;
  action.play();
  const joints=await Promise.all(bones.map(async name=>{
    const ids=doc.nodes.flatMap((n,i)=>n.name===name?[i]:[]);
    check(ids.length===1,'Missing or ambiguous bone: '+name);
    const node=await parser.getDependency('node',ids[0]);
    check(scene.getObjectById(node.id),'Bone outside default scene');
    return node;
  }));
  const times=Array.from({length:Math.floor(motion.duration*fps)+1},(_,i)=>i/fps);
  check(times.length>=4,'At least four samples required');
  const samples=new Map();
  for(const t of [...new Set([...times,0,...holds,motion.duration])].sort((a,b)=>a-b)){
    mixer.setTime(t);
    scene.updateMatrixWorld(true);
    samples.set(t,joints.map(n=>({
      p:n.getWorldPosition(new Vector3()).multiplyScalar(1000),
      q:n.getWorldQuaternion(new Quaternion()).normalize()
    })));
  }
  const paths={};
  for(const [j,name] of bones.entries()){
    const points=times.map(t=>samples.get(t)[j].p);
    const diff=vs=>vs.slice(1).map((v,i)=>v.clone().sub(vs[i]));
    const steps=diff(points);
    const speeds=steps.map(v=>v.length()*fps);
    const third=diff(diff(steps));
    paths[name]={peakSpeedMmSec:speeds.reduce((a,b)=>Math.max(a,b),0),
      rmsThirdDifferenceMm:Math.sqrt(third.reduce((s,v)=>s+v.lengthSq(),0)/third.length),
      positionsMm:points.map(p=>p.toArray()),speedMmSec:speeds};
  }
  const protectedPoses=[0,...holds,motion.duration].map(t=>samples.get(t).flatMap(v=>[...v.p.toArray(),...v.q.toArray()]));
  return {paths,protectedPoses};
}

export async function run(input,out,opts){
  const raw=fs.readFileSync(input);
  const base=await measure(raw,opts);
  const report={...opts,sourceSHA256:sha(raw),original:base.paths,candidates:[]};
  fs.mkdirSync(out,{recursive:true});
  for(const strength of [0.25,0.5]){
    const {bytes,changedKeys}=makeCandidate(raw,{...opts,strength});
    const after=await measure(bytes,opts);
    check(JSON.stringify(base.protectedPoses)===JSON.stringify(after.protectedPoses),'Protected poses changed');
    const file='filter-'+strength*100+'.glb';
    fs.writeFileSync(path.join(out,file),bytes,{flag:'wx'});
    const paths=after.paths;
    for(const name of opts.bones){
      const orig=base.paths[name].positionsMm;
      paths[name].maxDeviationMm=paths[name].positionsMm.reduce((max,p,i)=>Math.max(max,
        new Vector3(...p).distanceTo(new Vector3(...orig[i]))),0);
    }
    report.candidates.push({file,strength,changedKeys,protectedPosesMatch:true,sha256:sha(bytes),paths});
  }
  fs.writeFileSync(path.join(out,'motion.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  for(const item of [{file:'original',paths:base.paths},...report.candidates]){
    for(const [bone,p] of Object.entries(item.paths))console.log(item.file,bone,
      JSON.stringify({peakSpeedMmSec:p.peakSpeedMmSec,rmsThirdDifferenceMm:p.rmsThirdDifferenceMm,maxDeviationMm:p.maxDeviationMm??0}));
  }
  return report;
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const options=Object.fromEntries(['out','clip','hold','bones','fps'].map(k=>[k,{type:'string'}]));
    const {values:v,positionals}=parseArgs({options,allowPositionals:true});
    check(positionals.length===1 && v.out && v.clip,'Required: source.glb --out folder --clip name [--hold 0.6,0.73] [--bones RightArm,RightForeArm,RightHand] [--fps 30]');
    const fps=Number(v.fps??30);
    check(Number.isInteger(fps)&&fps>0&&fps<=240,'Invalid fps');
    await run(positionals[0],v.out,{clip:v.clip,bones:(v.bones??'RightArm,RightForeArm,RightHand').split(','),
      holds:v.hold?v.hold.split(',').map(Number):[],fps});
  }catch(err){console.error(err.message);process.exitCode=3;}
}
