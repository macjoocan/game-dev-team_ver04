import * as T from 'three';

// Each pair maps elapsed game seconds to a fraction of the original performance.
export function sourceTime(swing, elapsed, duration) {
  const keys=swing.keys;
  for(let i=1;i<keys.length;i++){
    const [end,b]=keys[i];
    if(elapsed>end) continue;
    const [start,a]=keys[i-1];
    return duration*T.MathUtils.lerp(a,b,T.MathUtils.clamp((elapsed-start)/(end-start),0,1));
  }
  return duration*keys.at(-1)[1];
}

// Keep the courier's authored finger curl when the body performance comes from another rig.
function fittedClip(body, grip, fingers, sampleTime) {
  const nodes=new Set(fingers.map(b=>b.name));
  const retained=body.tracks.filter(t=>!nodes.has(T.PropertyBinding.parseTrackName(t.name).nodeName));
  for(const bone of fingers){
    const track=grip.tracks.find(t=>t.name===bone.name+'.quaternion');
    const value=track?track.createInterpolant().evaluate(sampleTime):bone.quaternion.toArray();
    retained.push(new T.QuaternionKeyframeTrack(bone.name+'.quaternion',[0],Array.from(value)));
  }
  return new T.AnimationClip(body.name+' '+grip.name,body.duration,retained);
}

export function makeMotionPlayer(mixer, poses, fingers, motion) {
  const {profile,animations}=motion;
  const actions=new Map(), swings=motion.originalFirst?[null,profile.swings[1]]:profile.swings;
  const gripBySet={wide:'AttackDot_WideGrip',paired:'AttackDot_FingerGrip',short:'AttackDot_FingerGrip'};
  for(const swing of swings.filter(Boolean)){
    const body=T.AnimationClip.findByName(animations,swing.clip);
    if(!body)throw Error('전신 베기 클립을 찾지 못했습니다. '+swing.clip);
    poses.set(body.name,body);
    for(const gripName of new Set(Object.values(gripBySet))){
      const grip=poses.get(gripName);
      if(!grip)continue;
      const fitted=fittedClip(body,grip,fingers,profile.gripSampleSeconds);
      poses.set(fitted.name,fitted);
    }
  }
  let playing=new Set();
  function apply(samples,loadout){
    const next=new Map();
    for(const sample of samples){
      const grip=gripBySet[loadout];
      const name=grip && poses.has(sample.clip+' '+grip)?sample.clip+' '+grip:sample.clip;
      let action=actions.get(name);
      if(!action){
        action=mixer.clipAction(poses.get(name)).setLoop(T.LoopOnce,1);
        action.clampWhenFinished=true;actions.set(name,action);
      }
      next.set(action,sample);
    }
    const prior=[...playing];
    if(next.size!==playing.size || [...next.keys()].some((action,i)=>action!==prior[i])){
      for(const action of playing)action.stop();
      playing.clear();
    }
    for(const [action,sample] of next){
      if(!playing.has(action))action.reset().play();
      action.setEffectiveWeight(sample.weight);
      action.time=Math.max(0,Math.min(action.getClip().duration-1e-7,sample.time));
    }
    playing=new Set(next.keys());
    mixer.update(0);
  }
  // Retain the exact composed pose when a transition is interrupted by another input.
  let lastClip=null, anchor=[], changedAt=0, lastSamples=[];
  function samplesFor(clip,time,tick,fps,fadeSeconds,sequenceStart){
    if(clip!==lastClip || sequenceStart){
      anchor=lastSamples;changedAt=tick;lastClip=clip;
    }
    const progress=anchor.length && fadeSeconds>0?T.MathUtils.clamp((tick-changedAt+1)/(fps*fadeSeconds),0,1):1;
    const weight=progress*progress*(3-2*progress);
    const base=weight<1?anchor.filter(s=>s.clip!==clip).map(s=>({...s,weight:s.weight*(1-weight)})):[];
    const incoming=1-base.reduce((sum,s)=>sum+s.weight,0);
    lastSamples=[...base,{clip,time,weight:incoming}];
    return lastSamples;
  }
  return {apply,samplesFor,swings};
}
