// Measure the deformed triangle surface in palm space, in millimetres.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {inspect} from './skin-review.mjs';
import {topology} from './skin-strain.mjs';

const digits=['thumb','index','middle','ring','pinky'];
const regions=[...digits,'palm','forearm'];
const regionOf=name=>{
  if(name==='RightHand')return 'palm';
  if(name==='RightForeArm')return 'forearm';
  if(/^\w+_0[1-3]_r$/.test(name)&&digits.includes(name.split('_')[0]))return name.split('_')[0];
};
const round=x=>Math.round(x*1000)/1000;
const tri=new T.Triangle(),near=new T.Vector3();
export function distances(points,faces,center,radius){
  const values=Array(regions.length).fill(Infinity);
  for(const [a,b,c,r] of faces){
    tri.a=points[a];tri.b=points[b];tri.c=points[c];
    tri.closestPointToPoint(center,near);
    const d=near.distanceToSquared(center);
    if(d<values[r])values[r]=d;
  }
  return values.map(d=>Math.sqrt(d)-radius);
}
export function quality(gaps){
  if(gaps.length!==regions.length||!gaps.every(Number.isFinite))throw Error('Invalid surface or missing region');
  const depth=Math.max(0,-Math.min(...gaps));
  const finger=gaps.slice(0,5).map(x=>Math.max(x,0));
  const mean=finger.reduce((s,v)=>s+v,0)/5;
  const worst=Math.max(...finger);
  return {mean,worst,depth};
}

// Use a single rigid offset for the entire animation. No frame-by-frame snapping.
export function fitCenter(points,faces,start,radius,checks=[]){
  const cost=p=>{
    const measures=[points,...checks].map(pts=>quality(distances(pts,faces,p,radius)));
    const worst=Math.max(...measures.map(m=>m.depth));
    const loss=m=>m.mean+.46*m.worst;
    return loss(measures[0])+measures.reduce((s,m)=>s+loss(m),0)/measures.length+18*worst;
  };
  let best=start.clone(),score=cost(best);
  // A coarse search prevents a local minimum on the wrong side of a fingertip.
  for(let x=-16;x<=12;x+=4)for(let y=-20;y<=20;y+=4)for(let z=-20;z<=20;z+=4){
    const p=start.clone().add(new T.Vector3(x,y,z));
    if(p.distanceTo(start)>radius)continue;
    const value=cost(p);
    if(value<score){best=p;score=value;}
  }
  for(const step of [3,1,.5,.2,.1]){
    for(let k=0;k<10;k++){
      const prev=best;
      for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1]){
        if(!x&&!y&&!z)continue;
        const p=prev.clone().addScaledVector(new T.Vector3(x,y,z),step);
        if(p.distanceTo(start)>radius||p.x>=0)continue;
        const value=cost(p);
        if(value<score){best=p;score=value;}
      }
      if(prev===best)break;
    }
  }
  return best;
}
async function readSkin(buf){
  const asset=inspect(buf),b=asset.slim;
  const {scene,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');
  scene.updateMatrixWorld(true);
  let m;scene.traverse(o=>{if(o.isSkinnedMesh)m=o;});
  const {position,skinIndex,skinWeight}=m.geometry.attributes;
  const hand=m.skeleton.getBoneByName('RightHand');
  if(!hand)throw Error('Missing RightHand');
  const pts=Array.from({length:position.count},(_,i)=>new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld));
  const names=m.skeleton.bones.map(b=>b.name);
  const rows=pts.map((_,i)=>[0,1,2,3].map(k=>[skinIndex.getComponent(i,k),skinWeight.getComponent(i,k)]).filter(([,w])=>w>0));
  const index=m.geometry.index.array;
  return {asset,m,scene,animations,hand,pts,names,rows,index};
}
function regionWeights(rows,names){
  return rows.map(row=>{
    const sums=new Map();
    for(const [j,w] of row){
      const r=regionOf(names[j]);
      sums.set(r,(sums.get(r)||0)+w);
    }
    return [...sums].sort((a,b)=>b[1]-a[1])[0][0];
  });
}
function prepare(skin){
  const {pts,rows,names,index}=skin;
  const top=topology(pts,index);
  const parts=regionWeights(rows,names);
  const faces=[],used=new Set(),edges=[];
  for(let k=0;k<index.length;k+=3){
    const a=index[k],b=index[k+1],c=index[k+2];
    const r=[parts[a],parts[b],parts[c]];
    if(!r.some(Boolean))continue;
    const label=r[1]===r[2]&&r[1]?r[1]:r.find(Boolean);
    faces.push([a,b,c,regions.indexOf(label)]);
    used.add(a);used.add(b);used.add(c);
  }
  for(const [a,b,len] of top.edges){
    if(!parts[a]||!parts[b]||len<=1e-5)continue;
    const wrist=parts[a]==='forearm'||parts[b]==='forearm';
    if(wrist&&parts[a]===parts[b])continue;
    edges.push([a,b,len,wrist?'wrist':'hand']);
  }
  const seams=top.seams.filter(g=>g.some(i=>used.has(i)));
  for(const g of seams)for(const i of g)used.add(i);
  return {top,parts,faces,edges,seams,used};
}
function poseAt(s,region,mixer,t){
  mixer.setTime(t);s.scene.updateMatrixWorld(true);
  const matrix=new T.Matrix4().copy(s.hand.matrixWorld).invert().multiply(s.m.matrixWorld);
  if(s.hand.getWorldScale(new T.Vector3()).distanceTo(new T.Vector3(1,1,1))>.001)throw Error('Expected metre units and unit palm scale');
  for(const i of region.used)s.m.getVertexPosition(i,s.pts[i]).applyMatrix4(matrix).multiplyScalar(1000);
}
function sample(s,region,center,radius,fps){
  const {faces,edges,seams}=region,heat=new Float32Array(s.pts.length);
  const clips=[],mixer=new T.AnimationMixer(s.scene);
  for(const clip of s.animations){
    const act=mixer.clipAction(clip).setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play();
    const frames=[];
    for(let k=0;k<=Math.ceil(clip.duration*fps);k++){
      const t=Math.min(clip.duration,k/fps);poseAt(s,region,mixer,t);
      const gap=distances(s.pts,faces,center,radius);
      const {mean,worst,depth}=quality(gap);
      const max={wrist:0,hand:0};let seam=0;
      for(const [a,b,len,label] of edges){
        const d=s.pts[a].distanceTo(s.pts[b])-len;
        max[label]=Math.max(max[label],d);
        heat[a]=Math.max(heat[a],d);heat[b]=Math.max(heat[b],d);
      }
      for(const g of seams)for(const a of g)for(const b of g)if(a<b)seam=Math.max(seam,s.pts[a].distanceTo(s.pts[b]));
      frames.push({t,gaps:gap.map(round),mean:round(mean),worst:round(worst),depth:round(depth),hand:round(max.hand),wrist:round(max.wrist),seam:round(seam)});
    }
    clips.push({name:clip.name,frames});act.stop();
  }
  const frames=clips.flatMap(c=>c.frames);
  const peak=Object.fromEntries(['mean','worst','depth','hand','wrist','seam'].map(k=>[k,Math.max(...frames.map(f=>f[k]))]));
  return {heat,record:{center:center.toArray().map(round),peak,clips}};
}

// Keep the total forearm + hand influence constant. Do not smooth across
// fingers or change the contribution of any other joint.
export function wristField(region,rows,names,heat,passes,strength){
  const arm=names.indexOf('RightForeArm'),hand=names.indexOf('RightHand');
  if(arm<0||hand<0)throw Error('Missing wrist bones');
  const {groups,adj,of}=region.top;
  const total=rows.map(r=>r.reduce((s,[b,w])=>s+([arm,hand].includes(b)?w:0),0));
  const ratio=rows.map((r,i)=>(r.find(([b])=>b===hand)?.[1]??0)/(total[i]||1));
  const ok=groups.map(g=>g.every(i=>total[i]>.55));
  const active=groups.map((g,k)=>ok[k]&&g.every(i=>total[i]>.65&&heat[i]>1.5&&
    rows[i].filter(([b])=>b!==arm&&b!==hand).length<=2&&
    rows[i].some(([b])=>b===hand||b===arm))&&
    g.every(i=>Math.abs(ratio[g[0]]-ratio[i])<1e-5));
  let field=groups.map(g=>ratio[g[0]]);
  for(let step=0;step<passes;step++){
    const prev=field;
    field=prev.map((x,i)=>{
      if(!active[i])return x;
      const around=[...adj[i]].filter(j=>ok[j]);
      if(!around.length)return x;
      const delta=around.reduce((sum,j)=>sum+prev[j]-x,0)/around.length;
      return x+strength*delta;
    });
  }
  return rows.map((row,i)=>{
    const k=of[i];
    // Keep two thirds of the original palm weighting at the joint boundary.
    const influence=region.parts?.[i]==='palm' ? .33 : 1;
    const w=ratio[i]+(field[k]-ratio[i])*influence;
    if(!active[k]||Math.abs(w-ratio[i])<1e-6)return row;
    return [...row.filter(([b])=>b!==arm&&b!==hand),[arm,total[i]*(1-w)],[hand,total[i]*w]].filter(([,v])=>v>0);
  });
}

// Courier only. These distances are in millimetres in the bind pose, with
// +Y pointing toward the knuckles and +Z toward the right thumb.
export function palmField({groups,adj,of},rows,names,rest){
  const arm=names.indexOf('RightForeArm');
  if(arm<0)throw Error('Missing RightForeArm');
  const weights=rows.map(row=>row.find(([b])=>b===arm)?.[1]??0);
  const active=groups.map(g=>g.every(i=>weights[i]>1e-6&&weights[i]<.99999&&
    Math.abs(weights[i]-weights[g[0]])<1e-6&&rows[i].every(([b])=>regionOf(names[b]))));
  const ease=T.MathUtils.smoothstep;
  const limit=groups.map(([i])=>{
    const {y,z}=rest[i];
    return 1-Math.max(ease(y,20,65),ease(z,0,85)*ease(y,-48,-16));
  });
  let field=groups.map(([i],k)=>weights[i]*(active[k]?limit[k]:1));
  for(let step=0;step<5;step++){
    const prev=field;
    field=prev.map((w,k)=>{
      if(!active[k]||!adj[k].size)return w;
      let delta=0;
      for(const j of adj[k])delta+=prev[j]-w;
      return Math.min(limit[k],w+.6*delta/adj[k].size);
    });
  }
  return rows.map((row,i)=>{
    const k=of[i],old=weights[i],next=field[k];
    if(!active[k]||Math.abs(old-next)<1e-6)return row;
    const sum=row.reduce((s,[b,w])=>b===arm?s:s+w,0);
    return row.map(([b,w])=>[b,b===arm?next:w*(1-next)/sum]).filter(([,w])=>w>0);
  });
}

export function adjust(raw,angles,thumb){
  const out=Buffer.from(raw);
  const end=20+raw.readUInt32LE(12),doc=JSON.parse(raw.subarray(20,end));
  const touched=new Set();
  for(const clip of doc.animations)for(const channel of clip.channels){
    if(channel.target.path!=='rotation')continue;
    const name=doc.nodes[channel.target.node].name;
    if(!name)continue;
    const match=/^(index|middle|ring|pinky)_0([123])_r$/.exec(name);
    const root=thumb&&name==='thumb_01_r';
    const angle=match?angles[match[1]]?.[Number(match[2])-1]:
      thumb&&name==='thumb_02_r'?thumb.flexion:0;
    if(!angle&&!root)continue;
    const track=clip.samplers[channel.sampler],a=doc.accessors[track.output],v=doc.bufferViews[a.bufferView];
    if(!['LINEAR','STEP'].includes(track.interpolation??'LINEAR')||a.type!=='VEC4'||a.componentType!==5126||a.sparse||
      v.byteStride&&v.byteStride!==16||v.extensions||v.buffer!==0||
      (a.byteOffset??0)+a.count*16>v.byteLength||end+8+(v.byteOffset??0)+v.byteLength>raw.length)
      throw Error('Expected uncompressed quaternion keys');
    if(touched.has(track.output)||doc.animations.flatMap(a=>a.samplers).filter(s=>s.output===track.output).length!==1||
      clip.channels.filter(c=>c.sampler===channel.sampler).length!==1||
      doc.accessors.filter(x=>x.bufferView===a.bufferView).length!==1)throw Error('Shared rotation data');
    touched.add(track.output);
    const delta=root?new T.Quaternion().setFromEuler(new T.Euler(...thumb.palmXYZ.map(T.MathUtils.degToRad))):
      new T.Quaternion().setFromAxisAngle(new T.Vector3(-1,0,0),angle*Math.PI/180);
    for(let i=0;i<a.count;i++){
      const off=end+8+(v.byteOffset||0)+(a.byteOffset||0)+i*(v.byteStride||16);
      const q=new T.Quaternion(...[0,4,8,12].map(x=>raw.readFloatLE(off+x)));
      if(!Number.isFinite(q.lengthSq())||Math.abs(q.lengthSq()-1)>.004)throw Error('Invalid input quaternion');
      (root?q.premultiply(delta):q.multiply(delta)).normalize().toArray().forEach((x,k)=>out.writeFloatLE(x,off+4*k));
    }
  }
  return out;
}

// The optional palm comparison adds thumb opposition for the 28 mm orb only.
const courierThumb={palmXYZ:[-30,-32,0],flexion:30};
const courierCurl={index:[10,8,6],middle:[-7,-6,-5],pinky:[4,4,3]};
function positionFor(base,region,radius){
  const reference=base.animations.find(a=>a.name==='Attack');
  if(!reference||reference.duration<.7)throw Error('Courier Attack 0.700 s required');
  const mixer=new T.AnimationMixer(base.scene);
  const snapshots=[];
  for(const clip of base.animations){
    const action=mixer.clipAction(clip).setLoop(T.LoopOnce,1);
    action.clampWhenFinished=true;action.play();
    for(const time of [0,clip.duration*.5,Math.min(.667,clip.duration)]){
      poseAt(base,region,mixer,time);
      const frame=[];
      for(const i of region.used)frame[i]=base.pts[i].clone();
      snapshots.push(frame);
    }
    action.stop();
  }
  mixer.clipAction(reference).play();poseAt(base,region,mixer,.7);
  const start=new T.Vector3(-radius-12,72,0);
  const fitted=fitCenter(base.pts,region.faces,start,radius,snapshots);
  mixer.stopAllAction();
  return {start,fitted};
}
// Embed a visual sphere for review in DCC tools. Collision uses its analytic radius.
export function withSphere(raw,center,radius){
  const end=20+raw.readUInt32LE(12);
  const doc=JSON.parse(raw.subarray(20,end)),chunks=[raw.subarray(end+8)];
  const hand=doc.nodes.find(n=>n.name==='RightHand');
  if(!hand)throw Error('Missing RightHand');
  const sphere=new T.SphereGeometry(radius/1000,80,56);
  let offset=chunks[0].length;
  function append(attribute,type,componentType,target){
    const array=attribute.array;
    const data=Buffer.from(array.buffer,array.byteOffset,array.byteLength);
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length,target})-1;
    chunks.push(data);offset+=data.length;
    const pad=(4-offset%4)%4;
    if(pad){chunks.push(Buffer.alloc(pad));offset+=pad;}
    const a={bufferView,componentType,type,count:attribute.count};
    if(attribute===sphere.attributes.position){
      sphere.computeBoundingBox();a.min=sphere.boundingBox.min.toArray();a.max=sphere.boundingBox.max.toArray();
    }
    return doc.accessors.push(a)-1;
  }
  const attributes={POSITION:append(sphere.attributes.position,'VEC3',5126,34962),
    NORMAL:append(sphere.attributes.normal,'VEC3',5126,34962)};
  const indices=append(sphere.index,'SCALAR',5123,34963);
  const material=(doc.materials??=[]).push({name:'Jade',pbrMetallicRoughness:{
    baseColorFactor:[.021,.42,.42,1],metallicFactor:.25,roughnessFactor:.26}})-1;
  const mesh=doc.meshes.push({name:'Orb',primitives:[{attributes,indices,material}]})-1;
  const node=doc.nodes.push({name:'ContactOrb',mesh,translation:center.map(v=>v/1000)})-1;
  (hand.children??=[]).push(node);
  doc.buffers[0].byteLength=offset;
  const json=Buffer.from(JSON.stringify(doc)),size=(json.length+3)&~3;
  const header=Buffer.alloc(28+size,32);
  [0x46546c67,2,28+size+offset,size,0x4e4f534a].forEach((n,i)=>header.writeUInt32LE(n,i*4));
  json.copy(header,20);header.writeUInt32LE(offset,20+size);header.writeUInt32LE(0x004e4942,24+size);
  sphere.dispose();
  return Buffer.concat([header,...chunks]);
}

async function run(){
  const usage='node hand-contact.mjs courier.glb --out new-folder [--radius 28] [--palm]';
  const {values,positionals}=parseArgs({allowPositionals:true,options:{out:{type:'string'},radius:{type:'string',default:'28'},palm:{type:'boolean'},help:{type:'boolean',short:'h'}}});
  if(values.help){console.log(usage);return;}
  const radius=Number(values.radius),dir=values.out,fps=30;
  if(!dir||positionals.length!==1||!(radius>=15&&radius<=40))throw Error(usage);
  if(fs.existsSync(dir)&&fs.readdirSync(dir).length)throw Error('Use a new folder');
  if(values.palm&&radius!==28)throw Error('--palm requires the 28 mm courier orb');
  const raw=fs.readFileSync(positionals[0]),base=await readSkin(raw),region=prepare(base);
  const extended=adjust(raw,courierCurl);
  const {start,fitted}=positionFor(await readSkin(extended),region,radius);
  const only=values.palm?null:positionFor(base,region,radius).fitted;
  const report={courierCurl,status:'review',fps,radius,regions,faces:region.faces.length,edges:region.edges.length,models:[]};
  fs.mkdirSync(dir,{recursive:true});
  const save=(name,data)=>fs.writeFileSync(path.join(dir,name),data,{flag:'wx'});
  const old=sample(base,region,start,radius,fps);

  const {rows,names}=base;
  const wrist=wristField(region,rows,names,old.heat,3,.65);
  let palm;
  if(values.palm){
    report.comparison='palm';
    report.thumb=courierThumb;
    const previous=await readSkin(inspect(extended).patch(wrist,rows).buf);
    const inverse=previous.hand.matrixWorld.clone().invert();
    const rest=previous.pts.map(p=>p.applyMatrix4(inverse).multiplyScalar(1000));
    palm=palmField(region.top,previous.rows,names,rest);
    // Restore row identity for unchanged vertices when patching the source.
    palm=palm.map((row,i)=>row===previous.rows[i]?wrist[i]:row);
  }
  const variants=values.palm?
    [['base',extended,wrist],['soft',extended,palm],['smooth',adjust(extended,{},courierThumb),palm]]:
    [['base',raw,rows],['soft',raw,rows],['smooth',extended,wrist]];
  for(const [id,source,safe] of variants){
    const [passes,strength]=safe===rows?[0,0]:[3,.65];
    const {buf,changed}=inspect(source).patch(safe,rows);
    const skin=await readSkin(buf);
    const {record}=!values.palm&&id==='base'?old:sample(skin,region,only&&id==='soft'?only:fitted,radius,fps);
    const hash=createHash('sha256').update(buf).digest('hex');
    report.models.push({id,passes,strength,changed,hash,...record});
    const focus=record.clips.find(c=>c.name==='Attack').frames[21];
    console.log(id,changed,record.center,'peak',record.peak,'0.7s',focus);
    save(id+'.glb',buf);
    if(id==='smooth')save('courier-orb.glb',withSphere(buf,record.center,radius));
  }
  save('contact.json',JSON.stringify(report,null,2));
  save('index.html',fs.readFileSync(new URL('./hand-contact.html',import.meta.url)));
  const root=path.resolve(path.dirname(createRequire(import.meta.url).resolve('three')),'..');
  for(const f of ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js','LICENSE']){
    save(path.basename(f),fs.readFileSync(path.join(root,f),'utf8').replaceAll('../utils/','./'));
  }
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  run().catch(e=>{console.error(e.message);process.exitCode=3;});
}
