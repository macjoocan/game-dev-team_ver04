import * as T from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { bindWristProbe } from './wrist-strain.mjs';
import { sweptBladeContact } from './swept-blade-contact.mjs';
import { firstBladeContact } from './blade-contact-review.mjs';

function posePlayer(root, clips, name) {
  const clip=T.AnimationClip.findByName(clips,name);
  if (!clip) throw new Error('클립을 찾을 수 없습니다. '+name);
  const mixer=new T.AnimationMixer(root), action=mixer.clipAction(clip);
  action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
  return {duration:clip.duration, set(t) {
    // A key authored at .60 can be stored as .600000024 in glTF.
    action.time=Math.min(clip.duration,Math.max(0,t)+1e-7);
    mixer.update(0);root.updateMatrixWorld(true);
  }};
}

function endpoints(blade) {
  const g=blade.geometry, p=g.attributes.position;
  g.computeBoundingBox();
  return [g.boundingBox.min.z,g.boundingBox.max.z].map(z=>{
    const box=new T.Box3(), v=new T.Vector3();
    for(let i=0;i<p.count;i++) if (p.getZ(i)===z) box.expandByPoint(v.fromBufferAttribute(p,i));
    return box.getCenter(v);
  });
}

export function visibleCells(texture, count) {
  const img=texture.image, c=document.createElement('canvas');
  if(!img.width || img.width%count) throw new Error('이펙트 시트의 셀 너비를 확인하세요.');
  c.width=img.width;c.height=img.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0);
  const rgba=ctx.getImageData(0,0,c.width,c.height).data, width=c.width/count;
  return Array.from({length:count},(_,cell)=>{
    for(let y=0;y<c.height;y++) for(let x=cell*width;x<(cell+1)*width;x++) {
      const i=(y*c.width+x)*4;
      if(rgba[i+3]>0 && Math.max(rgba[i],rgba[i+1],rgba[i+2])>0) return true;
    }
    return false;
  });
}

function wristInset(root, ref, scene) {
  const lines=[];
  for(const part of ref.parts) {
    const mesh=part.path.split('/').filter(Boolean).reduce((o,k)=>o.children[Number(k)],root);
    const g=mesh.geometry, indices=g.index.array;
    const local=g.clone(), crop=[], names=mesh.skeleton.bones.map(b=>b.name);
    const mask=Array.from({length:g.attributes.position.count},(_,v)=>{
      let influence=0;
      for(let n=0;n<4;n++){
        const bone=names[g.attributes.skinIndex.getComponent(v,n)];
        if(bone===ref.forearm || bone===ref.hand || /_r$/.test(bone)) influence+=g.attributes.skinWeight.getComponent(v,n);
      }
      return influence>.45;
    });
    for(let i=0;i<indices.length;i+=3) if(mask[indices[i]]||mask[indices[i+1]]||mask[indices[i+2]]) crop.push(indices[i],indices[i+1],indices[i+2]);
    local.setIndex(crop);
    const skin=new T.SkinnedMesh(local,mesh.material);
    mesh.add(skin);skin.bind(mesh.skeleton,mesh.bindMatrix);skin.layers.set(1);skin.frustumCulled=false;
    const array=new Float32Array(part.edges.length*6), geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(array,3));
    const color=new T.LineBasicMaterial({color:0xffb65b,depthTest:false,transparent:true,opacity:.86});
    const overlay=new T.LineSegments(geometry,color);
    overlay.layers.set(1);overlay.frustumCulled=false;overlay.renderOrder=10;scene.add(overlay);
    lines.push({mesh,edges:part.edges,overlay,array});
  }
  const tmp=new T.Vector3();
  return enabled=>{
    for(const {mesh,edges,overlay,array} of lines) {
      overlay.visible=enabled;
      if(!enabled) continue;
      edges.forEach(({a,b},i)=>{
        mesh.getVertexPosition(a,tmp).applyMatrix4(mesh.matrixWorld).toArray(array,6*i);
        mesh.getVertexPosition(b,tmp).applyMatrix4(mesh.matrixWorld).toArray(array,6*i+3);
      });
      overlay.geometry.attributes.position.needsUpdate=true;
    }
  };
}

export function makeLane(canvas, asset, opponent, texture, cfg, ref, cells) {
  const root=asset.scene, scene=new T.Scene();
  scene.background=new T.Color(0x24363b);
  root.scale.setScalar(cfg.scale);root.rotation.y=Math.PI/2;scene.add(root);
  const weapon=root.getObjectByName(cfg.blade), wrist=root.getObjectByName(cfg.hand);
  if(!weapon?.isMesh || !wrist) throw new Error('검과 오른손 장착점을 확인하세요.');
  const [hilt,tip]=endpoints(weapon);
  root.traverse(o=>{if(o.isMesh && o.name.startsWith('StudySword')) o.layers.enable(1);});
  const actor=posePlayer(root,asset.animations,cfg.clip), measure=bindWristProbe(root,ref);
  const frames=[];
  for (let frame=0;frame<=Math.ceil(actor.duration*cfg.fps);frame++) {
    const clipTime=Math.min(frame/cfg.fps,actor.duration), gameTime=clipTime/cfg.rate;
    actor.set(clipTime);
    frames.push({frame,clipTime,gameTime,wrist:measure(),blade:{hilt:weapon.localToWorld(hilt.clone()),tip:weapon.localToWorld(tip.clone())}});
  }
  const inset=wristInset(root,ref,scene), target=clone(opponent.scene);
  const matte=new T.MeshStandardMaterial({color:0x879995,roughness:.94});
  target.traverse(o=>{if(o.name.startsWith('StudySword')) o.visible=false; if(o.isMesh){o.material=matte;o.frustumCulled=false;}});
  target.scale.setScalar(cfg.scale);target.rotation.y=-Math.PI/2;scene.add(target);
  const hitClip=posePlayer(target,opponent.animations,cfg.reactionClip), head=target.getObjectByName(cfg.reactionBone);
  if(!head) throw new Error('피격 자세를 확인할 뼈가 없습니다.');
  const map=texture.clone();map.colorSpace=T.SRGBColorSpace;map.magFilter=map.minFilter=T.NearestFilter;map.generateMipmaps=false;map.repeat.x=1/cfg.effect.frames;
  const flash=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false}));
  flash.scale.setScalar(cfg.effect.size);scene.add(flash);
  const floor=new T.Mesh(new T.PlaneGeometry(30,30),new T.MeshStandardMaterial({color:0x283c41,roughness:1}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.015;scene.add(floor);
  const grid=new T.GridHelper(14,28,0x557173,0x344d50);grid.position.y=-.011;scene.add(grid);
  const sky=new T.HemisphereLight(0xe3eff1,0x6e7170,2.1);
  const key=new T.DirectionalLight(0xffddb2,2.2);key.position.set(-2,4,3);
  const rim=new T.DirectionalLight(0x91cdd2,1.2);rim.position.set(3,2,-3);
  for(const light of [sky,key,rim]){light.layers.enableAll();scene.add(light);}
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);renderer.autoClear=false;
  const main=new T.OrthographicCamera(-2,2,1.2,-1.2,.01,30);
  const close=new T.OrthographicCamera(-.35,.35,.15,-.15,.005,12);close.layers.set(1);
  const eye=new T.Vector3(), hand=new T.Vector3(), half=new T.Vector3(...cfg.halfSize);
  const scenarios={};
  for (const [name,x] of [['near',cfg.targetX],['far',cfg.targetX+cfg.missOffset]]) {
    target.position.x=x;hitClip.set(0);
    const neutral=head.getWorldPosition(new T.Vector3());
    const box=new T.Box3().setFromCenterAndSize(new T.Vector3(x,cfg.targetY,0),half.clone().multiplyScalar(2));
    const contact=firstBladeContact(frames,cfg.active,box,sweptBladeContact);
    const samples=frames.map(row=>{
      const age=contact?row.gameTime-contact.gameTime:-1;
      hitClip.set(Math.max(0,age));
      const headMm=head.getWorldPosition(eye).distanceTo(neutral)*1000;
      const cell=Math.floor(age*cfg.effect.fps+1e-8);
      return {age,headMm,fx:cell>=0 && cell<cells.length && cells[cell]?cell:null};
    });
    const firstReaction=samples.findIndex(s=>s.age>=0 && s.headMm>cfg.reactionThresholdMeters*1000);
    const firstFx=samples.findIndex(s=>s.fx!==null);
    scenarios[name]={x,contact,samples,reaction:firstReaction<0?null:firstReaction,fx:firstFx<0?null:firstFx};
  }

  function draw(frame,range,showEdges=true) {
    const row=frames[frame], seq=scenarios[range], s=seq.samples[frame];
    actor.set(row.clipTime);target.position.x=seq.x;hitClip.set(Math.max(0,s.age));
    flash.visible=s.fx!==null;
    if(flash.visible){flash.position.fromArray(seq.contact.point);map.offset.x=s.fx/cfg.effect.frames;}
    inset(showEdges);wrist.getWorldPosition(hand);
    const w=Math.max(80,Math.round(canvas.clientWidth)), h=Math.max(100,Math.round(canvas.clientHeight)), lower=Math.round(h*.37);
    if(canvas.width!==w || canvas.height!==h) renderer.setSize(w,h,false);
    function pass(cam,bottom,height,halfHeight,focus,offset,bg) {
      cam.top=halfHeight;cam.bottom=-halfHeight;cam.right=halfHeight*w/height;cam.left=-cam.right;
      cam.position.copy(focus).add(offset);cam.lookAt(focus);cam.updateProjectionMatrix();
      scene.background.setHex(bg);renderer.setViewport(0,bottom,w,height);renderer.setScissor(0,bottom,w,height);
      renderer.clear();renderer.render(scene,cam);
    }
    renderer.setScissorTest(true);
    const focus=new T.Vector3(seq.x*.44,1.06,.07), dist=Math.max(1.25,(seq.x+.95)*(h-lower)/(w*1.65));
    pass(main,lower,h-lower,dist,focus,new T.Vector3(-2.4,.85,5.2),0x26393e);
    pass(close,0,lower-1,Math.max(.117,.30*lower/w),hand,new T.Vector3(-.23,.13,.70),0x34454a);
    renderer.setScissorTest(false);
  }
  return {frames,scenarios,draw};
}
