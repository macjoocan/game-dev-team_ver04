import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {makeReplay,compare,validateInput} from './combat-replay.mjs';
import {selectHandTriangles} from './hand-crop.mjs';
import {loadoutNames} from './hand-props.mjs';

const $=id=>document.getElementById(id);
const json=async url=>{const r=await fetch(url);if(!r.ok)throw Error(url+' HTTP '+r.status);return r.json();};
const labels={slash1:'첫 베기',slash2:'둘째 베기',run:'달리기',idle:'대기'};
const fieldNames={phase:'동작',queued:'연타 예약',attacks:'공격 수',hits:'명중 수',x:'위치',loadout:'장비',wrist:'오른손목',leftWrist:'왼손목',grip:'손잡이',fingers:'손가락',blade:'검날'};
const controls=['play','time','mode'];
const params=new URLSearchParams(location.search);
const laneNames={combo:['수정 전 1·2타','수정 전 1타 + 수정 후 2타'],motion:['이전 베기','수정 베기'],rig:['손가락 보정 전','손가락 보정 후'],repeat:['첫 번째 재생','두 번째 재생'],queue:['연타 입력 반영','연타 예약 누락']};
const fullBody=mode=>mode==='motion' || mode==='combo';
let lanes,pairs,input,tick=0,diff,active='combo',playing=false,clock=0,animationFrame;
const savedKey='afterlight-courier-combat-input-v1';
function enableRecorder(){
  let recording=null,started=0,timer;
  const held=new Set();
  const elapsed=()=>Math.min(599,Math.floor((performance.now()-started)*input.fps/1000));
  function capture(action,value){
    const event={tick:elapsed(),action};
    if(value!==undefined)event.value=value;
    recording.push(event);
    $('record-status').textContent=event.tick+'프레임 · '+recording.length+'개 입력';
  }
  function finish(){
    if(!recording)return;
    clearTimeout(timer);
    if(held.size)capture('run',false);
    const record={...input,ticks:Math.min(3600,elapsed()+input.fps+1),events:recording};
    recording=null;held.clear();
    if(!record.events.length){$('record').textContent='입력 녹화';$('record-status').textContent='입력이 없습니다.';return;}
    validateInput(record);sessionStorage.setItem(savedKey,JSON.stringify(record));
    const url=new URL(location.href);url.searchParams.set('recorded','1');location.assign(url);
  }
  $('record').disabled=false;$('save').disabled=false;$('reset').disabled=!params.has('recorded');
  $('record').onclick=()=>{
    if(recording){finish();return;}
    playing=false;$('play').textContent='재생';started=performance.now();recording=[];
    $('record').textContent='녹화 끝내고 비교';$('record-status').textContent='키 입력 대기';
    timer=setTimeout(finish,600000/input.fps);
  };
  window.addEventListener('keydown',e=>{
    if(!recording || !['ArrowRight','KeyD','KeyJ','Digit1','Digit2','Digit3'].includes(e.code))return;
    e.preventDefault();if(e.repeat)return;
    if(e.code==='KeyD'||e.code==='ArrowRight'){
      if(!held.size)capture('run',true);held.add(e.code);
    }else if(e.code==='KeyJ')capture('attack');
    else capture('equip',{Digit1:'paired',Digit2:'wide',Digit3:'short'}[e.code]);
  });
  window.addEventListener('keyup',e=>{
    if(recording && held.delete(e.code) && !held.size)capture('run',false);
  });
  window.addEventListener('blur',()=>{if(recording && held.size){held.clear();capture('run',false);}});
  $('save').onclick=()=>{
    const blob=new Blob([JSON.stringify(input,null,2)+'\n'],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='combat-input.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('reset').onclick=()=>{const url=new URL(location.href);url.searchParams.delete('recorded');location.assign(url);};
}
const vec=()=>new T.Vector3();
function makeDisplay(canvas, opponent, cfg, response){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);renderer.autoClear=false;renderer.setScissorTest(true);
  const scene=new T.Scene(), sky=new T.HemisphereLight(0xffeddd,0x8396ac,2.0);
  const key=new T.DirectionalLight(0xffe5cb,2.6);key.position.set(-2,4,3);
  const rim=new T.DirectionalLight(0x9bdedb,1.5);rim.position.set(2,3,-2);
  for(const light of [sky,key,rim]){light.layers.enableAll();scene.add(light);}
  const floor=new T.GridHelper(10,20,0x617676,0x405255);floor.position.y=-.018;scene.add(floor);
  const target=clone(opponent.scene);target.position.x=cfg.targetX;target.rotation.y=-Math.PI/2;target.scale.setScalar(cfg.scale);
  const matte=new T.MeshStandardMaterial({color:0x708384,roughness:.9});
  target.traverse(o=>{if(o.name.startsWith('StudySword'))o.visible=false;if(o.isMesh){o.material=matte;o.frustumCulled=false;}});scene.add(target);
  const mixer=new T.AnimationMixer(target), hit=mixer.clipAction(T.AnimationClip.findByName(opponent.animations,cfg.reactionClip));
  const idle=mixer.clipAction(T.AnimationClip.findByName(opponent.animations,'Idle')).play();
  hit.setLoop(T.LoopOnce,1);hit.clampWhenFinished=true;hit.play();
  const full=new T.OrthographicCamera(-2,2,1.25,-1.25,.01,15), palm=new T.OrthographicCamera(-.2,.2,.1,-.1,.001,3);
  palm.layers.set(1); let current=null;
  return (replay,frame,fps,fullBody)=>{
    if(current!==replay){if(current) scene.remove(current.root);current=replay;scene.add(current.root);}
    const row=replay.rows[frame];replay.pose(row);
    for(const side of ['right','left']) replay.equipment.mounts.get(side)?.root.traverse(o=>{if(side==='right')o.layers.enable(1);});
    let reaction=1, hitTime=0;
    if(fullBody){
      let total=0,weightedAge=0;
      for(const contact of replay.hits){
        const age=(frame-contact.tick)/fps;
        if(age<=0 || age>=response.settle)continue;
        const w=T.MathUtils.smoothstep(age,0,response.rise)*(1-T.MathUtils.smoothstep(age,response.holdTo,response.settle));
        total+=w;weightedAge+=w*age;
      }
      reaction=Math.min(1,total)*response.strength;
      hitTime=total?weightedAge/total*response.clipRate:0;
    }else{
      const contact=replay.hits.filter(h=>h.tick<=frame).at(-1);
      if(contact)hitTime=(frame-contact.tick)/fps;
    }
    idle.time=(frame/fps)%idle.getClip().duration;idle.setEffectiveWeight(1-reaction);
    hit.time=Math.min(hit.getClip().duration-1e-7,hitTime);hit.setEffectiveWeight(reaction);
    mixer.update(0);
    const w=Math.max(64,canvas.clientWidth),h=Math.max(100,Math.round(canvas.clientHeight)),lower=fullBody?0:Math.round(h*.37),upper=h-lower;
    if(canvas.width!==w || canvas.height!==h)renderer.setSize(w,h,false);
    function draw(camera,y,height,bg){
      renderer.setViewport(0,y,w,height);renderer.setScissor(0,y,w,height);renderer.setClearColor(bg);
      renderer.clear();renderer.render(scene,camera);
    }
    const height=fullBody?Math.max(1.38,1.48*upper/w):1.25;
    full.top=height;full.bottom=-height;full.left=-height*w/upper;full.right=-full.left;
    if(fullBody){full.position.set(2.05,2.55,4.55);full.lookAt(.36,1.20,0);}
    else{full.position.set(.39,1.63,4.8);full.lookAt(.39,1.10,0);}
    full.updateProjectionMatrix();draw(full,lower,upper,0x27383e);
    if(fullBody)return;
    const hand=replay.right, center=hand.getWorldPosition(vec());
    const socket=replay.equipment.mounts.getSocket('right').getWorldPosition(vec());
    center.lerp(socket,.8);
    const worldQ=hand.getWorldQuaternion(new T.Quaternion());
    const normal=replay.palmNormal.clone().applyQuaternion(worldQ);
    palm.position.copy(center).addScaledVector(normal,.38);
    palm.up.copy(replay.fingerward).applyQuaternion(worldQ);
    palm.lookAt(center);palm.top=.118;palm.bottom=-palm.top;
    palm.left=-palm.top*w/lower;palm.right=-palm.left;palm.updateProjectionMatrix();draw(palm,0,lower,0x354344);
  };
}
function prepare(replay){
  // Hand-only skinned geometry uses the same live skeleton as the full-size character.
  const skins=[];replay.root.traverse(o=>{if(o.isSkinnedMesh)skins.push(o);});
  for(const mesh of skins){
    const crop=selectHandTriangles(mesh,'right');
    const hand=new T.SkinnedMesh(crop.geometry,mesh.material);hand.bind(mesh.skeleton,mesh.bindMatrix);
    hand.layers.set(1);hand.frustumCulled=false;mesh.add(hand);
  }
  const palm=replay.right;
  const index=replay.root.getObjectByName('index_01_r'),pinky=replay.root.getObjectByName('pinky_01_r');
  const local=b=>palm.worldToLocal(b.getWorldPosition(vec()));
  const i=local(index), p=local(pinky);
  replay.fingerward=i.clone().add(p).normalize();
  replay.palmNormal=vec().crossVectors(i,p).normalize();
  return replay;
}
function show(frame){
  tick=Math.max(0,Math.min(input.ticks-1,Math.round(frame)));$('time').value=tick;
  $('clock').textContent=tick+' / '+(input.ticks-1)+' · '+(tick/input.fps).toFixed(2)+'초';
  pairs[active].forEach((r,i)=>{
    lanes[i](r,tick,input.fps,fullBody(active));
    const row=r.rows[tick];
    $(i?'b-info':'a-info').textContent=labels[row.phase]+' · '+loadoutNames[row.loadout]+' · 공격 '+row.attacks+'회 / 명중 '+row.hits+'회';
  });
}
function setMode(mode){
  if(!Object.hasOwn(pairs,mode)) throw Error('비교 모드를 찾지 못했습니다.');
  cancelAnimationFrame(animationFrame);playing=false;$('play').textContent='재생';active=mode;$('mode').value=mode;
  const [a,b]=pairs[mode];diff=compare(a,b);
  [$('a-title').textContent,$('b-title').textContent]=laneNames[mode];
  $('first').disabled=!diff.firstDifference;$('pose').disabled=!diff.firstPoseDifference;
  $('delta').textContent=diff.firstDifference?'첫 차이 '+diff.firstDifference.tick+'프레임 · '+diff.firstDifference.fields.map(k=>fieldNames[k]).join(', '):input.ticks+'프레임에서 동작·손·검날 측정값이 일치합니다.';
  $('status').textContent=mode==='combo'?'양쪽의 첫 베기는 같습니다. 오른쪽은 연타하면 가로베기로 이어집니다.':mode==='motion'?'같은 캐릭터와 입력을 실시간 속도로 재생합니다. 오른쪽이 새 전신 동작입니다.':'위는 전신, 아래는 오른손입니다. 두 화면의 입력과 재생 속도는 같습니다.';
  show(fullBody(mode)?0:diff.firstPoseDifference?.tick ?? a.hits[0]?.tick ?? 0);
  return diff;
}
function loop(now){
  if(!playing)return;const frame=Math.floor((now-clock)*input.fps/1000);
  show(fullBody(active)?frame%input.ticks:frame);
  if(!fullBody(active) && frame>=input.ticks-1){playing=false;$('play').textContent='재생';return;}
  animationFrame=requestAnimationFrame(loop);
}
async function boot(){
  const loader=new GLTFLoader();
  const localGLB=(key,fallback)=>{const v=params.get(key);if(!v)return fallback;if(!/^[\w-]+\.glb$/i.test(v))throw Error('모델 파일명을 확인하세요.');return './'+v;};
  const [baseline,candidate,bank,scenario,record,body,profile]=await Promise.all([
    loader.loadAsync(localGLB('baseline','../impact-review/follow-through.glb')),loader.loadAsync(localGLB('candidate','./finger-grip.glb')),
    loader.loadAsync('../impact-review/target.glb'),json('../impact-review/scenario.json'),json('./combat-input.json'),
    loader.loadAsync('./motion-source/courier-melee.glb'),json('./combat-phrasing.json')]);
  const saved=params.has('recorded')?sessionStorage.getItem(savedKey):null;
  input=saved?JSON.parse(saved):record;
  const run=(asset,drop=false)=>prepare(makeReplay(asset,bank,scenario,input,drop));
  const reference=run(baseline), corrected=run(candidate), repeat=run(candidate), missing=run(candidate,true);
  const motion={animations:body.animations,profile};
  const revised=prepare(makeReplay(candidate,bank,scenario,input,false,motion));
  const selected=prepare(makeReplay(candidate,bank,scenario,input,false,{...motion,originalFirst:true}));
  // A model cannot be attached to two Three scenes at once. Each pair has distinct instances.
  pairs={combo:[repeat,selected],motion:[repeat,revised],rig:[reference,corrected],repeat:[repeat,corrected],queue:[repeat,missing]};
  lanes=[$('a'),$('b')].map(c=>makeDisplay(c,bank,scenario,profile.targetReaction));
  $('time').max=input.ticks-1;for(const id of controls)$(id).disabled=false;
  $('status').textContent='위는 전신, 아래는 오른손입니다. 두 화면에 같은 입력을 1/'+input.fps+'초씩 적용했습니다.';
  $('mode').onchange=e=>setMode(e.target.value);$('time').oninput=e=>{playing=false;$('play').textContent='재생';show(Number(e.target.value));};
  $('first').onclick=()=>{playing=false;$('play').textContent='재생';show(diff.firstDifference.tick);};
  $('pose').onclick=()=>{playing=false;$('play').textContent='재생';show(diff.firstPoseDifference.tick);};
  $('play').onclick=()=>{cancelAnimationFrame(animationFrame);playing=!playing;$('play').textContent=playing?'일시 정지':'재생';if(playing){clock=performance.now()-(tick===input.ticks-1?0:tick/input.fps*1000);animationFrame=requestAnimationFrame(loop);}};
  setMode(params.get('mode')||'combo');new ResizeObserver(()=>show(tick)).observe($('a'));
  if(fullBody(active) && !params.has('paused') && !matchMedia('(prefers-reduced-motion: reduce)').matches)$('play').click();
  enableRecorder();
  window.combatReplay={setMode,show,input,report:()=>({comparison:diff,lanes:pairs[active].map(r=>({starts:r.starts,hits:r.hits,maxSocketDelta:r.maxSocketDelta,rows:r.rows}))})};
}
boot().catch(e=>{$('status').textContent='측정 불가 · '+e.message;window.replayError=e.message;console.error(e);});
