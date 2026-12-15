// Compare GLB skin deformation without altering the rig, topology or animation keys.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createRequire} from 'node:module';
import {topology,strain,relax} from './skin-strain.mjs';

const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
export function inspect(raw){
  if(raw.toString('ascii',0,4)!=='glTF'||raw.readUInt32LE(4)!==2||raw.length!==raw.readUInt32LE(8))throw Error('Expected GLB 2.0');
  const end=20+raw.readUInt32LE(12),doc=JSON.parse(raw.subarray(20,end).toString());
  const skins=doc.nodes.filter(n=>n.skin!=null),node=skins[0];
  if(skins.length!==1||doc.buffers.length!==1||doc.buffers[0].uri||!doc.animations?.length||
    doc.nodes.filter(n=>n.mesh===node.mesh).length!==1)throw Error('Expected one animated embedded skin');
  const ps=doc.meshes[node.mesh].primitives,p=ps[0],attrs=p.attributes;
  if(ps.length!==1||p.indices==null||(p.mode??4)!==4||p.extensions||p.targets||
    attrs.JOINTS_1!=null||attrs.WEIGHTS_1!=null)throw Error('Expected indexed triangles, one primitive, four influences and no morphs');
  function writer(id,allowed){
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
    const size={5121:1,5123:2,5126:4}[a.componentType],stride=v.byteStride??4*size;
    const base=end+8+(v.byteOffset??0)+(a.byteOffset??0);
    if(a.type!=='VEC4'||!allowed.includes(a.componentType)||v.extensions||v.buffer!==0||
      a.normalized||a.sparse||stride<4*size||a.count!==doc.accessors[attrs.POSITION].count||
      (a.byteOffset??0)+(a.count-1)*stride+4*size>v.byteLength||
      base+(a.count-1)*stride+4*size>raw.length)throw Error('Unsupported skin accessor');
    return (buf,i,k,val)=>{
      const pos=base+i*stride+k*size;
      if(size===4)buf.writeFloatLE(val,pos);else buf.writeUIntLE(val,pos,size);
    };
  }
  const streamIds=[attrs.JOINTS_0,attrs.WEIGHTS_0];
  for(const id of streamIds){
    const acc=doc.accessors[id];
    if(!acc||doc.accessors.some(x=>x!==acc&&x.bufferView===acc.bufferView)||
       doc.meshes.flatMap(m=>m.primitives).flatMap(p=>Object.values(p.attributes)).filter(v=>v===id).length!==1)
      throw Error('Use dedicated joint and weight buffers');
  }
  const ids=writer(attrs.JOINTS_0,[5121,5123]),weights=writer(attrs.WEIGHTS_0,[5126]);
  // Remove material references only in the in-memory inspection copy.
  for(const mesh of doc.meshes)for(const prim of mesh.primitives)delete prim.material;
  for(const key of ['images','textures','materials','samplers'])delete doc[key];
  const slim=Buffer.from(raw);slim.fill(32,20,end);slim.write(JSON.stringify(doc),20,end-20);
  return {slim,patch(rows,original){
    const buf=Buffer.from(raw);let changed=0;
    rows.forEach((row,i)=>{
      if(row===original[i])return;
      changed++;
      for(let k=0;k<4;k++){
        ids(buf,i,k,row[k]?.[0]??0);weights(buf,i,k,row[k]?.[1]??0);
      }
    });
    return {buf,changed};
  }};
}
async function measure(buf,T,GLTFLoader,fps){
  const asset=inspect(buf);
  const {scene,animations}=await new GLTFLoader().parseAsync(asset.slim.buffer.slice(asset.slim.byteOffset,asset.slim.byteOffset+asset.slim.length),'');
  scene.updateMatrixWorld(true);
  let m;scene.traverse(o=>{if(o.isSkinnedMesh)m=o;});
  const {position,skinIndex,skinWeight}=m.geometry.attributes;
  const points=Array.from({length:position.count},(_,i)=>new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld));
  const top=topology(points,m.geometry.index.array),heat=new Float32Array(points.length);
  const bones=m.skeleton.bones.map(b=>b.name);
  const rows=points.map((_,i)=>[0,1,2,3].map(k=>[skinIndex.getComponent(i,k),skinWeight.getComponent(i,k)]).filter(([,w])=>w>0));
  const clips=[],mixer=new T.AnimationMixer(scene);
  for(const clip of animations){
    const action=mixer.clipAction(clip).setLoop(T.LoopOnce,1);
    action.clampWhenFinished=true;action.play();
    if(!Number.isFinite(clip.duration)||clip.duration<=0)throw Error('Invalid clip duration');
    const result={name:clip.name,duration:clip.duration,maxGapMm:0,maxStretchMm:0,frames:[]};
    for(let frame=0;frame<=Math.ceil(clip.duration*fps);frame++){
      const seconds=Math.min(frame/fps,clip.duration);
      mixer.setTime(seconds);scene.updateMatrixWorld(true);
      for(let i=0;i<points.length;i++)m.getVertexPosition(i,points[i]).applyMatrix4(m.matrixWorld);
      const {gap,stretch,split,peak}=strain(points,top,heat);
      if(gap>result.maxGapMm){result.maxGapMm=gap;result.split={frame,seconds,vertices:split};}
      if(stretch>result.maxStretchMm){
        result.maxStretchMm=stretch;
        result.peak={frame,seconds,...peak,bones:[peak.a,peak.b].map(i=>rows[i].map(([j,w])=>[bones[j],w]))};
      }
      result.frames.push([seconds,stretch,gap]);
    }
    clips.push(result);action.stop();
  }
  const stats={hash:hash(buf),vertices:points.length,edges:top.edges.length,duplicates:top.seams.length,clips};
  return {asset,stats,top,heat,bones,rows};
}
async function main(){
  const {values:o,positionals:args}=parseArgs({allowPositionals:true,options:{
    out:{type:'string'},fps:{type:'string',default:'30'},threshold:{type:'string',default:'10'},
    audit:{type:'boolean'},combined:{type:'string'},hand:{type:'string'},previous:{type:'string'},protect:{type:'string',default:'hand|thumb|pinky|index|middle|ring_|eye|jaw|face|finger|toe'}
  }});
  const fps=Number(o.fps),threshold=Number(o.threshold);
  if(args.length!==1||!o.out||!Number.isInteger(fps)||fps<1||fps>240||!(threshold>0&&Number.isFinite(threshold)))
    throw Error('skin-review.mjs input.glb --out NEW_FOLDER [--fps 30] [--threshold 10] [--audit] [--combined file.glb] [--hand file.glb] [--previous old.glb]');
  if(o.previous&&!o.hand)throw Error('--previous needs --hand');
  const T=await import('three'),{GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const root=path.resolve(o.out),src=fs.readFileSync(args[0]);
  if(fs.existsSync(root)&&fs.readdirSync(root).length)throw Error('Use an empty output folder');
  const base=await measure(src,T,GLTFLoader,fps);
  fs.mkdirSync(root,{recursive:true});
  const save=(name,data)=>fs.writeFileSync(path.join(root,name),data,{flag:'wx'});
  const report={status:'review',fps,thresholdMm:threshold,protect:o.protect,three:T.REVISION,models:[]};
  const protectedBone=new RegExp(o.protect,'i');
  const locked=base.rows.map(row=>row.some(([j])=>protectedBone.test(base.bones[j])));
  const variants=[{id:'original',passes:0,strength:0}];
  if(!o.audit)variants.push({id:'soft',passes:2,strength:.45},{id:'joint',passes:5,strength:.68});
  for(const settings of variants){
    const {id}=settings;
    let stats=base.stats,changed=0,buf=src;
    if(settings.passes){
      const rows=relax(base.top,base.rows,base.heat,locked,{threshold,...settings});
      ({buf,changed}=base.asset.patch(rows,base.rows));
      stats=(await measure(buf,T,GLTFLoader,fps)).stats;
    }
    save(id+'.glb',buf);
    report.models.push({...settings,changed,...stats});
    console.log(id,changed,stats.clips.map(c=>[c.name,+c.maxStretchMm.toFixed(3),+c.maxGapMm.toFixed(3)]));
  }
  for(const id of ['combined','previous','hand']){
    if(!o[id])continue;
    const bytes=fs.readFileSync(o[id]),{stats}=await measure(bytes,T,GLTFLoader,fps);
    if(stats.clips.length!==base.stats.clips.length||stats.clips.some((c,k)=>
      c.name!==base.stats.clips[k].name||c.duration!==base.stats.clips[k].duration))
      throw Error('Comparison needs the same clip names, order and durations');
    save(id+'.glb',bytes);
    report.models.push({...stats,id});
  }
  save('report.json',JSON.stringify(report,null,2));
  const read=file=>fs.readFileSync(new URL(file,import.meta.url));
  save('skin-strain.mjs',read('./skin-strain.mjs'));
  save('index.html',read('./skin-review.html'));
  const threeRoot=path.resolve(path.dirname(createRequire(import.meta.url).resolve('three')),'..');
  for(const file of ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js','LICENSE']){
    const from=path.join(threeRoot,file);
    if(fs.existsSync(from))save(path.basename(file),fs.readFileSync(from,'utf8').replaceAll('../utils/','./'));
  }
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=3;});
