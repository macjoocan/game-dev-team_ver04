import {Quaternion} from 'three';
import {vec,pos,rot,digits,degrees,protectedKey} from './rig-solver.mjs';
import {applyPose,handSurface,measure} from './rig-contact.mjs';
import {twoBone} from './rig-ik.mjs';

// Secondary contact: an artist specifies points in palm and prop local space.
export function supportHand(rig,frames,prop,o,strength){
  if(!o.support)return;
  const b=rig.bones,times=frames.map(f=>f.t),stats={unreachable:0,skipped:0,maxResidualMm:0};
  for(const [i,f] of frames.entries()){
    applyPose(rig,f);
    const target=b.handR.localToWorld(vec(...o.support.propMm).multiplyScalar(.001).applyQuaternion(prop.rotation).add(prop.center));
    const palm=()=>b.handL.localToWorld(vec(...o.support.palmMm).multiplyScalar(.001));
    const start=pos(b.handL),goal=start.clone().add(target.clone().sub(palm()));
    if(goal.distanceTo(pos(b.armL))>rig.report.lengths.armL+rig.report.lengths.foreL)stats.unreachable++;
    if(strength&&!protectedKey(times,i,o.hold)){
      const desired=start.lerp(goal,strength*profileAt(o.gripBlend,f.t));
      if(twoBone(b.armL,b.foreL,b.handL,desired,pos(b.foreL),o.elbow)){
        for(const k of ['armL','foreL','handL'])f.q[k]=b[k].quaternion.clone();
      }else stats.skipped++;
    }
    stats.maxResidualMm=Math.max(stats.maxResidualMm,palm().distanceTo(target)*1000);
  }
  return stats;
}

export function surfaceFor(rig,side){
  if(side==='R')return handSurface(rig);
  const bones={...rig.bones};
  for(const k of Object.keys(bones))if(k.endsWith('R'))bones[k]=bones[k.slice(0,-1)+'L'];
  return handSurface({...rig,bones});
}
export function localGrip(bones,prop,side){
  if(side==='R')return prop;
  const center=bones.handL.worldToLocal(bones.handR.localToWorld(prop.center.clone()));
  const rotation=rot(bones.handL).invert().multiply(rot(bones.handR)).multiply(prop.rotation);
  return {...prop,center,rotation};
}
export function profileAt(keys,t){
  if(!keys.length)return 1;
  const i=keys.findIndex(k=>k.t>=t);
  if(i<0)return keys.at(-1).amount;
  if(i===0)return keys[0].amount;
  const a=keys[i-1],b=keys[i],x=(t-a.t)/(b.t-a.t);
  return a.amount+(b.amount-a.amount)*x*x*(3-2*x);
}
export function dynamicFit(rig,frames,source,prop,surface,side,o,strength){
  const times=frames.map(f=>f.t),knots=[],hand=rig.bones['hand'+side];
  const keys=digits.flatMap(d=>[1,2,3].map(n=>d+n+side));
  if(keys.some(k=>!rig.bones[k]))throw Error('Incomplete digit chain '+side);
  if(!strength)return {knots:0,changed:0};
  let changed=0;
  for(const [i,f] of frames.entries()){
    if(i&&i!==frames.length-1&&f.t-knots.at(-1).t<o.gripSec&&
      !o.gripBlend.some(k=>k.t>frames[i-1].t&&k.t<=f.t))continue;
    applyPose(rig,f);
    const local=localGrip(rig.bones,prop,side),target=hand.localToWorld(local.center.clone());
    const delta={};
    for(const d of digits){
      const k=d+'1'+side,b=rig.bones[k],child=rig.bones[d+'2'+side];
      const axis=pos(child).sub(pos(b)).cross(target.clone().sub(pos(b))).normalize().applyQuaternion(rot(b).invert());
      const base=f.q[k],q=new Quaternion();
      const evaluate=angle=>{
        b.quaternion.copy(base).multiply(q.setFromAxisAngle(axis,angle/degrees));
        b.updateMatrixWorld(true);surface.update(local);
        const m=measure(surface.triangles,local.half,d);
        return m.inset*4+m.gap+.003*angle*angle;
      };
      let best=evaluate(0),selected=0;
      if(best>.05&&axis.lengthSq()>.99){
        for(const a of [-8,-4,-2,2,4,8]){
          const angle=a*strength,loss=evaluate(angle);
          if(loss<best-.01){best=loss;selected=angle}
        }
      }
      if(selected)changed++;
      delta[k]=new Quaternion().setFromAxisAngle(axis,selected/degrees);
      b.quaternion.copy(base).multiply(delta[k]);b.updateMatrixWorld(true);
    }
    knots.push({t:f.t,delta});
  }
  let j=0;
  for(const [i,f] of frames.entries()){
    if(protectedKey(times,i,o.hold))continue;
    while(j+1<knots.length-1&&knots[j+1].t<f.t)j++;
    const a=knots[j],b=knots[j+1],x=(f.t-a.t)/(b.t-a.t);
    const mix=profileAt(o.gripBlend,f.t);
    for(const k of keys){
      const adjusted=f.q[k].clone();
      if(a.delta[k])adjusted.multiply(a.delta[k].clone().slerp(b.delta[k],x*x*(3-2*x)));
      f.q[k]=source[i].q[k].clone().slerp(adjusted,mix).normalize();
    }
  }
  return {knots:knots.length,changed};
}
