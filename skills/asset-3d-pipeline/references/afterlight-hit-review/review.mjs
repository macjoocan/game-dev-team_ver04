import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { wristReference } from './wrist-strain.mjs';
import { makeLane, visibleCells } from './scene.mjs';

const el=id=>document.getElementById(id);
async function start() {
  const response=await fetch('./scenario.json');
  if(!response.ok) throw new Error('검수 설정을 불러오지 못했습니다.');
  const cfg=await response.json(), loader=new GLTFLoader();
  const [original,candidate,motion,target,texture]=await Promise.all([
    ...['original.glb','candidate.glb','follow-through.glb','target.glb'].map(path=>loader.loadAsync(path)),
    new T.TextureLoader().loadAsync('impact.png')
  ]);
  const ref=wristReference(original.scene,cfg.forearm,cfg.hand), cells=visibleCells(texture,cfg.effect.frames);
  const ids=['a','b'];
  const allLanes=[original,candidate,motion].map((asset,i)=>makeLane(el(['a','b','m'][i]),asset,target,texture,
    i===2?{...cfg,clip:cfg.motionClip}:cfg,ref,cells));
  let lanes=[allLanes[0],allLanes[2]], variant='motion';
  const frames=lanes[0].frames, end=frames.length-1;
  if(allLanes.some(lane=>lane.frames.length!==frames.length || frames.some((row,i)=>row.clipTime!==lane.frames[i].clipTime))) {
    throw new Error('원본과 후보의 클립 시간이 달라 같은 프레임을 비교할 수 없습니다.');
  }
  let frame=Math.min(end,Math.round(cfg.inspectAt*cfg.fps)), range='near', playing=false, startTime=0, startIndex=0, raf=0;
  const digits=v=>v.toFixed(2), at=i=>i==null?'없음':digits(frames[i].clipTime)+'초';
  const setPlayLabel=()=>{el('play').textContent=playing?'일시 정지':frame===end?'다시 재생':'재생';};
  function stop(){playing=false;cancelAnimationFrame(raf);setPlayLabel();}
  function show(index) {
    frame=Math.max(0,Math.min(end,index));
    const row=frames[frame];
    lanes.forEach((lane,i)=>{
      lane.draw(frame,range,el('edges').checked);
      const wrist=lane.frames[frame].wrist, s=lane.scenarios[range];
      const tipStep=lane.frames[frame].blade.tip.distanceTo(lane.frames[Math.max(0,frame-1)].blade.tip)*100;
      el(ids[i]+'-metric').textContent='검끝 이동 '+tipStep.toFixed(1)+'cm　·　손목 길이비　하위 1% '+digits(wrist.p01)+' / 중앙 '+digits(wrist.p50)+' / 상위 1% '+digits(wrist.p99);
      el(ids[i]+'-events').textContent='검 접촉 '+at(s.contact?.frame)+'　피격 자세 '+at(s.reaction)+'　첫 이펙트 '+at(s.fx);
    });
    el('scrub').value=String(frame);el('time').textContent='클립 '+digits(row.clipTime)+'초';
    el('clock').textContent='공격 입력 후 '+row.gameTime.toFixed(3)+'초 · '+frame+' / '+end+' 프레임';
    el('prev').disabled=frame===0;el('next').disabled=frame===end;setPlayLabel();
    for(const b of el('strip').children)b.setAttribute('aria-current',String(Number(b.dataset.frame)===frame));
  }
  function seek(f){stop();show(f);}
  function togglePlay(){
    if(playing){stop();return;}
    if(frame===end)show(0);
    startTime=performance.now();startIndex=frame;playing=true;setPlayLabel();
    function tick(now){
      const t=frames[startIndex].clipTime+(now-startTime)/1000*cfg.rate*Number(el('speed').value);
      const next=Math.min(end,Math.floor(t*cfg.fps+1e-8));
      if(next!==frame)show(next);
      if(next===end)stop();else raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
  }
  function makeStrip() {
    const s=lanes[0].scenarios[range], center=s.contact?.frame??Math.round(cfg.inspectAt*cfg.fps);
    el('strip').replaceChildren();
    for(let f=Math.max(0,center-2); f<=Math.min(end,center+2); f++){
      const tile=document.createElement('button'), picture=document.createElement('canvas'), label=document.createElement('span');
      tile.className='tile';tile.dataset.frame=String(f);tile.setAttribute('aria-label',at(f)+' 원본과 보정본 동시 보기');
      picture.width=240;picture.height=208;
      const ctx=picture.getContext('2d');
      lanes.forEach((lane,i)=>{
        lane.draw(f,range,false);const source=el(i===1 && variant==='motion'?'m':ids[i]);
        const sh=Math.round(source.height*.63), scale=Math.min(picture.width/source.width,104/sh);
        const w=source.width*scale,h=sh*scale;
        ctx.drawImage(source,0,0,source.width,sh,(picture.width-w)/2,i*104+(104-h)/2,w,h);
      });
      label.textContent=(f===center&&s.contact?'접촉 · ':'')+at(f);
      tile.append(picture,label);tile.onclick=()=>seek(f);el('strip').append(tile);
    }
    show(frame);
  }
  function refreshEvents() {
    const s=lanes[0].scenarios[range];
    for(const [id,f] of [['contact',s.contact?.frame],['react',s.reaction],['fx',s.fx]]) {
      el(id).disabled=f==null;el(id).onclick=()=>{if(f!=null)seek(f);};
    }
    el('status').textContent=range==='near'?'한 번의 공격 입력 · 같은 카메라와 재생 시각':'사거리 밖에서 같은 첫 베기 재생';
    document.querySelector('.film h2').textContent=s.contact?'접촉 전후 · 위 원본 / 아래 보정본':'헛스윙 전후 · 위 원본 / 아래 보정본';
  }
  el('work').hidden=false;
  el('scrub').max=String(end);el('scrub').oninput=()=>seek(Number(el('scrub').value));
  el('prev').onclick=()=>seek(frame-1);el('next').onclick=()=>seek(frame+1);el('play').onclick=togglePlay;
  el('speed').onchange=()=>{if(playing){stop();togglePlay();}};
  el('edges').onchange=()=>show(frame);
  el('peak').textContent='손목 '+digits(cfg.inspectAt)+'초';el('peak').onclick=()=>seek(Math.round(cfg.inspectAt*cfg.fps));
  const returnFrame=Math.min(end,Math.round(cfg.inspectAt*cfg.fps)+1);
  el('recovery').textContent='베기 회수 '+at(returnFrame);el('recovery').onclick=()=>seek(returnFrame);
  el('range').onchange=e=>{stop();range=e.target.value;refreshEvents();makeStrip();};
  el('variant').onchange=()=>{
    stop();variant=el('variant').value;lanes=[allLanes[0],allLanes[variant==='skin'?1:2]];
    el('b').hidden=variant!=='skin';el('m').hidden=variant!=='motion';
    el('variant-title').textContent=variant==='motion'?'베기 모션 보정본':'손목 가중치 보정본';
    refreshEvents();makeStrip();
  };
  document.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,select,button,textarea')) return;
    if(e.code==='ArrowLeft'){e.preventDefault();seek(frame-1);}
    if(e.code==='ArrowRight'){e.preventDefault();seek(frame+1);}
    if(e.code==='Space'){e.preventDefault();togglePlay();}
  });
  el('method').textContent='두 화면 모두 원본 손목 경계의 같은 선분 '+ref.edgeCount+'개를 잰다. 기본 자세와 길이가 같으면 1.00이다. 피격 자세는 상대의 머리가 시작 자세에서 1mm 넘게 움직인 첫 표본이다. 이벤트 시간은 클립 기준이다.';
  refreshEvents();makeStrip();
  let resizing=0;
  new ResizeObserver(()=>{cancelAnimationFrame(resizing);resizing=requestAnimationFrame(()=>{makeStrip();});}).observe(el('a'));
  // Evidence reads the same observations the player displays, including misses.
  window.afterlightHitReview={
    report:()=>({schemaVersion:1,clip:cfg.clip,reactionClip:cfg.reactionClip,three:cfg.three,
      inputCount:1,sourceFps:cfg.fps,gameRate:cfg.rate,returnFrame:cfg.returnFrame,sourceHashes:cfg.sources,edgeCount:ref.edgeCount,
      reactionThresholdMeters:cfg.reactionThresholdMeters,inspectionFrame:Math.round(cfg.inspectAt*cfg.fps),
      lanes:allLanes.map((lane,i)=>({variant:['original','skin','motion'][i],frames:lane.frames.map(({frame,clipTime,gameTime,wrist,blade})=>({frame,clipTime,gameTime,wrist,hilt:blade.hilt.toArray(),tip:blade.tip.toArray()})),
        scenarios:lane.scenarios}))}),
    state:()=>({frame,range,playing,variant})
  };
}
start().catch(e=>{el('work').hidden=true;el('status').textContent='검수 화면을 열지 못했습니다. '+e.message;console.error(e);});
