// Fixed game ticks. Wall-clock time is used only when playing the recorded poses in the viewer.
import * as T from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {makeEquipment,loadoutNames} from './hand-props.mjs';
import {sweptBladeContact} from '../impact-review/swept-blade-contact.mjs';
import {makeMotionPlayer,sourceTime} from './combat-phrasing.mjs';

const vector = () => new T.Vector3();
const rounded = numbers => Array.from(numbers, n => {
  if (!Number.isFinite(n)) throw Error('손 또는 검의 변환값을 측정할 수 없습니다.');
  return Math.round(n*1e6)/1e6;
});
function requiredClip(list, name) {
  const clip=T.AnimationClip.findByName(list,name);
  if (!clip) throw Error('클립 누락 '+name);
  return clip;
}
function bladeEnds(mesh, original) {
  const attr=mesh.geometry.attributes.position, axis=original?'z':'y';
  mesh.geometry.computeBoundingBox();
  return ['min','max'].map(side=>{
    const edge=mesh.geometry.boundingBox[side][axis], bounds=new T.Box3(), v=vector();
    for(let i=0;i<attr.count;i++) if(v.fromBufferAttribute(attr,i)[axis]===edge) bounds.expandByPoint(v);
    return bounds.getCenter(vector());
  });
}
export function validateInput(input) {
  if(input?.version!==1 || !Number.isInteger(input.fps) || input.fps<=0 || input.fps>240 ||
     !Number.isInteger(input.ticks) || input.ticks<1 || input.ticks>3600 || !Number.isFinite(input.startX) ||
     !Number.isFinite(input.speed) || !Array.isArray(input.events)) throw Error('재생 틱·속도·입력 목록을 확인하세요.');
  const f=input.followUp;
  if(!f?.clip || !(Number.isFinite(f.rate)&&f.rate>0) || !Array.isArray(f.active) || f.active.length!==2 ||
     !f.active.every(Number.isFinite) || f.active[0]<0 || f.active[0]>f.active[1]) throw Error('둘째 베기 설정을 확인하세요.');
  let previous=-1;
  for(const e of input.events){
    if(!Number.isInteger(e?.tick) || e.tick<previous || e.tick<0 || e.tick>=input.ticks ||
       !(e.action==='attack' || (e.action==='run' && typeof e.value==='boolean') ||
         (e.action==='equip' && Object.hasOwn(loadoutNames,e.value)))) throw Error('재생 입력이 잘못되었습니다.');
    previous=e.tick;
  }
}
export function makeReplay(asset, bank, cfg, input, dropFollowUp=false, motion=null) {
  validateInput(input);
  const root=clone(asset.scene), equipment=makeEquipment(root);
  root.rotation.y=Math.PI/2; root.scale.setScalar(cfg.scale);
  const mixer=new T.AnimationMixer(root), actions=new Map(), ends=new WeakMap();
  const clips=asset.animations, first=requiredClip(clips,cfg.motionClip);
  const second=requiredClip(bank.animations,input.followUp.clip);
  const right=root.getObjectByName('RightHand'),left=root.getObjectByName('LeftHand');
  const fingers=['thumb','index','middle','ring','pinky'].flatMap(name=>[1,2,3].map(i=>root.getObjectByName(name+'_0'+i+'_r')));
  if(fingers.some(b=>!b?.isBone) || !right?.isBone || !left?.isBone) throw Error('손 뼈가 누락되었습니다.');
  const poses=new Map([first,second, requiredClip(clips,'RunDot'),requiredClip(clips,'Idle')].map(c=>[c.name,c]));
  for(const name of ['AttackDot_FingerGrip','AttackDot_WideGrip']){
    const clip=T.AnimationClip.findByName(clips,name);
    if(clip) poses.set(name,clip);
  }
  const player=motion?makeMotionPlayer(mixer,poses,fingers,motion):null;
  for(const track of second.tracks){
    const node=T.PropertyBinding.parseTrackName(track.name).nodeName;
    if(node && !T.PropertyBinding.findNode(root,node)) throw Error('둘째 베기 뼈 연결 누락 '+node);
  }
  let activeAction=null, equipped=null;
  function pose(row){
    if(equipped!==row.loadout){equipment.equip(row.loadout);equipped=row.loadout;}
    if(player){
      player.apply(row.samples,row.loadout);
      root.position.x=row.x;root.updateMatrixWorld(true);return;
    }
    const clip=poses.get(row.clip);
    if(!actions.has(clip)) actions.set(clip,mixer.clipAction(clip).setLoop(T.LoopOnce,1));
    const action=actions.get(clip);
    if(activeAction!==action){activeAction?.stop(); action.reset().play(); activeAction=action;}
    action.time=Math.min(clip.duration,row.time+1e-7);
    mixer.update(0);root.position.x=row.x;root.updateMatrixWorld(true);
  }
  function blade(){
    const item=equipment.mounts.get('right');
    if(!item) return null;
    const original=item.id==='original-sword';
    const mesh=item.model.getObjectByName(original?'Equipped_StudySword_Blade':'ShortBlade');
    if(!ends.has(mesh.geometry)) ends.set(mesh.geometry,bladeEnds(mesh,original));
    const [a,b]=ends.get(mesh.geometry);
    return {hilt:mesh.localToWorld(a.clone()),tip:mesh.localToWorld(b.clone())};
  }
  const box=new T.Box3().setFromCenterAndSize(new T.Vector3(cfg.targetX,cfg.targetY,0),new T.Vector3(...cfg.halfSize).multiplyScalar(2));
  const rows=[],hits=[],starts=[];
  const bodyBones=['Hips','Head','RightForeArm','LeftFoot','RightFoot'].map(name=>root.getObjectByName(name));
  let x=input.startX, run=false, loadout='paired', chain=0, start=0, queued=false, alreadyHit=false;
  let previousBlade=null,lastLoadout=null,eventIndex=0,lastMotion=null, locomotionStart=0;
  function startSwing(tick,index){chain=index;start=tick;queued=false;alreadyHit=false;previousBlade=null;starts.push({tick,index});}
  for(let tick=0;tick<input.ticks;tick++){
    while(input.events[eventIndex]?.tick===tick){
      const e=input.events[eventIndex++];
      if(e.action==='run') run=e.value;
      else if(e.action==='equip') loadout=e.value;
      else if(!chain) startSwing(tick,1);
      else if(chain===1 && !dropFollowUp) queued=true;
    }
    const rate=chain===2?input.followUp.rate:cfg.rate, elapsed=(tick-start)/input.fps;
    const currentSwing=player && chain?player.swings[chain-1]:null;
    const fullDuration=currentSwing?currentSwing.keys.at(-1)[0]:(chain===1?first:second).duration/rate;
    const chainAt=currentSwing?.chainAt ?? (motion?.originalFirst?motion.profile.originalFirstChainAt:fullDuration);
    const endTime=chain===1 && queued?Math.min(chainAt,fullDuration):fullDuration;
    if(chain && elapsed>=endTime-1e-6){
      if(chain===1 && queued) startSwing(tick,2);
      else {chain=0;queued=false;previousBlade=null;}
    }
    const swing=player && chain?player.swings[chain-1]:null;
    let clip,time;
    if(chain){
      const grip=loadout==='wide'?'AttackDot_WideGrip':['short','paired'].includes(loadout)?'AttackDot_FingerGrip':null;
      clip=swing?swing.clip:chain===2?second.name:poses.has(grip)?grip:first.name;
      const age=(tick-start)/input.fps;
      time=swing?sourceTime(swing,age,poses.get(clip).duration):age*(chain===2?input.followUp.rate:cfg.rate);
    }else{
      clip=run?'RunDot':'Idle';
      if(lastMotion!==clip) locomotionStart=tick;
      time=((tick-locomotionStart)/input.fps)%poses.get(clip).duration;
      if(run)x+=input.speed/input.fps;
    }
    lastMotion=clip;
    const row={tick,phase:chain?'slash'+chain:run?'run':'idle',clip,time,x,loadout,queued,attacks:starts.length};
    if(player){
      // The legacy action samples just beyond each key of this stepped clip.
      // Preserve its clock and unblended pose until a second attack actually starts.
      const native=motion.originalFirst && starts.at(-1)?.index!==2;
      const fade=native?0:swing?.blend??motion.profile.locomotionBlend;
      row.samples=player.samplesFor(clip,native?time+1e-7:time,tick,input.fps,fade,chain && tick===start);
    }
    pose(row);
    const mount=equipment.mounts.get('right'), current=blade(), [lo,hi]=swing?swing.active:chain===2?input.followUp.active:cfg.active;
    const contactTime=swing?(tick-start)/input.fps:time;
    if(chain && !alreadyHit && current && contactTime>=lo-1e-7 && contactTime<=hi+1e-7){
      const hit=sweptBladeContact(lastLoadout===loadout && previousBlade ? previousBlade:current,current,box);
      if(hit){alreadyHit=true;hits.push({tick,attack:chain,point:rounded(hit.point.toArray())});}
      previousBlade=current;
    }else previousBlade=null;
    lastLoadout=loadout;
    const attachment=equipment.read();
    row.hits=hits.length;
    row.wrist=rounded(right.matrixWorld.elements);row.leftWrist=rounded(left.matrixWorld.elements);
    row.fingers=rounded(fingers.flatMap(b=>b.quaternion.toArray()));
    row.grip=mount?rounded(mount.grip.matrixWorld.elements):null;
    row.blade=current?rounded([...current.hilt.toArray(),...current.tip.toArray()]):null;
    row.body=rounded(bodyBones.flatMap(b=>b.getWorldPosition(vector()).toArray()));
    row.socketDelta=Math.max(attachment.right.matrixMaxDelta??0,attachment.left.matrixMaxDelta??0);
    rows.push(row);
  }
  return {root,right,equipment,pose,rows,hits,starts, maxSocketDelta:Math.max(...rows.map(r=>r.socketDelta))};
}
const differs=(a,b,k)=>JSON.stringify(a[k])!==JSON.stringify(b[k]);
export function compare(a,b) {
  if(!a.rows.length || a.rows.length!==b.rows.length)throw Error('같은 길이의 재생이 필요합니다.');
  const fields=['phase','queued','attacks','hits','x','loadout','wrist','leftWrist','grip','fingers','blade'];
  let firstDifference=null,firstPoseDifference=null;
  for(let i=0;i<a.rows.length;i++){
    const changed=fields.filter(k=>differs(a.rows[i],b.rows[i],k));
    if(changed.length && !firstDifference)firstDifference={tick:i,fields:changed};
    if(!firstPoseDifference && changed.some(k=>['x','loadout','wrist','leftWrist','grip','fingers','blade'].includes(k)))firstPoseDifference={tick:i,fields:changed};
  }
  return {ticks:a.rows.length,firstDifference,firstPoseDifference};
}
