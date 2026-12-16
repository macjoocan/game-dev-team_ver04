import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {AnimationMixer,LoopOnce} from 'three';
import {pack} from './motion-filter.mjs';
import {loadRig,retarget,calibrate,correct,jointMetrics,protectedKey,rot,sides,degrees,digits,smoothWorld} from './rig-solver.mjs';
import {auditWeights,attachment,fit,handSurface,measure,writeProp} from './rig-contact.mjs';
import {snapshot,fidelity,intervals,compareCandidates} from './rig-fidelity.mjs';
import {distribute,plant,slip} from './rig-ik.mjs';
import {dynamicFit,surfaceFor,localGrip,supportHand} from './rig-grip.mjs';
import {calibrateSkin} from './rig-calibrate.mjs';
import {sequence,compareCuts} from './rig-transition.mjs';
import {godotProbe} from './rig-godot.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
export const defaults={borrowPose:true,bend:55,elbow:140,reverse:10,twistRate:1200,worldRate:4000,
  rollDeg:24,worldBlend:.45,gripSec:.10,gripBlend:[],bothHands:false,support:null,repairSkin:false,pivotMm:2,
  contacts:[],lockMm:35,groundMm:40,releaseSec:.06,fidelity:{pathMm:12,limbMm:45,extentMm:100,orientationDeg:55,peakShiftMs:25,speedChange:.12},
  inset:2,worstGap:10,curl:30,travelMm:6,proxyTravelMm:28,boxMm:[35,35,155],hold:[],poles:{},sourceMap:{},targetMap:{}};
export function settings(input={}){
  const o={...defaults,...input};
  for(const k of ['bothHands','repairSkin'])if(typeof o[k]!=='boolean')throw Error('Invalid '+k);
  if(!o.fidelity||typeof o.fidelity!=='object'||Array.isArray(o.fidelity))throw Error('Invalid fidelity');
  o.fidelity={...defaults.fidelity,...o.fidelity};
  for(const [k,v] of Object.entries(o.fidelity))if(!Object.hasOwn(defaults.fidelity,k)||!Number.isFinite(v)||v<=0)throw Error('Invalid fidelity '+k);
  if(o.pivotMm>5||o.rollDeg>45||o.lockMm>150||o.worldBlend>1)throw Error('Unsafe rig correction range');
  if(!Array.isArray(o.contacts)||o.contacts.some((c,i)=>!sides.includes(c.side)||!Number.isFinite(c.start)||
    !Number.isFinite(c.end)||c.start<0||c.end<=c.start||o.contacts.slice(0,i).some(x=>x.side===c.side&&x.start<=c.end&&c.start<=x.end)))
    throw Error('Invalid or overlapping contacts');
  if(!Array.isArray(o.gripBlend)||o.gripBlend.some(({t,amount},i)=>!Number.isFinite(t)||t<0||
    (i&&t<=o.gripBlend[i-1].t)||!Number.isFinite(amount)||amount<0||amount>1))throw Error('Invalid gripBlend');
  if(typeof o.borrowPose!=='boolean')throw Error('Expected boolean borrowPose');
  for(const k of Object.keys(input))if(!Object.hasOwn(defaults,k)&&!['parts','grip','inspectTimes'].includes(k))throw Error('Unknown option '+k);
  if(o.inspectTimes!==undefined&&(!Array.isArray(o.inspectTimes)||!o.inspectTimes.every(t=>Number.isFinite(t)&&t>=0)))throw Error('Invalid inspection times');
  for(const k of Object.keys(defaults).filter(k=>typeof defaults[k]==='number')){
    if(!Number.isFinite(o[k])||o[k]<=0)throw Error('Expected positive '+k);
  }
  if(o.bend>180||o.elbow>180||o.reverse>90||o.curl>90||o.travelMm>50||o.proxyTravelMm>50)throw Error('Invalid limits');
  const triple=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
  if(o.support!==null&&(!o.bothHands||!triple(o.support.propMm)||!triple(o.support.palmMm)))throw Error('Invalid support hand anchors');
  if(!triple(o.boxMm)||o.boxMm.some(n=>n<=0)||!Array.isArray(o.hold)||!o.hold.every(t=>Number.isFinite(t)&&t>=0))
    throw Error('Invalid box or hold');
  for(const [side,p] of Object.entries(o.poles))if(!sides.includes(side)||!triple(p))throw Error('Invalid elbow pole');
  return o;
}

function bake(rig,prop,shift,frames,name){
  const doc=structuredClone(rig.doc),chunks=[rig.bin];let size=rig.bin.length;
  function add(arr,width,bounds=false){
    const bytes=Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength);
    const view=doc.bufferViews.push({buffer:0,byteOffset:size,byteLength:bytes.length})-1;
    chunks.push(bytes);size+=bytes.length;
    if(size%4){const pad=4-size%4;chunks.push(Buffer.alloc(pad));size+=pad}
    const a={bufferView:view,componentType:arr instanceof Uint16Array?5123:5126,count:arr.length/width,type:['','SCALAR','','VEC3','VEC4'][width]};
    if(!arr.every(Number.isFinite))throw Error('Non-finite output');
    if(bounds){
      a.min=Array(width).fill(Infinity);a.max=Array(width).fill(-Infinity);
      arr.forEach((x,j)=>{a.min[j%width]=Math.min(a.min[j%width],x);a.max[j%width]=Math.max(a.max[j%width],x)});
    }
    return doc.accessors.push(a)-1;
  }
  writeProp(doc,prop,shift,rig.ids.handR,add);
  const input=add(Float32Array.from(frames.map(f=>f.t)),1,true);
  const clip={name,channels:[],samplers:[]};
  function append(role,path,data,width){
    const output=add(new Float32Array(data),width);
    const sampler=clip.samplers.push({input,output,interpolation:'LINEAR'})-1;
    clip.channels.push({sampler,target:{node:rig.ids[role],path}});
  }
  append('hip','translation',frames.flatMap(f=>f.p.toArray()),3);
  for(const k of Object.keys(rig.bones)){
    let prev;
    append(k,'rotation',frames.flatMap(f=>{
      const q=f.q[k].clone();
      if(prev&&prev.dot(q)<0)q.set(-q.x,-q.y,-q.z,-q.w);
      prev=q;return q.toArray();
    }),4);
  }
  doc.animations=[clip];doc.buffers[0].byteLength=size;
  return pack(doc,Buffer.concat(chunks));
}

export function classify(row,o){
  const flags=[];
  for(const side of sides)for(const k of ['bend','elbow','reverse','twistRate','worldRate']){
    if(row[side][k]>o[k]+1e-4)flags.push(side+'.'+k);
  }
  for(const k of ['inset','worstGap'])if(row[k]>o[k])flags.push(k);
  return flags;
}
async function review(raw,axes,config,prop,expected){
  const rig=await loadRig(raw,config.targetMap,true);
  const clip=rig.animations[0],mixer=new AnimationMixer(rig.scene);
  const action=mixer.clipAction(clip).setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();
  const body=handSurface(rig),rows=[],peaks={},counts={};
  const left=config.bothHands?surfaceFor(rig,'L'):null;
  const actual=attachment(rig,{grip:prop.name,parts:prop.ids.length?config.parts:[prop.name]});
  if(actual.center.distanceTo(prop.center)>1e-5+(config.repairSkin?config.pivotMm*.001:0)||actual.half.distanceTo(prop.half)>1e-5)throw Error('Exported prop drift');
  const times=clip.tracks[0].times;
  if(times.length!==expected.length)throw Error('Exported frame count changed');
  const samples=Array.from(times).flatMap((t,i)=>i?[{t:(times[i-1]+t)/2,key:null},{t,key:i}]:[{t,key:0}]);
  for(const t of config.inspectTimes??[]){
    if(t<times[0]||t>times.at(-1))throw Error('Inspection time outside clip');
    if(!samples.some(s=>Math.abs(s.t-t)<1e-6))samples.push({t,key:null});
  }
  samples.sort((a,b)=>a.t-b.t);
  let prev;
  for(const {t,key} of samples){
    mixer.setTime(t);rig.scene.updateMatrixWorld(true);
    const q=Object.fromEntries(Object.entries(rig.bones).map(([k,b])=>[k,b.quaternion.clone().normalize()]));
    if(key!=null){
      const ref=expected[key];
      if(Math.abs(t-ref.t)>1e-5||rig.bones.hip.position.distanceTo(ref.p)>1e-5||
        Object.keys(q).some(k=>q[k].angleTo(ref.q[k])>.0001))throw Error('Exported pose mismatch at '+key);
    }
    body.update(actual);
    const row={t,key,pose:snapshot(rig.bones,rig.meshes),...measure(body.triangles,actual.half)};
    if(left){
      left.update(localGrip(rig.bones,actual,'L'));
      row.leftContact=measure(left.triangles,actual.half);
      row.rightContact={inset:row.inset,worstGap:row.worstGap,gap:row.gap};
      for(const k of ['inset','worstGap','gap'])row[k]=Math.max(row[k],row.leftContact[k]);
    }
    const current={t,q,world:{}};
    for(const side of sides){
      const world=rot(rig.bones['hand'+side]);
      current.world[side]=world;
      row[side]={...jointMetrics(current,prev,side,axes[side]),
        worldRate:prev?world.angleTo(prev.world[side])*degrees/(t-prev.t):0};
    }
    prev=current;row.flags=classify(row,config);
    for(const k of row.flags)counts[k]=(counts[k]??0)+1;
    const values={inset:row.inset,gap:row.gap,worstGap:row.worstGap};
    for(const s of sides)for(const [k,v] of Object.entries(row[s]))values[s+'.'+k]=v;
    for(const [k,x] of Object.entries(values)){
      if(!Number.isFinite(x))throw Error('Invalid metric '+k);
      if(!peaks[k]||x>peaks[k].value)peaks[k]={value:x,t};
    }
    rows.push(row);
  }
  const score=rows.reduce((sum,r)=>sum+r.flags.length,0);
  return {samples:rows.length,flagged:rows.filter(r=>r.flags.length).length,score,counts,peaks,rows};
}

export async function runPipeline({source,target,clip,out,config={},sequence:specFile}){
  const o=settings(config);
  if(!out||!target||!source||Boolean(clip)===Boolean(specFile))throw Error('Choose one of --clip name or --sequence file.json and supply --target and --out');
  if(fs.existsSync(out))throw Error('Use a new output directory');
  const seq=specFile?sequence(source,specFile):null;
  if(seq)clip=seq.clip;
  const from=seq?.raw??fs.readFileSync(source),to=fs.readFileSync(target);
  const a=await loadRig(from,o.sourceMap),b=await loadRig(to,o.targetMap,true);
  const match=a.animations.filter(c=>c.name===clip);
  if(match.length!==1||o.hold.some(t=>t>match[0].duration))throw Error('Missing or ambiguous clip, or hold outside clip');
  for(const d of digits)for(let j=1;j<=3;j++){
    const bone=b.bones[d+j+'R'];
    if(!bone||bone.parent!==b.bones[j===1?'handR':d+(j-1)+'R'])throw Error('Right digit chain required: '+d);
  }
  const weights=auditWeights(b),surface=handSurface(b),prop=attachment(b,o),origin=prop.center.clone();
  const {frames,ratio,mapped}=retarget(a,b,match[0]),times=frames.map(f=>f.t);
  if(o.gripBlend.some(k=>k.t>times.at(-1)))throw Error('Grip profile outside clip');
  const left=o.bothHands?surfaceFor(b,'L'):null;
  const axes=calibrate(frames,b.bones,o.poles);
  const report={status:'review',id:'rig-'+sha(Buffer.from([sha(from),sha(to),clip,JSON.stringify(o)].join('|'))).slice(0,16),
    rights:'Input rights not verified',clip,config:o,source:{sha256:sha(from),...a.report},
    target:{sha256:sha(to),...b.report,weights},mapped,ratio,keys:frames.length,
    elbow:Object.fromEntries(sides.map(s=>[s,{mode:o.poles[s]?'manual':axes[s].pole?'estimated':'unknown',pole:axes[s].pole?.toArray()}])),
    prop:{name:prop.name,sizeMm:prop.half.clone().multiplyScalar(2000).toArray(),proxy:!prop.ids.length},models:[]};
  const files=new Map();
  if(seq)report.transition={spec:seq.spec,sourceSha256:sha(fs.readFileSync(source)),
    cuts:await compareCuts(seq.spec,from,to,clip,o)};
  for(const [id,strength] of [['base',0],['soft',.5],['strong',1]]){
    prop.center.copy(origin);
    const poses=correct(frames,axes,o,strength);
    smoothWorld(poses,b.bones,axes,o,strength);
    const arms=distribute(poses,frames,b,axes,o,strength);
    const ranges=plant(poses,b,o,strength);
    const fitResult=fit(b,poses,prop,surface,strength,o);
    const grip={R:dynamicFit(b,poses,frames,prop,surface,'R',o,strength)};
    if(left){
      grip.support=supportHand(b,poses,prop,o,strength);
      grip.L=dynamicFit(b,poses,frames,prop,left,'L',o,strength);
    }
    for(const [i,f] of poses.entries())if(protectedKey(times,i,o.hold))f.q={...frames[i].q};
    const baked=bake(b,prop,fitResult.shift,poses,clip);
    const {raw,report:skin}=strength&&o.repairSkin?await calibrateSkin(baked,poses,o):{raw:baked};
    const qa=await review(raw,axes,o,prop,poses);
    const preservation=fidelity(report.models[0]?.rows??qa.rows,qa.rows,o);
    const groups=intervals(qa.rows,o),severity=groups.reduce((n,g)=>n+g.severity,0);
    report.models.push({id,path:id+'.glb',strength,sha256:sha(raw),arms,grip,skin,contacts:slip(qa.rows,ranges),
      fidelity:preservation,intervals:groups,severity,...fitResult,...qa});
    files.set(id+'.glb',raw);
    console.log(id,qa.samples,'flagged',qa.flagged,'events',qa.score,'inset mm',qa.peaks.inset.value.toFixed(2),'R twist deg/s',qa.peaks['R.twistRate'].value.toFixed(1));
  }
  const ordered=report.models.slice().sort(compareCandidates);
  report.firstReview=ordered[0].id;
  report.tradeoffs=Object.keys(ordered[0].peaks).filter(k=>ordered[0].peaks[k].value>report.models[0].peaks[k].value+.001);
  files.set('report.json',JSON.stringify(report,null,2));
  files.set('index.html',fs.readFileSync(new URL('./rig-review.html',import.meta.url)));
  const root=path.resolve(path.dirname(createRequire(import.meta.url).resolve('three')),'..');
  for(const f of ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js','LICENSE']){
    files.set(path.basename(f),fs.readFileSync(path.join(root,f),'utf8').replaceAll('../utils/','./'));
  }
  fs.mkdirSync(out,{recursive:true});
  for(const [name,data] of files)fs.writeFileSync(path.join(out,name),data,{flag:'wx'});
  console.log('review',report.firstReview,'higher peaks',report.tradeoffs.join(', ')||'none');
  return report;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const {values:v,positionals}=parseArgs({allowPositionals:true,options:Object.fromEntries(
      ['target','clip','out','config','sequence','godot'].map(k=>[k,{type:'string'}]))});
    if(positionals.length!==1)throw Error('Provide one source GLB');
    await runPipeline({...v,source:positionals[0],config:v.config?JSON.parse(fs.readFileSync(v.config,'utf8').replace(/^\uFEFF/,'')):{}});
    if(v.godot)process.exitCode=godotProbe(v.out,v.godot);
  }catch(e){console.error(e.message);process.exitCode=3}
}
