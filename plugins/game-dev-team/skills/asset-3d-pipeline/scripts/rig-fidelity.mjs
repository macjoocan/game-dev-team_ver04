import {Quaternion} from 'three';
import {pos,rot,vec,sides,degrees} from './rig-solver.mjs';

const views=[0,Math.PI/2].flatMap(yaw=>Array.from({length:8},(_,i)=>{
  const a=i*Math.PI/4;
  return vec(Math.cos(a)*Math.cos(yaw),Math.sin(a),Math.cos(a)*Math.sin(yaw));
}));
export function snapshot(bones,meshes=[]){
  const p={},q={};
  for(const s of sides){
    for(const k of ['arm','fore','hand','shin','foot'])p[k+s]=pos(bones[k+s]).toArray();
    q[s]=rot(bones['hand'+s]).toArray();
  }
  // Sparse projected support distances, not a rendered silhouette comparison.
  const extent=views.map(()=>-Infinity),point=vec();
  for(const m of meshes){
    const count=m.geometry.attributes.position.count,step=Math.ceil(count/512);
    for(let i=0;i<count;i+=step){
      m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld);
      for(let j=0;j<views.length;j++)extent[j]=Math.max(extent[j],views[j].dot(point));
    }
  }
  return {p,q,extent:meshes.length?extent:[]};
}
const distance=(a,b)=>vec(...a).distanceTo(vec(...b))*1000;
function peak(rows,k){
  let t=0,speed=0;
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];
    const v=distance(a.pose.p[k],b.pose.p[k])/(b.t-a.t);
    if(v>speed){t=b.t;speed=v}
  }
  return {t,speed};
}
export function fidelity(base,rows,o){
  if(base.length!==rows.length||!rows.length)throw Error('Mismatched samples');
  const result={pathMm:0,orientationDeg:0,limbMm:0,extentMm:0,peakShiftMs:0,speedChange:0,peaks:{},checkpoints:[]};
  for(const [i,r] of rows.entries()){
    const ref=base[i];
    if(ref.t!==r.t)throw Error('Mismatched sample times');
    const delta={pathMm:0,orientationDeg:0,limbMm:0,extentMm:0};
    for(const [j,x] of r.pose.extent.entries())delta.extentMm=Math.max(delta.extentMm,Math.abs(x-ref.pose.extent[j])*1000);
    for(const [k,v] of Object.entries(r.pose.p)){
      const mm=distance(v,ref.pose.p[k]);
      delta.limbMm=Math.max(delta.limbMm,mm);
      if(k.startsWith('hand'))delta.pathMm=Math.max(delta.pathMm,mm);
    }
    for(const s of sides)delta.orientationDeg=Math.max(delta.orientationDeg,
      new Quaternion(...ref.pose.q[s]).angleTo(new Quaternion(...r.pose.q[s]))*degrees);
    for(const k of Object.keys(delta)){
      if(!Number.isFinite(delta[k]))throw Error('Invalid geometry delta '+k);
      result[k]=Math.max(result[k],delta[k]);
    }
    r.delta=delta;
    if(o.inspectTimes?.some(t=>Math.abs(t-r.t)<1e-6))result.checkpoints.push({t:r.t,...delta});
  }
  for(const side of sides){
    const k='hand'+side,a=peak(base,k),b=peak(rows,k);
    result.peaks[side]={base:a,current:b};
    if(a.speed<100)continue;
    result.speedChange=Math.max(result.speedChange,Math.abs(b.speed/a.speed-1));
    // Do not report a timing change when two nearly equal peaks exchange ranks.
    const sameTime=rows.findIndex(r=>r.t===a.t);
    const v=distance(rows[sameTime-1].pose.p[k],rows[sameTime].pose.p[k])/(a.t-rows[sameTime-1].t);
    if(v<b.speed*.99)result.peakShiftMs=Math.max(result.peakShiftMs,Math.abs(a.t-b.t)*1000);
  }
  result.exceeded=Object.keys(o.fidelity).filter(k=>result[k]>o.fidelity[k]);
  return result;
}

export function intervals(rows,o){
  const list=[];
  let group;
  for(const [i,r] of rows.entries()){
    if(!r.flags.length){group=null;continue}
    if(!group){group={start:r.t,end:r.t,count:0,severity:0};list.push(group)}
    group.end=r.t;group.count++;
    const dt=((rows[i+1]?.t??r.t)-(rows[i-1]?.t??r.t))/2;
    for(const flag of r.flags){
      const x=flag.split('.').reduce((v,k)=>v[k],r);
      group.severity+=dt*Math.max(0,x/o[flag.split('.').at(-1)]-1);
    }
  }
  return list;
}

export function compareCandidates(a,b){
  return a.fidelity.exceeded.length-b.fidelity.exceeded.length ||
    a.severity-b.severity || a.score-b.score || a.strength-b.strength;
}
