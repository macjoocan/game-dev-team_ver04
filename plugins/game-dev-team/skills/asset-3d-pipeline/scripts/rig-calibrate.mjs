import {Matrix4} from 'three';
import {loadRig,pos,vec,digits,sides,rot} from './rig-solver.mjs';
import {auditWeights,applyPose} from './rig-contact.mjs';
import {pack} from './motion-filter.mjs';
import {topology,relax} from './skin-strain.mjs';

// Append independent streams. Never edit an accessor shared by another mesh.
function builder(rig){
  const doc=structuredClone(rig.doc),chunks=[rig.bin];
  let size=rig.bin.length;
  function add(a,type,width){
    const bytes=Buffer.from(a.buffer,a.byteOffset,a.byteLength);
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:size,byteLength:bytes.length})-1;
    chunks.push(bytes);size+=bytes.length;
    return doc.accessors.push({bufferView,count:a.length/width,type,componentType:a instanceof Uint16Array?5123:5126})-1;
  }
  return {doc,add,finish(){
    doc.buffers[0].byteLength=size;
    return pack(doc,Buffer.concat(chunks));
  }};
}

function analyse(rig,m,primitive){
  const {skinIndex,skinWeight,position}=m.geometry.attributes;
  const list=m.skeleton.bones,edits=[],edges=[],affected=new Set(),seams=[],seen=new Map();
  const joints=new Uint16Array(position.count*4),weights=new Float32Array(position.count*4);
  const rest=[],pivots=[];
  const channels=sides.map(s=>({
    s,hand:list.indexOf(rig.bones['hand'+s]),fore:list.indexOf(rig.bones['fore'+s]),
    distal:new Set(digits.flatMap(d=>[2,3].map(n=>list.indexOf(rig.bones[d+n+s])))),
    sum:vec(),mass:0
  })).filter(c=>c.hand>=0&&c.fore>=0);
  for(let i=0;i<position.count;i++){
    const row=new Map(),v=m.getVertexPosition(i,vec()).applyMatrix4(m.matrixWorld);
    rest.push(v);
    for(let j=0;j<4;j++){
      const id=skinIndex.getComponent(i,j),w=skinWeight.getComponent(i,j);
      if(w>0)row.set(id,(row.get(id)??0)+w);
    }
    for(const c of channels){
      const a=row.get(c.fore)??0,h=row.get(c.hand)??0;
      if(a||h)affected.add(i);
      const d=[...row].reduce((sum,[k,w])=>sum+(c.distal.has(k)?w:0),0);
      if(a>.1&&d>.3){
        row.delete(c.fore);row.set(c.hand,h+a);edits.push(i);
      }
      const influence=Math.min(a,h);
      if(influence>.05&&v.distanceTo(pos(rig.bones['hand'+c.s]))<.07){
        c.sum.addScaledVector(v,influence);c.mass+=influence;
      }
    }
    let j=i*4;
    for(const [id,w] of row){joints[j]=id;weights[j++]=w}
  }
  for(const c of channels)if(c.mass>1){
    const delta=c.sum.divideScalar(c.mass).sub(pos(rig.bones['hand'+c.s]));
    pivots.push({s:c.s,delta,mass:c.mass});
  }
  const idx=m.geometry.index?.array,needed=new Set();
  for(let i=0;i<(idx?.length??position.count);i++){
    const n=i%3===2?i-2:i+1,a=idx?idx[i]:i,b=idx?idx[n]:n;
    if(!affected.has(a)&&!affected.has(b))continue;
    edges.push([a,b,rest[a].distanceTo(rest[b])*1000]);needed.add(a);needed.add(b);
  }
  for(const i of needed){
    const key=rest[i].toArray().map(x=>x.toFixed(6)).join(',');
    if(seen.has(key))seams.push([seen.get(key),i]);else seen.set(key,i);
  }
  const heat=new Float32Array(position.count);
  const rows=rest.map((_,i)=>[0,1,2,3].map(j=>[skinIndex.getComponent(i,j),skinWeight.getComponent(i,j)]).filter(x=>x[1]>0));
  return {primitive,joints,weights,edits,rest,pivots,edges,seams,needed:[...needed],heat,rows,affected,
    indices:idx??rest.map((_,i)=>i)};
}

function smoothSet(set){
  const top=topology(set.rest,set.indices);
  const locked=set.rows.map((_,i)=>!set.affected.has(i));
  const adjusted=relax(top,set.rows,set.heat,locked,{threshold:6,passes:2,strength:.3});
  const joints=new Uint16Array(set.joints.length),weights=new Float32Array(joints.length),edits=[];
  for(const [i,row] of adjusted.entries()){
    if(row!==set.rows[i])edits.push(i);
    for(const [j,[id,w]] of row.entries()){joints[4*i+j]=id;weights[4*i+j]=w}
  }
  return {...set,joints,weights,edits};
}

function candidate(rig,sets,weights,pivots){
  const {doc,add,finish}=builder(rig);
  if(weights)for(const set of sets)if(set.edits.length){
    const a=doc.meshes[set.primitive.meshes].primitives[set.primitive.primitives].attributes;
    a.JOINTS_0=add(set.joints,'VEC4',4);a.WEIGHTS_0=add(set.weights,'VEC4',4);
  }
  if(pivots.length){
    const skin=doc.skins[0],inv=rig.meshes[0].skeleton.boneInverses.map(m=>m.clone());
    for(const {s,delta} of pivots){
      const k='hand'+s,id=rig.ids[k],node=doc.nodes[id],b=rig.bones[k];
      const parentDelta=delta.clone().applyQuaternion(rot(b.parent).invert());
      node.translation=b.position.clone().add(parentDelta).toArray();
      const local=delta.clone().applyQuaternion(rot(b).invert()).divide(b.scale);
      for(const child of node.children??[]){
        const n=doc.nodes[child];
        if(n.matrix)throw Error('TRS children required for pivot correction');
        n.translation=vec(...(n.translation??[0,0,0])).sub(local).toArray();
      }
      inv[skin.joints.indexOf(id)].premultiply(new Matrix4().makeTranslation(...local.negate().toArray()));
    }
    skin.inverseBindMatrices=add(Float32Array.from(inv.flatMap(m=>m.toArray())),'MAT4',16);
  }
  return finish();
}

function evaluate(rig,sets,frames,heat=false){
  const result={stretch:0,compression:0,seam:0,restMm:0,mean:0};
  let total=0,count=0;
  const points=sets.map(set=>set.rest.map(()=>vec()));
  for(const f of [null,...frames]){
    if(f)applyPose(rig,f);
    for(const [j,set] of sets.entries()){
      const m=rig.meshes[j],p=points[j];
      for(const i of set.needed){
        m.getVertexPosition(i,p[i]).applyMatrix4(m.matrixWorld);
        if(!f)result.restMm=Math.max(result.restMm,p[i].distanceTo(set.rest[i])*1000);
      }
      if(!f)continue;
      for(const [a,b,len] of set.edges){
        const change=p[a].distanceTo(p[b])*1000-len;
        if(heat)for(const i of [a,b])set.heat[i]=Math.max(set.heat[i],Math.abs(change));
        result.stretch=Math.max(result.stretch,change);
        result.compression=Math.max(result.compression,-change);
        total+=Math.abs(change);count++;
      }
      for(const [a,b] of set.seams)result.seam=Math.max(result.seam,p[a].distanceTo(p[b])*1000);
    }
  }
  result.mean=total/count;
  if(!Object.values(result).every(Number.isFinite))throw Error('No measurable forearm edges');
  return result;
}

export async function calibrateSkin(raw,poses,o){
  const rig=await loadRig(raw,o.targetMap,true);
  auditWeights(rig);
  if(rig.doc.skins.length!==1||rig.doc.nodes.filter(n=>n.skin!=null).length!==1||
    rig.primitives.some(p=>p?.meshes==null||p.primitives==null))
    return {raw,report:{status:'unsupported-skin-layout'}};
  const sets=rig.meshes.map((m,i)=>analyse(rig,m,rig.primitives[i]));
  const leaks=sets.reduce((n,s)=>n+s.edits.length,0);
  const pivots=[];
  for(const s of sides){
    const best=sets.flatMap(v=>v.pivots).filter(v=>v.s===s).sort((a,b)=>b.mass-a.mass)[0];
    if(best&&!o.hold.length&&best.delta.length()>.0001)
      pivots.push({s,delta:best.delta.clone().clampLength(0,o.pivotMm*.001)});
  }
  const baseline=evaluate(await loadRig(raw,o.targetMap,true),sets,poses,true);
  const relaxed=sets.map(smoothSet);
  const options=[{id:'original',buf:raw}];
  if(relaxed.some(s=>s.edits.length))options.push({id:'smooth',buf:candidate(rig,relaxed,true,[])});
  if(leaks)options.push({id:'weights',buf:candidate(rig,sets,true,[])});
  if(pivots.length){
    options.push({id:'pivot',buf:candidate(rig,sets,false,pivots)});
    if(leaks)options.push({id:'both',buf:candidate(rig,sets,true,pivots)});
  }
  const trials=[];
  let chosen=options[0],best=Infinity;
  for(const option of options){
    const check=await loadRig(option.buf,o.targetMap,true);
    auditWeights(check);
    const metrics=option.id==='original'?baseline:evaluate(check,sets,poses);
    const ref=trials[0]??metrics;
    const eligible=metrics.restMm<.01&&metrics.seam<=ref.seam+.01&&metrics.stretch<=ref.stretch+.02&&
      metrics.compression<=ref.compression+.02&&metrics.mean<=ref.mean+.002;
    const score=metrics.stretch+metrics.compression+metrics.mean+metrics.seam;
    trials.push({id:option.id,eligible,...metrics});
    if(eligible&&score<best-.001){chosen=option;best=score}
  }
  return {raw:chosen.buf,report:{status:'review',selected:chosen.id,leaks,pivots,keys:poses.length,
    smoothedVertices:relaxed.reduce((n,s)=>n+s.edits.length,0),trials}};
}
