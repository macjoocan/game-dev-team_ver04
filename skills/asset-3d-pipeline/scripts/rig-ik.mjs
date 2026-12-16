import {Quaternion} from 'three';
import {applyPose} from './rig-contact.mjs';
import {pos,rot,vec,sides,twist,degrees,protectedKey} from './rig-solver.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function setWorld(b,q){
  b.quaternion.copy(b.parent?rot(b.parent).invert().multiply(q):q).normalize();
  b.updateWorldMatrix(true,true);
}
function aim(b,child,goal){
  const p=pos(b),dir=pos(child).sub(p).normalize();
  const delta=new Quaternion().setFromUnitVectors(dir,goal.clone().sub(p).normalize());
  setWorld(b,delta.multiply(rot(b)));
}

// Keep both bone lengths and the end orientation. Clamp unreachable anchors.
export function twoBone(a,b,c,target,pole,limit=180){
  const start=pos(a),joint=pos(b),end=pos(c),q=rot(c);
  const u=start.distanceTo(joint),v=joint.distanceTo(end);
  const axis=target.clone().sub(start),length=axis.length();
  if(length<1e-7||Math.min(u,v)<1e-7)return false;
  axis.normalize();
  const minReach=Math.sqrt(Math.max(0,u*u+v*v+2*u*v*Math.cos(limit/degrees)));
  const d=clamp(length,Math.max(minReach,1e-8),u+v);
  const x=(u*u-v*v+d*d)/(2*d);
  const y=Math.sqrt(Math.max(0,u*u-x*x));
  const dir=pole.clone().sub(start);
  dir.addScaledVector(axis,-dir.dot(axis));
  if(dir.lengthSq()<1e-10&&y>1e-6)return false;
  const elbow=start.clone().addScaledVector(axis,x).addScaledVector(dir.normalize(),y);
  aim(a,b,elbow);
  aim(b,c,start.clone().addScaledVector(axis,d));
  setWorld(c,q);
  return true;
}

export function distribute(poses,frames,rig,axes,o,strength){
  const times=poses.map(f=>f.t),b=rig.bones;
  const stats={ik:0,shares:0,helpers:0,maxShare:0,skipped:0};
  if(!strength)return stats;
  for(const side of sides){
    const arm='arm'+side,fore='fore'+side,hand='hand'+side;
    const a=axes[side];
    // Calculate all rolls before changing the keys, to avoid temporal feedback.
    const offsets=poses.map(({q},i)=>{
      if(!i||i===poses.length-1)return 0;
      const dt=times[i]-times[i-1],next=times[i+1]-times[i];
      const left=poses[i-1].q[hand],right=poses[i+1].q[hand];
      const inv=q[hand].clone().invert();
      const v=twist(left.clone().multiply(inv),a.fore);
      const w=twist(right.clone().multiply(inv),a.fore);
      if(Math.max(Math.abs(v)/dt,Math.abs(w)/next)<o.twistRate*.6)return 0;
      return clamp(-(v*next+w*dt)/(dt+next),-o.rollDeg,o.rollDeg)*strength;
    });
    for(const [i,f] of poses.entries()){
      if(protectedKey(times,i,o.hold))continue;
      applyPose(rig,frames[i]);
      const goal=pos(b[hand]);
      applyPose(rig,f);
      const pole=pos(b[fore]);
      if(pos(b[hand]).distanceTo(goal)>1e-6){
        if(twoBone(b[arm],b[fore],b[hand],goal,pole,o.elbow))stats.ik++;
        else stats.skipped++;
      }
      const roll=offsets[i];
      if(Math.abs(roll)>.01){
        const world=rot(b[hand]);
        const axis=pos(b[hand]).sub(pos(b[fore])).normalize();
        const helper=b['twist'+side];
        const share=helper ? .5 : 1;
        setWorld(b[fore],new Quaternion().setFromAxisAngle(axis,share*roll/degrees).multiply(rot(b[fore])));
        if(helper){
          setWorld(helper,new Quaternion().setFromAxisAngle(axis,(1-share)*roll/degrees).multiply(rot(helper)));
          f.q['twist'+side]=helper.quaternion.clone();
          stats.helpers++;
        }
        setWorld(b[hand],world);
        stats.shares++;stats.maxShare=Math.max(stats.maxShare,Math.abs(roll));
      }
      for(const k of [arm,fore,hand])f.q[k]=b[k].quaternion.clone();
    }
  }
  return stats;
}

export function plant(poses,rig,o,strength){
  const b=rig.bones,times=poses.map(f=>f.t),ranges=[];
  for(const {side,start,end} of o.contacts){
    const keys=times.flatMap((t,i)=>t>=start-1e-6&&t<=end+1e-6?[i]:[]);
    if(keys.length<2||start<times[0]-1e-6||end>times.at(-1)+1e-6)throw Error('Contact outside clip or too short');
    const [a,m,c]=['thigh','shin','foot'].map(k=>k+side);
    let floor=Infinity;
    const heights=poses.map(f=>{applyPose(rig,f);const h=pos(b[c]).y;floor=Math.min(floor,h);return h});
    if(keys.some(i=>heights[i]>floor+o.groundMm/1000))throw Error('Contact above ground band '+side);
    applyPose(rig,poses[keys[0]]);
    const anchor=pos(b[c]);
    let skipped=0;
    for(const i of keys){
      const f=poses[i];
      if(!strength||protectedKey(times,i,o.hold))continue;
      applyPose(rig,f);
      const target=pos(b[c]),offset=anchor.clone().sub(target);
      const fade=clamp((end-f.t)/o.releaseSec,0,1);
      target.addScaledVector(offset.clampLength(0,o.lockMm/1000),strength*fade*fade*(3-2*fade));
      if(!twoBone(b[a],b[m],b[c],target,pos(b[m]))){skipped++;continue}
      for(const k of [a,m,c])f.q[k]=b[k].quaternion.clone();
    }
    ranges.push({side,start,end,skipped});
  }
  return ranges;
}
export function slip(rows,ranges){
  return ranges.map(range=>{
    const {side,start,end}=range;
    const points=rows.filter(r=>r.t>=start-1e-6&&r.t<=end+1e-6).map(r=>vec(...r.pose.p['foot'+side]));
    const planar=points.map(p=>Math.hypot(p.x-points[0].x,p.z-points[0].z)*1000);
    return {...range,samples:points.length,peakMm:Math.max(...planar),meanMm:planar.reduce((a,b)=>a+b,0)/points.length};
  });
}
