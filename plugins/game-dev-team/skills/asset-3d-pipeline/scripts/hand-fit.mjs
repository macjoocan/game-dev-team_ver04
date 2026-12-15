import {Quaternion,Vector3} from 'three';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

const v = p => new Vector3().fromArray(p);
const q = a => new Quaternion().fromArray(a).normalize();
const rad = Math.PI / 180;
const axis = new Vector3(0,1,0);

// Limit the bend of local +Y. Pre-multiplication preserves twist.
export function limitBend(rest,pose,limit,blend) {
  const base=axis.clone().applyQuaternion(rest), tip=axis.clone().applyQuaternion(pose);
  const angle=base.angleTo(tip);
  if(angle<=limit*rad) return pose.clone();
  const correction=new Quaternion().setFromUnitVectors(tip,base);
  return pose.clone().premultiply(new Quaternion().slerp(correction,blend*(1-limit*rad/angle))).normalize();
}

// Place successive joints along tangents to a virtual ball in palm space.
export function fitFinger(chain,center,radius,blend) {
  const pos=new Vector3(),parent=new Quaternion(),rotations=[],errors=[];
  for(const [i,node] of chain.entries()) {
    pos.add(v(node.translation).applyQuaternion(parent));
    const rest=q(node.rotation),world=parent.clone().multiply(rest);
    const forward=axis.clone().applyQuaternion(world),toward=center.clone().sub(pos);
    const distance=toward.length();
    if(!distance) throw Error('Ball centre coincides with a joint');
    const tangent=Math.asin(Math.min(1,radius/distance));
    const reach=forward.angleTo(toward);
    const turn=Math.min(Math.max(0,reach-tangent),[62,82,58][i]*rad);
    if(reach>1e-6) {
      const correction=new Quaternion().setFromUnitVectors(forward,toward.normalize());
      world.premultiply(new Quaternion().slerp(correction,blend*turn/reach));
    }
    rotations.push(parent.clone().invert().multiply(world).normalize());
    parent.copy(world);
    const length=chain[i+1]?v(chain[i+1].translation).length():v(node.translation).length()*.78;
    const end=pos.clone().addScaledVector(axis.clone().applyQuaternion(parent),length);
    errors.push((end.distanceTo(center)-radius)*1000);
  }
  return {rotations,errors};
}

// This courier's four long digits flex around local -X. A ball fit supplies
// a curl hint, not a replacement animation. Retain thumb opposition, splay
// and axial rotation. Do not straighten the authored grip to reach a target.
const curlAxis=new Vector3(-1,0,0);
export function followCurl(original,target,digit,segment,blend){
  if(digit==='thumb'||!blend)return original.clone();
  const delta=original.clone().invert().multiply(target);
  if(delta.w<0)delta.set(-delta.x,-delta.y,-delta.z,-delta.w);
  if(Math.hypot(delta.x,delta.w)<1e-7)return original.clone();
  const flex=2*Math.atan2(-delta.x,delta.w);
  const amount=blend*Math.max(0,Math.min(flex,[7,9,6][segment]*rad));
  return original.clone().multiply(new Quaternion().setFromAxisAngle(curlAxis,amount)).normalize();
}

// A single key over the limit is often an intended accent. Only limit a
// sustained bend, tapering the correction where the run starts and ends.
export function sustainedLimit(rest,poses,k,limit,blend){
  const base=axis.clone().applyQuaternion(rest);
  const excess=i=>i<0||i>=poses.length?0:Math.max(0,
    base.angleTo(axis.clone().applyQuaternion(poses[i]))/rad-limit);
  const current=excess(k);
  if(!current)return poses[k].clone();
  const support=Math.max(excess(k-1),excess(k+1));
  const amount=Math.min(current,support);
  return amount?limitBend(rest,poses[k],limit+current-amount,blend):poses[k].clone();
}

function decode(raw) {
  if(raw.toString('ascii',0,4)!=='glTF'||raw.readUInt32LE(4)!==2||raw.readUInt32LE(8)!==raw.length) throw Error('Expected GLB 2.0');
  const end=20+raw.readUInt32LE(12),doc=JSON.parse(raw.toString('utf8',20,end));
  if(doc.buffers.length!==1||doc.buffers[0].uri||raw.toString('ascii',end+4,end+8)!=='BIN\0')throw Error('Expected one embedded BIN');
  return {doc,bin:raw.subarray(end+8)};
}
function encode(doc,bin) {
  doc.buffers[0].byteLength=bin.length;
  const json=Buffer.from(JSON.stringify(doc)),size=Math.ceil(json.length/4)*4;
  const out=Buffer.alloc(28+size+bin.length,32);
  out.write('glTF');out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(size,12);out.write('JSON',16);json.copy(out,20);
  out.writeUInt32LE(bin.length,20+size);out.write('BIN\0',24+size);bin.copy(out,28+size);
  return out;
}

export function generate(raw,blend,radiusMm=28,wristLimit=50,elbowLimit=125) {
  if (!(wristLimit>0 && wristLimit<=180 && elbowLimit>0 && elbowLimit<=180)) throw Error('Check bend limits');
  if(!(blend>=0&&blend<=1&&radiusMm>=10&&radiusMm<=45))throw Error('Check blend and radius');
  const {doc,bin}=decode(raw),chunks=[bin];
  const lookup=name=>{
    const id=doc.nodes.findIndex(n=>n.name===name);
    if(id<0)throw Error('Missing bone '+name);
    return id;
  };
  const hand=lookup('RightHand'),elbow=lookup('RightForeArm');
  const radius=radiusMm/1000,center=new Vector3(-radius-.012,.072,0);
  const pose=new Map(),fingerEndGapsMm={};
  for(const digit of ['thumb','index','middle','ring','pinky']){
    const ids=[1,2,3].map(i=>lookup(digit+'_0'+i+'_r'));
    let parent=hand;
    for(const id of ids){
      if(!doc.nodes[parent].children?.includes(id))throw Error('Unexpected finger hierarchy');
      parent=id;
    }
    const fit=fitFinger(ids.map(i=>doc.nodes[i]),center,radius,1);
    ids.forEach((id,i)=>pose.set(id,{target:fit.rotations[i],digit,segment:i}));
    fingerEndGapsMm[digit]=fit.errors.at(-1);
  }
  let offset=bin.length;
  const clips=[];
  for(const anim of doc.animations){
    const stats={name:anim.name};
    for(const [id,limit,label] of [[hand,wristLimit,'wrist'],[elbow,elbowLimit,'elbow'],...[...pose.keys()].map(id=>[id])]){
      const channel=anim.channels.find(c=>c.target.path==='rotation'&&c.target.node===id);
      if(!channel)throw Error('Missing rotation channel for '+doc.nodes[id].name);
      const sampler=anim.samplers[channel.sampler],a=doc.accessors[sampler.output],view=doc.bufferViews[a.bufferView];
      if(!['STEP','LINEAR'].includes(sampler.interpolation??'LINEAR')||a.componentType!==5126||a.type!=='VEC4'||a.sparse||!view||a.count!==doc.accessors[sampler.input].count)throw Error('Unsupported rotation sampler');
      const data=Buffer.alloc(16*a.count),rest=q(doc.nodes[id].rotation);
      let maxBefore=0,maxAfter=0,adjusted=0,prior;
      const bend=rotation=>axis.clone().applyQuaternion(rest).angleTo(axis.clone().applyQuaternion(rotation))/rad;
      const poses=Array.from({length:a.count},(_,k)=>{
        const start=(view.byteOffset??0)+(a.byteOffset??0)+(view.byteStride??16)*k;
        const values=[0,4,8,12].map(j=>bin.readFloatLE(start+j));
        if(Math.abs(Math.hypot(...values)-1)>.002||!values.every(Number.isFinite))throw Error('Invalid rotation key');
        return q(values);
      });
      const hint=pose.get(id);
      let maxDelta=0;
      for(let k=0;k<a.count;k++){
        const original=poses[k];
        const next=hint?followCurl(original,hint.target,hint.digit,hint.segment,blend)
          :sustainedLimit(rest,poses,k,limit,blend);
        maxDelta=Math.max(maxDelta,original.angleTo(next)/rad);
        if(!next.toArray().every(Number.isFinite))throw Error('Non-finite rotation');
        if(prior&&prior.dot(next)<0)next.set(...next.toArray().map(n=>-n));
        prior=next;
        maxBefore=Math.max(maxBefore,bend(original));maxAfter=Math.max(maxAfter,bend(next));
        if(original.angleTo(next)>1e-5)adjusted++;
        next.toArray().forEach((val,j)=>data.writeFloatLE(val,k*16+j*4));
      }
      stats[label??doc.nodes[id].name]={keys:a.count,maxBefore,maxAfter,adjusted,maxDelta};
      if(!adjusted)continue;
      const bufferView=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length})-1;
      chunks.push(data);offset+=data.length;
      const output=doc.accessors.push({bufferView,type:'VEC4',componentType:5126,count:a.count})-1;
      channel.sampler=anim.samplers.push({...sampler,output})-1;
    }
    clips.push(stats);
  }
  if(!clips.length)throw Error('No clips');
  return {raw:blend?encode(doc,Buffer.concat(chunks)):raw,metrics:{blend,radiusMm,wristLimit,elbowLimit,centerM:center.toArray(),mode:"authored-hinge",guideOnlyEndGapsMm:fingerEndGapsMm,clips}};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try {
    const [file,folder,radius='28',wrist='50',elbow='125']=process.argv.slice(2);
    if(!file||!folder)throw Error('node hand-fit.mjs input.glb output-folder [radius-mm] [wrist-deg] [elbow-deg]');
    const input=readFileSync(file),report=[];
    mkdirSync(folder,{recursive:true});
    for(const name of ['soft.glb','full.glb','report.json'])if(existsSync(join(folder,name)))throw Error('Use an empty output folder');
    for(const [name,blend] of [['source',0],['soft',.65],['full',1]]){
      const {raw,metrics}=generate(input,blend,Number(radius),Number(wrist),Number(elbow));
      if(blend){generate(raw,0,Number(radius));writeFileSync(join(folder,name+'.glb'),raw,{flag:'wx'});}
      report.push({name,...metrics});
      console.log(name,metrics.mode,metrics.clips.map(c=>[c.name,c.wrist.maxAfter.toFixed(2),c.elbow.maxAfter.toFixed(2)]));
    }
    writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2),{flag:'wx'});
  }catch(e){console.error(e.message);process.exitCode=3;}
}
