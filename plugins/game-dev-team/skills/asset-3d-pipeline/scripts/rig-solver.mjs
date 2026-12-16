import {Quaternion,Vector3,Matrix4,AnimationMixer,LoopOnce} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {unpack,pack,filterRotations} from './motion-filter.mjs';

export const vec=(...v)=>new Vector3(...v);
const quat=()=>new Quaternion();
export const degrees=180/Math.PI;
export const sides=['R','L'];
export const digits=['index','middle','ring','pinky','thumb'];
export const pos=b=>b.getWorldPosition(vec());
export const rot=b=>b.getWorldQuaternion(quat()).normalize();
export const direction=(a,b)=>pos(b).sub(pos(a)).normalize();
const roles={hip:['Hips','DEF-hips'],low:['Spine02','DEF-spine.001'],mid:['Spine01','DEF-spine.002'],
  chest:['Spine','DEF-spine.003'],neck:['neck','DEF-neck'],head:['Head','DEF-head']};
const links={};
for(const s of sides){
  const side=s==='R'?'Right':'Left';
  for(const [key,a,b] of [['shoulder','Shoulder','shoulder'],['arm','Arm','upper_arm'],['fore','ForeArm','forearm'],
    ['hand','Hand','hand'],['thigh','UpLeg','thigh'],['shin','Leg','shin'],['foot','Foot','foot'],['toe','ToeBase','toe']]){
    roles[key+s]=[side+a,'DEF-'+b+'.'+s];
  }
  for(const d of digits)for(let j=1;j<=3;j++){
    roles[d+j+s]=[d+'_0'+j+'_'+s.toLowerCase(),'DEF-'+(d==='thumb'?'':'f_')+d+'.0'+j+'.'+s];
  }
  for(const [a,b] of [['arm','fore'],['fore','hand'],['thigh','shin'],['shin','foot'],['foot','toe']])links[a+s]=b+s;
}

export async function loadRig(raw,mapping={},target=false){
  const {doc,bin}=unpack(raw),plain=structuredClone(doc);
  for(const k of Object.keys(mapping))if(!roles[k])throw Error('Unknown role '+k);
  if(plain.extensionsRequired?.length)throw Error('Use an uncompressed GLB without required extensions');
  for(const mesh of plain.meshes??[])for(const p of mesh.primitives)delete p.material;
  for(const k of ['images','textures','materials','samplers'])delete plain[k];
  const bytes=pack(plain,bin);
  const {scene,animations,parser}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  scene.updateMatrixWorld(true);
  const nodes=[],names=new Map(),meshes=[];
  scene.traverse(o=>{
    if(o.isSkinnedMesh)meshes.push(o);
    const id=parser.associations.get(o)?.nodes;
    if(id==null)return;
    nodes[id]=o;
    const name=doc.nodes[id].name;
    if(name)names.set(name,names.has(name)?null:o);
  });
  const bones={},ids={},missing=[];
  for(const [key,aliases] of Object.entries(roles)){
    const matches=(Object.hasOwn(mapping,key)?[mapping[key]]:aliases).filter(n=>names.has(n));
    if(!matches.length){
      if(Object.hasOwn(mapping,key)||(!/^(index|middle|ring|pinky|thumb)/.test(key)&&!key.startsWith('toe')))missing.push(key);
      continue;
    }
    const b=names.get(matches[0]);
    if(matches.length!==1||!b||Object.values(bones).includes(b))throw Error('Ambiguous bone '+key);
    bones[key]=b;ids[key]=nodes.indexOf(b);
    if(doc.nodes[ids[key]].matrix)throw Error('TRS bone required: '+key);
    if(b.getWorldScale(vec()).distanceTo(vec(1,1,1))>.002)throw Error('Apply scale before export: '+key);
  }
  if(missing.length)throw Error('Missing bones: '+missing.join(', '));
  const lengths={},warnings=[];
  for(const [a,b] of Object.entries(links)){
    if(!bones[b])continue;
    if(bones[b].parent!==bones[a]){
      // One coaxial twist helper. Keep its authored rest transform and bind weights.
      const extra=bones[b].parent,key='twist'+a.at(-1),id=nodes.indexOf(extra);
      if(!a.startsWith('fore')||id<0||!extra.isBone||!doc.nodes[id].name||
        !/twist|roll/i.test(doc.nodes[id].name)||extra.parent!==bones[a]||doc.nodes[id].matrix||
        extra.scale.distanceTo(vec(1,1,1))>.0001||extra.quaternion.angleTo(quat())>.0001||
        bones[b].position.length()<1e-5||extra.position.length()>1e-6&&extra.position.angleTo(bones[b].position)>.0001)
        throw Error('Expected direct joint chain or one aligned forearm twist: '+a+' / '+b);
      bones[key]=extra;ids[key]=id;
    }
    const length=pos(bones[b]).distanceTo(pos(bones[a]));
    if(!(length>1e-5))throw Error('Zero length '+a+' (export the rest skeleton)');
    lengths[a]=length;
  }
  for(const k of ['arm','fore','thigh','shin']){
    if(Math.abs(lengths[k+'R']/lengths[k+'L']-1)>.15)warnings.push('asymmetry:'+k);
  }
  const height=(lengths.thighR+lengths.thighL+lengths.shinR+lengths.shinL)/2;
  const joints=Object.fromEntries(Object.entries(bones).map(([k,b])=>[k,{
    name:doc.nodes[ids[k]].name,position:pos(b).toArray(),rotation:rot(b).toArray()}]));
  if(target&&(!meshes.length||!meshes.some(m=>m.skeleton.bones.includes(bones.handR))))throw Error('Target needs a skinned hand');
  const primitives=meshes.map(m=>parser.associations.get(m));
  return {scene,doc,bin,meshes,primitives,animations,nodes,names,bones,ids,report:{joints,lengths,height,warnings}};
}

function bodyFrame(b){
  const y=direction(b.hip,b.chest),x=direction(b.armR,b.armL),z=vec().crossVectors(x,y).normalize();
  if(z.lengthSq()<.99)throw Error('Invalid shoulder axis');
  return quat().setFromRotationMatrix(new Matrix4().makeBasis(vec().crossVectors(y,z),y,z));
}
function handFrame(b,s){
  if(!b['index1'+s]||!b['ring1'+s])return null;
  const y=direction(b['hand'+s],b['index1'+s]).add(direction(b['hand'+s],b['ring1'+s])).normalize();
  const x=vec().crossVectors(y,direction(b['ring1'+s],b['index1'+s])).normalize();
  if(x.lengthSq()<.99)throw Error('Degenerate palm basis');
  return quat().setFromRotationMatrix(new Matrix4().makeBasis(x,y,vec().crossVectors(x,y)));
}

export function retarget(source,target,clip){
  const a=source.bones,b=target.bones;
  const basis=bodyFrame(b).multiply(bodyFrame(a).invert());
  const ratio=target.report.height/source.report.height;
  const rootA=pos(a.hip),rootB=pos(b.hip);
  // The source hand world orientation already contains any helper rotation.
  const mapped=Object.keys(b).filter(k=>a[k]&&!k.startsWith('twist'));
  const offsets={};
  for(const k of mapped){
    const offset=basis.clone().multiply(rot(a[k])).invert();
    const end=links[k];
    if(end&&a[end]&&b[end]){
      offset.multiply(quat().setFromUnitVectors(direction(b[k],b[end]),direction(a[k],a[end]).applyQuaternion(basis)));
    }else if(k.startsWith('hand')){
      const u=handFrame(a,k.at(-1)),v=handFrame(b,k.at(-1));
      if(u&&v)offset.multiply(basis.clone().multiply(u).multiply(v.invert()));
    }
    offsets[k]=offset.multiply(rot(b[k])).normalize();
  }
  // Preserve source key times. Only the pelvis translates, never the limb lengths.
  const times=[...new Set(clip.tracks.flatMap(t=>Array.from(t.times)))].sort((x,y)=>x-y);
  if(times.length<2||times.some(t=>!Number.isFinite(t)||t<0)||!clip.tracks.some(t=>t.name.endsWith('.quaternion')&&mapped.some(k=>t.name===a[k].name+'.quaternion')))
    throw Error('No usable skeletal animation');
  const mixer=new AnimationMixer(source.scene);
  const action=mixer.clipAction(clip).setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();
  const keys=Object.keys(b).sort((x,y)=>depth(b[x])-depth(b[y]));
  const rest=Object.fromEntries(keys.map(k=>[k,b[k].quaternion.clone()]));
  const frames=times.map(t=>{
    mixer.setTime(t);source.scene.updateMatrixWorld(true);
    const q={};
    for(const k of keys){
      const local=offsets[k]?rot(b[k].parent).invert().multiply(basis).multiply(rot(a[k])).multiply(offsets[k]).normalize():rest[k].clone();
      b[k].quaternion.copy(local);q[k]=local;
    }
    const p=b.hip.parent.worldToLocal(pos(a.hip).sub(rootA).applyQuaternion(basis).multiplyScalar(ratio).add(rootB));
    return {t,p,q};
  });
  mixer.stopAllAction();
  for(const k of keys)b[k].quaternion.copy(rest[k]);
  target.scene.updateMatrixWorld(true);
  return {frames,ratio,mapped};
}
function depth(o){let n=0;while(o.parent){n++;o=o.parent}return n}

export function twist(delta,axis){
  const p=delta.x*axis.x+delta.y*axis.y+delta.z*axis.z;
  return 2*Math.atan2(delta.w<0?-p:p,Math.abs(delta.w))*degrees;
}
export function jointAxes(b,s){
  const fore=b['fore'+s],hand=b['hand'+s];
  const fingers=digits.slice(0,4).map(d=>b[d+'1'+s]).filter(Boolean);
  if(!fingers.length)throw Error('Missing knuckle landmarks for '+s);
  const y=fingers.reduce((v,n)=>v.add(hand.worldToLocal(pos(n))),vec()).normalize();
  if(y.lengthSq()<.99)throw Error('Invalid palm axis');
  return {palm:y,fore:hand.position.clone().normalize(),arm:fore.position.clone().normalize()};
}
export function limitAxis(q,axis,base,limit,weight){
  const current=axis.clone().applyQuaternion(q);
  const a=base.angleTo(current)*degrees;
  if(a<=limit)return q.clone();
  const delta=quat().setFromUnitVectors(current,base);
  return q.clone().premultiply(quat().slerp(delta,weight*(1-limit/a))).normalize();
}
export function jointMetrics(frame,prev,s,axis){
  const h=frame.q['hand'+s],e=frame.q['fore'+s];
  const elbowDir=axis.fore.clone().applyQuaternion(e);
  const delta=prev?h.clone().multiply(prev.q['hand'+s].clone().invert()):quat();
  const dt=prev?frame.t-prev.t:1;
  return {bend:axis.fore.angleTo(axis.palm.clone().applyQuaternion(h))*degrees,
    twistRate:Math.abs(twist(delta,axis.fore))/dt,elbow:axis.arm.angleTo(elbowDir)*degrees,
    reverse:axis.pole?Math.max(0,-Math.asin(Math.max(-1,Math.min(1,elbowDir.dot(axis.pole))))*degrees):0};
}
export function calibrate(frames,bones,poles={}){
  const axes={};
  for(const s of sides){
    const axis=jointAxes(bones,s),sum=vec();
    for(const f of frames){
      const dir=axis.fore.clone().applyQuaternion(f.q['fore'+s]);
      sum.add(dir.addScaledVector(axis.arm,-dir.dot(axis.arm)));
    }
    const pole=poles[s]?vec(...poles[s]):sum;
    pole.addScaledVector(axis.arm,-pole.dot(axis.arm));
    if(poles[s]&&pole.length()<1e-5)throw Error('Elbow pole parallel to upper arm');
    axis.pole=pole.length()/ (poles[s]?1:frames.length)>.05?pole.normalize():null;
    axes[s]=axis;
  }
  return axes;
}
export function protectedKey(times,i,hold){
  return hold.some(t=>t>=(times[i-1]??times[i])&&t<=(times[i+1]??times[i]));
}
export function correct(frames,axes,opts,strength){
  const out=frames.map(f=>({...f,q:{...f.q}}));
  if(!strength)return out;
  const times=frames.map(f=>f.t);
  for(const s of sides){
    const a=axes[s],hand='hand'+s,fore='fore'+s;
    const filtered=filterRotations(times,frames.map(f=>f.q[hand].toArray()),opts.hold,strength*.6).keys;
    for(const [i,f] of out.entries()){
      if(protectedKey(times,i,opts.hold))continue;
      let e=limitAxis(f.q[fore],a.fore,a.arm,opts.elbow,strength);
      const dir=a.fore.clone().applyQuaternion(e);
      if(a.pole&&dir.dot(a.pole)<-Math.sin(opts.reverse/degrees)){
        const goal=dir.clone().addScaledVector(a.pole,-dir.dot(a.pole));
        if(goal.lengthSq()>1e-8)e.premultiply(quat().slerp(quat().setFromUnitVectors(dir,goal.normalize()),strength));
      }
      f.q[fore]=e;
      const before=jointMetrics(frames[i],frames[i-1],s,a);
      const after=frames[i+1]&&jointMetrics(frames[i+1],frames[i],s,a);
      const fast=Math.max(before.twistRate,after?.twistRate??0)>opts.twistRate;
      const q=fast?quat().fromArray(filtered[i]):f.q[hand].clone();
      f.q[hand]=limitAxis(q,a.palm,a.fore,opts.bend,strength);
    }
  }
  return out;
}

// Account for forearm counter-rotation. Neighbouring wrist poses alone cannot
// tell us whether the hand accelerates in world space.
export function smoothWorld(poses,bones,axes,opts,strength){
  if(!strength)return;
  const times=poses.map(f=>f.t);
  const values=poses.map(f=>{
    for(const [role,q] of Object.entries(f.q))bones[role].quaternion.copy(q);
    return Object.fromEntries(sides.map(s=>[s,{parent:rot(bones['fore'+s]),world:rot(bones['hand'+s])}]));
  });
  for(const side of sides)for(let i=1;i<poses.length-1;i++){
    if(protectedKey(times,i,opts.hold))continue;
    const current=values[i][side],a=values[i-1][side].world,b=values[i+1][side].world;
    const dt=times[i]-times[i-1],next=times[i+1]-times[i];
    const speed=degrees*Math.max(a.angleTo(current.world)/dt,b.angleTo(current.world)/next);
    if(speed<=opts.worldRate)continue;
    const mean=a.clone().slerp(b,dt/(dt+next));
    const q=current.parent.clone().invert().multiply(current.world.clone().slerp(mean,opts.worldBlend*strength));
    poses[i].q['hand'+side]=limitAxis(q,axes[side].palm,axes[side].fore,opts.bend,strength);
  }
}
