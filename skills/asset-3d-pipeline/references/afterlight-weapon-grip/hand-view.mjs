import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {makeEquipment,loadoutNames} from './hand-props.mjs';

const files=new URLSearchParams(location.search);
const ownGlb=name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]*\.glb$/i.test(name);
const referenceOverride=files.get('reference');
const sourceFile=ownGlb(referenceOverride)?'./'+referenceOverride:'../impact-review/follow-through.glb';
const requestedCandidate=files.get('candidate');
const candidateFile=ownGlb(requestedCandidate)?'./'+requestedCandidate:'./finger-grip.glb';
const labels={thumb:['엄지',0xffa67d],index:['검지',0x83e8bf],middle:['중지',0xfbd677],ring:['약지',0xaeafff],pinky:['소지',0x92d4ff]};
const digits=Object.keys(labels);
const views=['palm','side'];
const $=selector=>document.querySelector(selector);
const vec=()=>new T.Vector3();
const models={};
const state={time:.60,markers:false,ghost:false,slot:'right',loadout:'paired',wide:false,playing:false,ready:'loading',problem:null};
let calibration;
const canvases={};
for(const cell of document.querySelectorAll('[data-cell]')){
  const canvas=cell.querySelector('canvas');
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);
  renderer.localClippingEnabled=true;
  renderer.setClearColor(0x283437,1);
  renderer.outputColorSpace=T.SRGBColorSpace;
  canvases[cell.dataset.cell]={renderer,canvas,camera:new T.OrthographicCamera(-1,1,1,-1,.001,4)};
}
const legend=$('#legend');
for(const [title,color] of Object.values(labels)){
  const key=document.createElement('span');key.className='key';
  const dot=document.createElement('i');dot.style.background='#'+color.toString(16).padStart(6,'0');
  key.append(dot,document.createTextNode(title));legend.append(key);
}

function selectHandTriangles(mesh,slot){
  const geo=mesh.geometry.clone(),attr=geo.getAttribute('skinIndex'),weights=geo.getAttribute('skinWeight');
  if(!attr||!weights)throw Error('오른손 스킨 가중치를 찾지 못했습니다.');
  const suffix=slot==='right'?'r':'l';
  const names=new Set([slot==='right'?'RightHand':'LeftHand',slot==='right'?'RightForeArm':'LeftForeArm',...digits.flatMap(d=>[1,2,3].map(k=>d+'_0'+k+'_'+suffix))]);
  const relevant=new Set(mesh.skeleton.bones.map((b,i)=>names.has(b.name)?i:-1).filter(i=>i>=0));
  const keep=new Uint8Array(attr.count);
  for(let i=0;i<attr.count;i++){
    let sum=0;
    for(let j=0;j<4;j++)if(relevant.has(attr.getComponent(i,j)))sum+=weights.getComponent(i,j);
    keep[i]=sum>=.42;
  }
  const idx=geo.index?.array??Uint32Array.from({length:attr.count},(_,i)=>i);
  const crop=[],rows=new Set();
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    if(keep[a]||keep[b]||keep[c]){crop.push(a,b,c);rows.add(a);rows.add(b);rows.add(c);}
  }
  if(crop.length<30)throw Error('오른손에 대응하는 삼각형이 부족합니다.');
  geo.setIndex(crop);geo.clearGroups();mesh.frustumCulled=false;
  return {geometry:geo,rows:Array.from(rows)};
}

function mean(points){return points.reduce((a,p)=>a.add(p),vec()).divideScalar(points.length);}
function localPoint(model,bone){return model.hand.worldToLocal(bone.getWorldPosition(vec()));}
function geometryPoints(model,behind=.022){
  model.skin.skeleton.update();
  const inv=model.hand.matrixWorld.clone().invert();
  const points=model.rows.map(i=>model.skin.getVertexPosition(i,vec()).applyMatrix4(model.skin.matrixWorld).applyMatrix4(inv))
    .filter(p=>p.dot(model.fingerward)>=-behind);
  const [w,d,l]=model.equipment.gripSize;
  for(const x of [-w/2,w/2])for(const y of [-l/2,l/2])for(const z of [-d/2,d/2]){
    points.push(new T.Vector3(x,y,z).applyMatrix4(model.equipment.frames[model.slot]));
  }
  return points;
}

function setPose(model,time){
  model.action.time=Math.min(model.clip.duration,Math.max(0,time)+1e-7);
  model.mixer.update(0);
  const weapon=model.equipment.mounts.get('right')?.id;
  const profile=model.corrected?({'original-sword':'corrected','short-sword':'corrected','wide-sword':'wide'}[weapon]):null;
  const useGrip=Boolean(profile);
  for(const finger of model.curls){
    if(finger.base)finger.bone.quaternion.fromArray(finger.base.evaluate(model.action.time));
    else finger.bone.quaternion.copy(finger.bind);
    if(useGrip&&finger[profile])finger.bone.quaternion.fromArray(finger[profile].evaluate(model.action.time));
  }
  model.appliedGrip=Boolean(useGrip);
  model.profile=useGrip?(profile==='wide'?'AttackDot_WideGrip':'AttackDot_FingerGrip'):'AttackDot_FollowThrough';
  model.root.updateMatrixWorld(true);model.skin.skeleton.update();
  const normal=model.fingerward.clone().transformDirection(model.hand.matrixWorld);
  const showForearm=state.wide&&model.slot==='left'&&Boolean(model.equipment.mounts.get('left'));
  const edge=model.hand.localToWorld(model.fingerward.clone().multiplyScalar(showForearm?-.31:-.022));
  model.wristPlane.setFromNormalAndCoplanarPoint(normal,edge);
  for(const mark of model.markers){
    mark.spheres.forEach((p,j)=>p.position.copy(mark.bones[j].getWorldPosition(vec())));
    const position=mark.line.geometry.getAttribute('position');
    for(let j=0;j<mark.bones.length;j++){
      const p=mark.bones[j].getWorldPosition(vec());position.setXYZ(j,p.x,p.y,p.z);
    }
    position.needsUpdate=true;
  }
}
function createModel(asset,clipName){
  const root=asset.scene,scene=new T.Scene();scene.background=new T.Color(0x283437);scene.add(root);
  const clip=T.AnimationClip.findByName(asset.animations,clipName);
  if(!clip)throw Error('요청한 동작이 없습니다. '+clipName);
  const baseline=T.AnimationClip.findByName(asset.animations,'AttackDot_FollowThrough');
  if(!baseline)throw Error('기본 베기 동작을 찾지 못했습니다.');
  let skin;
  root.traverse(obj=>{if(obj.isSkinnedMesh)skin=obj;});
  if(!skin)throw Error('스킨을 찾지 못했습니다.');
  const equipment=makeEquipment(root),hands={},wristPlane=new T.Plane();
  const clipMaterial=material=>{const copy=material.clone();copy.clippingPlanes=[wristPlane];return copy;};
  skin.material=Array.isArray(skin.material)?skin.material.map(clipMaterial):clipMaterial(skin.material);
  for(const slot of ['right','left']){
  const hand=root.getObjectByName(slot==='right'?'RightHand':'LeftHand');
  if(!hand?.isBone)throw Error('손목을 찾지 못했습니다.');
  const crop=selectHandTriangles(skin,slot);
  const markers=[],markerRoot=new T.Group();scene.add(markerRoot);markerRoot.visible=false;
  for(const digit of digits){
    const bones=[1,2,3].map(n=>root.getObjectByName(digit+'_0'+n+(slot==='right'?'_r':'_l')));
    if(bones.some(b=>!b?.isBone))throw Error('손가락 관절이 빠졌습니다. '+digit);
    const color=labels[digit][1];
    const lineGeo=new T.BufferGeometry();
    lineGeo.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(9),3));
    const line=new T.Line(lineGeo,new T.LineBasicMaterial({color,depthTest:false,depthWrite:false,toneMapped:false}));
    line.renderOrder=20;line.frustumCulled=false;markerRoot.add(line);
    const spheres=bones.map(()=>{const p=new T.Mesh(new T.SphereGeometry(.00135,10,8),new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false,toneMapped:false}));p.renderOrder=21;p.frustumCulled=false;markerRoot.add(p);return p;});
    markers.push({bones,line,spheres});
  }
  root.updateMatrixWorld(true);
  const rest={};
  for(const [i,digit] of digits.entries())rest[digit]=hand.worldToLocal(markers[i].bones[0].getWorldPosition(vec()));
  // Palm side points down on this courier's verified T pose. Keep this direction in wrist space.
  const worldDown=new T.Vector3(0,-1,0);
  const restDown=worldDown.applyQuaternion(hand.getWorldQuaternion(new T.Quaternion()).invert());
  const fingerward=mean(['index','middle','ring','pinky'].map(d=>rest[d])).normalize();
  hands[slot]={slot,hand,rest,restDown,fingerward,markerRoot,markers,...crop};
  }
  const mixer=new T.AnimationMixer(root),action=mixer.clipAction(baseline);
  action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
  const sampler=(animation,node)=>{
    const track=animation.tracks.find(t=>{
      const binding=T.PropertyBinding.parseTrackName(t.name);
      return binding.nodeName===node.name&&binding.propertyName==='quaternion';
    });
    return track?.createInterpolant();
  };
  const corrected=clipName==='AttackDot_FingerGrip';
  const wideClip=T.AnimationClip.findByName(asset.animations,'AttackDot_WideGrip');
  const curls=hands.right.markers.flatMap(mark=>mark.bones.map(bone=>({
    bone,bind:bone.quaternion.clone(),base:sampler(baseline,bone),corrected:corrected?sampler(clip,bone):null,wide:wideClip?sampler(wideClip,bone):null,
  })));
  if(corrected&&curls.some(c=>!c.corrected))throw Error('보정할 오른손 15개 관절 트랙을 확인해 주세요.');
  if(corrected&&wideClip&&curls.some(c=>!c.wide))throw Error('넓은 손잡이의 오른손 트랙을 확인해 주세요.');
  const model={root,scene,skin,hands,clip,mixer,action,equipment,curls,corrected,wideClip,wristPlane};
  equipment.equip(state.loadout);activate(model,state.slot);
  scene.add(new T.AmbientLight(0xf0e4dc,1.3));
  model.key=new T.DirectionalLight(0xffe9d1,2.3);model.rim=new T.DirectionalLight(0xb4d7e5,1.55);
  scene.add(model.key,model.rim,model.key.target,model.rim.target);
  setPose(model,state.time);
  return model;
}

function activate(model,slot){
  for(const item of Object.values(model.hands))item.markerRoot.visible=false;
  Object.assign(model,model.hands[slot]);model.skin.geometry=model.geometry;
  model.equipment.isolate(slot);
}

function calibrate(model){
  const mcp=mean(['index','middle','ring','pinky'].map(d=>model.rest[d]));
  const forward=mcp.clone().normalize();
  const across=model.rest.index.clone().sub(model.rest.pinky);
  across.addScaledVector(forward,-forward.dot(across)).normalize();
  const normal=vec().crossVectors(forward,across).normalize();
  if(normal.dot(model.restDown)<0)normal.negate();
  const dirs={
    palm:normal.clone().addScaledVector(across,.19).addScaledVector(forward,.14).normalize(),
    side:forward.clone().multiplyScalar(.88).addScaledVector(normal,.35).addScaledVector(across,-.24).normalize(),
  };
  const gripAxis=new T.Vector3(0,1,0).transformDirection(model.equipment.frames[model.slot]);
  const points=[];
  for(const t of [.60,.65]){setPose(model,t);points.push(...geometryPoints(model));}
  setPose(model,state.time);
  const result={};
  for(const view of views){
    const n=dirs[view];
    let up=gripAxis.clone().addScaledVector(n,-gripAxis.dot(n));
    if(up.length()<.30)up=forward.clone().addScaledVector(n,-forward.dot(n));
    up.normalize();
    const right=vec().crossVectors(up,n).normalize();
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const p of points){
      [right,up,n].forEach((axis,j)=>{const v=p.dot(axis);lo[j]=Math.min(lo[j],v);hi[j]=Math.max(hi[j],v);});
    }
    const center=right.clone().multiplyScalar((lo[0]+hi[0])/2)
      .addScaledVector(up,(lo[1]+hi[1])/2).addScaledVector(n,(lo[2]+hi[2])/2);
    result[view]={normal:n,up,center,width:(hi[0]-lo[0])*1.12,height:(hi[1]-lo[1])*1.12};
  }
  return result;
}

function drawCell(model,view,entry){
  const {renderer,canvas,camera}=entry;
  const width=Math.max(2,Math.round(canvas.clientWidth)),height=Math.max(2,Math.round(canvas.clientHeight));
  if(canvas.width!==width||canvas.height!==height)renderer.setSize(width,height,false);
  const basis=(state.wide&&wideFrames[view])||calibration[state.slot][view],aspect=width/height;
  const half=Math.max(basis.height,basis.width/aspect)*.5;
  camera.top=half;camera.bottom=-half;camera.left=-half*aspect;camera.right=half*aspect;
  const rot=model.hand.getWorldQuaternion(new T.Quaternion()), target=model.hand.localToWorld(basis.center.clone());
  const up=basis.up.clone().applyQuaternion(rot),towards=basis.normal.clone().applyQuaternion(rot);
  camera.up.copy(up);camera.position.copy(target).addScaledVector(towards,.60);camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  const right=vec().crossVectors(up,towards).normalize();
  model.key.position.copy(target).addScaledVector(towards,.3).addScaledVector(up,.25).addScaledVector(right,-.2);
  model.rim.position.copy(target).addScaledVector(towards,-.14).addScaledVector(up,.18).addScaledVector(right,.30);
  model.key.target.position.copy(target);model.rim.target.position.copy(target);
  model.markerRoot.visible=state.markers;
  renderer.render(model.scene,camera);
}

let wideFrames={};
function fitEquipment(){
  wideFrames={};
  const model=models.source;
  if(!calibration||!model)return;
  const item=model.equipment.mounts.get(state.slot);
  if(!item)return;
  const inv=model.hand.matrixWorld.clone().invert(),points=geometryPoints(model,state.slot==='left'?.31:.022);
  item.model.traverse(obj=>{
    if(!obj.isMesh)return;
    const geo=obj.geometry.getAttribute('position');
    for(let i=0;i<geo.count;i++)points.push(vec().fromBufferAttribute(geo,i).applyMatrix4(obj.matrixWorld).applyMatrix4(inv));
  });
  for(const view of views){
    const c=calibration[state.slot][view],right=vec().crossVectors(c.up,c.normal).normalize();
    const axes=[right,c.up,c.normal],ranges=axes.map(axis=>{
      const projected=points.map(p=>p.dot(axis));return [Math.min(...projected),Math.max(...projected)];
    });
    wideFrames[view]={...c,center:axes.reduce((sum,a,i)=>sum.addScaledVector(a,(ranges[i][0]+ranges[i][1])/2),vec()),
      width:(ranges[0][1]-ranges[0][0])*1.13,height:(ranges[1][1]-ranges[1][0])*1.13};
  }
}

function render(){
  if(!calibration)return;
  for(const model of Object.values(models))setPose(model,state.time);
  if(state.wide&&state.slot==='left')fitEquipment();
  for(const [name,model] of Object.entries(models)){
    model.equipment.seeGrip(state.ghost);
    for(const v of views)drawCell(model,v,canvases[name+'-'+v]);
  }
  $('#clock').value=state.time.toFixed(2)+'초';$('#scrub').value=state.time;
  for(const btn of document.querySelectorAll('[data-jump]'))btn.setAttribute('aria-pressed',String(Math.abs(+btn.dataset.jump-state.time)<.00001));
  $('#joints').checked=state.markers;legend.hidden=!state.markers;
  $('#scope').checked=state.wide;
  $('#ghost').checked=state.ghost;
  $('#play').textContent=state.playing?'일시정지':'재생';
  $('#play').setAttribute('aria-pressed',String(state.playing));
  for(const button of document.querySelectorAll('[data-slot]'))button.setAttribute('aria-pressed',String(button.dataset.slot===state.slot));
  for(const button of document.querySelectorAll('[data-set]'))button.setAttribute('aria-pressed',String(button.dataset.set===state.loadout));
  for(const canvas of document.querySelectorAll('.board canvas')){
    const [sample,view]=canvas.closest('.board').dataset.cell.split('-');
    canvas.setAttribute('aria-label',(sample==='source'?'원본 ':'보정 ')+(state.slot==='right'?'오른손 ':'왼손 ')+(view==='palm'?'손바닥 쪽':'옆면'));
  }
  $('#left-note').hidden=state.slot!=='left';
  const armed=['paired','short','wide'].includes(state.loadout);
  const gripLabel=state.loadout==='wide'?'넓은 손잡이 그립':'기본 폭 검 그립';
  $('#pose-label').textContent=(state.slot==='right'?'오른손':'왼손')+' · '+(state.slot==='right'&&armed?gripLabel:'기본 손 자세');
  $('[data-set="wide"]').disabled=!models.candidate?.wideClip;
}
let playbackStart=0,startPose=0,raf=0,lastDraw=0;
function setTime(t){if(!Number.isFinite(t))return;state.time=Math.max(0,Math.min(+( $('#scrub').max),t));startPose=state.time;playbackStart=performance.now();render();}
function setMarkers(on){state.markers=Boolean(on);render();}
function setGhost(on){state.ghost=Boolean(on);render();}
function setSlot(slot){
  if(!['left','right'].includes(slot))throw Error('손을 선택해 주세요.');
  state.slot=slot;
  for(const m of Object.values(models)){activate(m,slot);setPose(m,state.time);}
  fitEquipment();render();
}
function setLoadout(id){
  if(!Object.hasOwn(loadoutNames,id))throw Error('장비 세트를 확인해 주세요.');
  if(id==='wide'&&!models.candidate?.wideClip)throw Error('넓은 손잡이용 클립을 아직 불러오지 못했습니다.');
  for(const m of Object.values(models)){m.equipment.equip(id);m.equipment.isolate(state.slot);m.root.updateMatrixWorld(true);}
  state.loadout=id;fitEquipment();render();
}
function setWide(on){state.wide=Boolean(on);fitEquipment();render();}
function setPlay(on){
  if(Boolean(on)===state.playing)return;
  state.playing=Boolean(on);
  if(!state.playing){cancelAnimationFrame(raf);render();return;}
  playbackStart=performance.now();startPose=state.time;lastDraw=0;
  function advance(now){
    if(!state.playing)return;
    if(now-lastDraw>=49){
      const duration=Number($('#scrub').max);
      state.time=(startPose+(now-playbackStart)/1000)%duration;
      lastDraw=now;render();
    }
    raf=requestAnimationFrame(advance);
  }
  raf=requestAnimationFrame(advance);render();
}
$('#scrub').addEventListener('input',e=>setTime(+e.target.value));
for(const b of document.querySelectorAll('[data-jump]'))b.addEventListener('click',()=>setTime(+b.dataset.jump));
$('#joints').addEventListener('change',e=>setMarkers(e.target.checked));
$('#scope').addEventListener('change',e=>setWide(e.target.checked));
$('#ghost').addEventListener('change',e=>setGhost(e.target.checked));
$('#play').addEventListener('click',()=>setPlay(!state.playing));
for(const b of document.querySelectorAll('[data-slot]'))b.addEventListener('click',()=>setSlot(b.dataset.slot));
for(const b of document.querySelectorAll('[data-set]'))b.addEventListener('click',()=>setLoadout(b.dataset.set));
new ResizeObserver(()=>render()).observe($('#boards'));
function inspect(){
  const out={...state,sourceFile,candidateFile,error:state.problem,cameras:{},models:{}};
  for(const v of views)if(calibration){const c=(state.wide&&wideFrames[v])||calibration[state.slot][v];out.cameras[v]={wristLocalCenter:c.center.toArray(),wristLocalUp:c.up.toArray(),wristLocalEyeDirection:c.normal.toArray(),width:c.width,height:c.height};}
  for(const [k,m] of Object.entries(models)){
    out.models[k]={clip:m.clip.name,clipTime:m.action.time,handTriangles:m.skin.geometry.index.count/3,palmVertices:m.rows.length,gripLocalCenter:vec().setFromMatrixPosition(m.equipment.frames[m.slot]).toArray(),wristWorld:m.hand.matrixWorld.toArray(),
      equipment:m.equipment.read(),squareGripMeters:m.equipment.gripSize,appliedGrip:m.appliedGrip,profile:m.profile,
      rightFingerRotations:Object.fromEntries(m.curls.map(c=>[c.bone.name,c.bone.quaternion.toArray()])),
      jointLocalPositions:Object.fromEntries(digits.map((d,i)=>[d,m.markers[i].bones.map(b=>localPoint(m,b).toArray())]))};
  }
  return out;
}
window.handReview={setTime,setMarkers,setGhost,setSlot,setLoadout,setPlay,setWide,inspect};
async function start(){
  const loader=new GLTFLoader();
  const alternateReference=ownGlb(referenceOverride);
  models.source=createModel(await loader.loadAsync(sourceFile),alternateReference?'AttackDot_FingerGrip':'AttackDot_FollowThrough');
  if(alternateReference){
    for(const cell of document.querySelectorAll('[data-cell^=source] strong'))cell.textContent='기본 보정';
    for(const cell of document.querySelectorAll('[data-cell^=candidate] strong'))cell.textContent='비교 보정';
  }
  calibration={};
  for(const slot of ['right','left']){activate(models.source,slot);calibration[slot]=calibrate(models.source);}
  activate(models.source,state.slot);setPose(models.source,state.time);fitEquipment();state.ready='source';render();
  if(new URLSearchParams(location.search).get('sourceOnly')==='1'){
    $('#status').textContent='원본 구도 검수';return;
  }
  models.candidate=createModel(await loader.loadAsync(candidateFile),'AttackDot_FingerGrip');
  $('#scrub').max=Math.min(models.source.clip.duration,models.candidate.clip.duration).toFixed(3);
  state.ready='both';$('#status').hidden=true;
  const params=new URLSearchParams(location.search),loadout=params.get('set'),side=params.get('hand');
  if(loadout&&Object.hasOwn(loadoutNames,loadout)&&(loadout!=='wide'||models.candidate.wideClip))setLoadout(loadout);
  if(side==='left'||side==='right')setSlot(side);
  if(params.has('time')&&Number.isFinite(+params.get('time')))setTime(+params.get('time'));
  if(params.get('scope')==='full')setWide(true);
  if(params.get('grip')==='transparent')setGhost(true);
  if(params.get('joints')==='1')setMarkers(true);
  render();
}
start().catch(err=>{state.problem=String(err);$('#status').classList.add('error');$('#status').textContent='비교 파일을 불러오지 못했습니다. '+err.message;console.error(err);});
