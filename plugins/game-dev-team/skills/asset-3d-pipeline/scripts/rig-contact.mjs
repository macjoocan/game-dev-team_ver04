import {Box3,BoxGeometry,Matrix4,Quaternion,Triangle} from 'three';
import {vec,digits,pos,rot,degrees} from './rig-solver.mjs';

export function applyPose(rig,f){
  rig.bones.hip.position.copy(f.p);
  for(const [k,q] of Object.entries(f.q))rig.bones[k].quaternion.copy(q);
  rig.scene.updateMatrixWorld(true);
}

// The loader normalizes skin weights. Check original accessor data as well.
export function auditWeights({doc,bin,meshes,bones}){
  let invalid=0,count=0,unnormalized=0,leak=0;
  const raw=doc.nodes.filter(n=>n.skin!=null).flatMap(n=>doc.meshes[n.mesh].primitives);
  for(const p of raw){
    const a=doc.accessors[p.attributes.WEIGHTS_0],v=doc.bufferViews[a.bufferView];
    const size={5121:1,5123:2,5126:4}[a.componentType];
    if(!size||a.sparse||a.type!=='VEC4'||p.attributes.WEIGHTS_1!=null||size!==4&&!a.normalized)
      throw Error('Expected four ordinary skin weights');
    for(let i=0;i<a.count;i++){
      let sum=0;
      for(let j=0;j<4;j++){
        const off=(v.byteOffset??0)+(a.byteOffset??0)+i*(v.byteStride??size*4)+j*size;
        const w=size===4?bin.readFloatLE(off):bin.readUIntLE(off,size)/(2**(size*8)-1);
        if(!Number.isFinite(w)||w<0)invalid++;
        sum+=w;
      }
      if(!sum)invalid++;
      if(Math.abs(sum-1)>.002)unnormalized++;
      count++;
    }
  }
  for(const mesh of meshes){
    const {skinIndex,skinWeight}=mesh.geometry.attributes,list=mesh.skeleton.bones;
    for(let i=0;i<skinIndex.count;i++){
      let distal=0,fore=0;
      for(let j=0;j<4;j++){
        const b=list[skinIndex.getComponent(i,j)],w=skinWeight.getComponent(i,j);
        if(!b)invalid++;
        if(b===bones.foreR)fore+=w;
        if(b&&digits.some(d=>b===bones[d+'3R']||b===bones[d+'2R']))distal+=w;
      }
      if(distal>.3&&fore>.1)leak++;
    }
  }
  if(invalid||unnormalized)throw Error('Invalid skin weights or indices: '+invalid+', non-unit sums: '+unnormalized);
  return {vertices:count,invalid,unnormalized,forearmOnDistalRight:leak};
}

export function attachment(rig,opts){
  const {bones:b,names}=rig,hand=b.handR;
  const name=opts.grip??(names.has('StudySword_Grip')?'StudySword_Grip':null);
  if(name){
    const obj=names.get(name);
    if(!obj?.isMesh||obj.parent!==hand||obj.isSkinnedMesh)throw Error('Grip must be a rigid right hand child');
    const group=opts.parts??(name==='StudySword_Grip'?['StudySword_Grip','StudySword_Guard','StudySword_Blade']:[name]);
    if(!Array.isArray(group)||!group.includes(name)||new Set(group).size!==group.length)throw Error('Invalid prop group');
    const ids=group.map(n=>{
      const part=names.get(n);
      if(!part?.isMesh||part.parent!==hand||part.isSkinnedMesh||rig.doc.nodes[rig.nodes.indexOf(part)].matrix)
        throw Error('Invalid rigid part '+n);
      return rig.nodes.indexOf(part);
    });
    obj.geometry.computeBoundingBox();
    const box=obj.geometry.boundingBox;
    const half=box.getSize(vec()).multiply(obj.scale).multiplyScalar(.5);
    if(Math.min(...half.toArray())<=0)throw Error('Empty grip');
    const center=box.getCenter(vec()).applyMatrix4(obj.matrix);
    return {ids,name,center,rotation:obj.quaternion.clone(),half};
  }
  // A neutral box for rigs without an authored prop. Use their knuckle plane.
  const a=hand.worldToLocal(pos(b.index1R)),c=hand.worldToLocal(pos(b.pinky1R));
  const y=a.clone().lerp(c,.5).normalize(),z=a.clone().sub(c).normalize();
  const x=vec().crossVectors(y,z).normalize();
  if(x.lengthSq()<.99)throw Error('Invalid finger spread');
  const half=vec(...opts.boxMm).multiplyScalar(.0005);
  const center=a.lerp(c,.5).addScaledVector(x,-(half.x+.012));
  const rotation=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,vec().crossVectors(x,y)));
  return {ids:[],name:'ReviewBox',center,rotation,half};
}

export function handSurface(rig){
  const {bones}=rig,sets=[];
  for(const m of rig.meshes){
    const {skinIndex,skinWeight}=m.geometry.attributes;
    const parts=[],points=[],triangles=[];
    const labels=m.skeleton.bones.map(b=>b===bones.handR?'palm':digits.find(d=>[1,2,3].some(i=>bones[d+i+'R']===b)));
    for(let i=0;i<skinIndex.count;i++){
      let best=0;
      for(let j=0;j<4;j++){
        const w=skinWeight.getComponent(i,j);
        if(w>best){best=w;parts[i]=labels[skinIndex.getComponent(i,j)]}
      }
    }
    const idx=m.geometry.index?.array;
    for(let k=0;k<(idx?.length??skinIndex.count);k+=3){
      const ids=[k,k+1,k+2].map(i=>idx?idx[i]:i);
      const labels=ids.map(i=>parts[i]);
      if(!labels.some(Boolean))continue;
      const label=labels.find(x=>x&&labels.filter(y=>x===y).length>1)??labels.find(Boolean);
      for(const i of ids)points[i]??=vec();
      triangles.push({label,tri:new Triangle(...ids.map(i=>points[i]))});
    }
    if(triangles.length)sets.push({m,points,triangles,indices:Object.keys(points).map(Number)});
  }
  const triangles=sets.flatMap(s=>s.triangles);
  for(const d of digits)if(!triangles.some(x=>x.label===d))throw Error('No measurable right '+d+' surface');
  return {triangles,update(prop){
    const frame=new Matrix4().compose(prop.center,prop.rotation,vec(1,1,1));
    const inv=rig.bones.handR.matrixWorld.clone().multiply(frame).invert();
    for(const {m,points,indices} of sets){
      const mat=inv.clone().multiply(m.matrixWorld);
      for(const i of indices)m.getVertexPosition(i,points[i]).applyMatrix4(mat);
    }
  }};
}

const box=new Box3(),closest=vec(),zero=vec();
export function measure(triangles,half,only=null){
  const gaps={},hits=[];
  box.max.copy(half);box.min.copy(half).negate();
  for(const {label,tri} of triangles){
    if(only&&label!==only)continue;
    const p=tri.closestPointToPoint(zero,closest);
    const gap=box.distanceToPoint(p);
    gaps[label]=Math.min(gaps[label]??Infinity,gap);
    if(box.intersectsTriangle(tri)){hits.push(tri);gaps[label]=0}
  }
  let lo=0,hi=Math.min(...half.toArray());
  if(hits.length)for(let i=0;i<10;i++){
    const mid=(lo+hi)/2;
    box.max.copy(half).addScalar(-mid);box.min.copy(box.max).negate();
    if(hits.some(tri=>box.intersectsTriangle(tri)))lo=mid;else hi=mid;
  }
  const values=(only?[only]:digits).map(d=>gaps[d]*1000);
  return {inset:lo*1000,gap:values.reduce((s,v)=>s+v,0)/values.length,worstGap:Math.max(...values)};
}

export function fit(rig,frames,prop,surface,strength,opts){
  const base=prop.center.clone(),deltas={};
  const representative=frames[Math.floor(frames.length/2)];
  const cost=m=>m.inset*4+m.gap+.25*m.worstGap;
  applyPose(rig,representative);
  let poseSource='retarget';
  // A relaxed hand on the motion rig may cut through the target prop.
  // Only borrow an authored finger pose if it improves the measured fit.
  if(strength&&prop.ids.length&&opts.borrowPose){
    const keys=digits.flatMap(d=>[1,2,3].map(i=>d+i+'R'));
    const test=frame=>{
      applyPose(rig,frame);surface.update(prop);
      return cost(measure(surface.triangles,prop.half));
    };
    let best=test(representative)*.8,chosen;
    for(const clip of rig.animations){
      const candidate={...representative.q};
      let count=0;
      for(const k of keys){
        const track=clip.tracks.find(t=>t.name===rig.bones[k].name+'.quaternion');
        if(!track)continue;
        candidate[k]=new Quaternion().fromArray(track.createInterpolant().evaluate(0)).normalize();
        count++;
      }
      if(count!==keys.length)continue;
      const loss=test({...representative,q:candidate});
      if(loss<best){best=loss;chosen=candidate;poseSource=clip.name}
    }
    if(chosen)for(const f of frames)for(const k of keys)f.q[k]=chosen[k].clone();
    applyPose(rig,representative);
  }
  const step=(prop.ids.length?opts.travelMm:opts.proxyTravelMm)*.001*strength;
  if(step>0){
    let best=Infinity,chosen=base;
    for(const x of [-1,-.5,0,.5,1])for(const y of [-1,-.5,0,.5,1])for(const z of [-1,-.5,0,.5,1]){
      const v=vec(x,y,z);
      if(v.lengthSq()>1)continue;
      prop.center.copy(base).addScaledVector(v.clone().applyQuaternion(prop.rotation),step);
      surface.update(prop);
      const loss=cost(measure(surface.triangles,prop.half))+.15*v.length();
      if(loss<best){chosen=prop.center.clone();best=loss}
    }
    prop.center.copy(chosen);
  }
  if(strength)for(const d of digits){
    const names=[1,2,3].map(i=>d+i+'R');
    const chain=names.map(k=>rig.bones[k]);
    // Derive flexion axes from the posed digit and the contact centre.
    const target=rig.bones.handR.localToWorld(prop.center.clone());
    const axes=chain.map((b,i)=>{
      const tangent=i<2?pos(chain[i+1]).sub(pos(b)):pos(b).sub(pos(chain[i-1]));
      return tangent.cross(target.clone().sub(pos(b))).normalize().applyQuaternion(rot(b).invert());
    });
    const angles=[0,0,0],q=new Quaternion();
    function evaluate(){
      for(const [i,k] of names.entries()){
        chain[i].quaternion.copy(representative.q[k]).multiply(q.setFromAxisAngle(axes[i],angles[i]/degrees));
      }
      chain[0].updateMatrixWorld(true);surface.update(prop);
      const end=chain[2].localToWorld(chain[2].position.clone().multiplyScalar(.75));
      const local=rig.bones.handR.worldToLocal(end).sub(prop.center).applyQuaternion(prop.rotation.clone().invert());
      const tipGap=box.set(prop.half.clone().negate(),prop.half).distanceToPoint(local)*1000;
      return cost(measure(surface.triangles,prop.half,d))+tipGap*.3+angles.reduce((n,x)=>n+x*x,0)*.001;
    }
    let best=evaluate();
    for(const size of [16,8,4,2])for(let i=0;i<3;i++){
      const old=angles[i];let selected=old;
      for(const sign of [-1,1]){
        angles[i]=old+sign*size*strength;
        if(Math.abs(angles[i])>opts.curl*strength||axes[i].lengthSq()<.99)continue;
        const loss=evaluate();
        if(loss<best){selected=angles[i];best=loss}
      }
      angles[i]=selected;
    }
    evaluate();deltas[d]=angles;
    for(const f of frames)for(const [i,k] of names.entries()){
      f.q[k]=f.q[k].clone().multiply(q.setFromAxisAngle(axes[i],angles[i]/degrees)).normalize();
    }
  }
  return {shift:prop.center.clone().sub(base).toArray(),deltas,poseSource};
}

export function writeProp(doc,prop,shift,handId,add){
  if(prop.ids.length){
    for(const id of prop.ids){
      const node=doc.nodes[id];
      node.translation=(node.translation??[0,0,0]).map((x,i)=>x+shift[i]);
    }
  }else{
    const geom=new BoxGeometry(...prop.half.clone().multiplyScalar(2).toArray());
    const material=(doc.materials??=[]).push({name:'ReviewBoxMat',pbrMetallicRoughness:{
      baseColorFactor:[.052,.35,.38,1],metallicFactor:.08,roughnessFactor:.6}})-1;
    const primitive={material,attributes:{POSITION:add(geom.attributes.position.array,3,true),NORMAL:add(geom.attributes.normal.array,3)},
      indices:add(geom.index.array,1)};
    const mesh=doc.meshes.push({primitives:[primitive]})-1;
    const id=doc.nodes.push({name:prop.name,mesh,translation:prop.center.toArray(),rotation:prop.rotation.toArray()})-1;
    doc.nodes[handId].children.push(id);
    geom.dispose();
  }
}
