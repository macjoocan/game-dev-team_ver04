import * as T from 'three';
import {createWeaponAttachments} from './weapon-attachment.mjs';

const v = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const markerName = 'GripMarker';
const originalNames = ['StudySword_Blade','StudySword_Grip','StudySword_Guard'];
export const loadoutNames = {paired:'기존 검 + 방패',short:'새 한손검',wide:'넓은 손잡이',shield:'왼손 방패',empty:'무장 해제'};

function localFrame(wrist, world) {
  return new T.Matrix4().copy(wrist.matrixWorld).invert().multiply(world);
}
function frameSpec(bone, frame) {
  const p=v(), q=new T.Quaternion();
  frame.decompose(p,q,v());
  return {bone:bone.name,position:p.toArray(),quaternion:q.normalize().toArray()};
}
function normalMaterial(color,metalness=.15) {
  return new T.MeshStandardMaterial({color,roughness:.67,metalness});
}
function mesh(group,name,geometry,color,x,y,z) {
  const part = new T.Mesh(geometry,normalMaterial(color));
  part.name=name;part.position.set(x,y,z);group.add(part);
  return part;
}
function addMarker(group) {
  const marker=new T.Group();marker.name=markerName;group.add(marker);return marker;
}
function addBox(g,name,width,height,depth,color,x,y,z) {
  return mesh(g,name,new T.BoxGeometry(width,height,depth),color,x,y,z);
}
function makeShort(width,length,depth,wide=false) {
  const group=new T.Group();group.name='NewShortSword';addMarker(group);
  addBox(group,'ShortSquareGrip',width,length,depth,wide?0x804467:0x2d7467,0,0,0);
  // The carry grip has no diameter change at any finger. Decorative elements start beyond its ends.
  addBox(group,'ShortPommel',width*1.23,.022,depth*1.23,0xc79654,0,-length/2-.011,0);
  addBox(group,'ShortCrossguard',.158,.022,.044,0xd6a761,0,length/2+.011,0);
  const path=new T.Shape();
  path.moveTo(-.031,0);path.lineTo(.032,0);path.lineTo(.052,.28);
  path.lineTo(.005,.395);path.lineTo(-.025,.29);path.closePath();
  mesh(group,'ShortBlade',new T.ExtrudeGeometry(path,{depth:.012,bevelEnabled:false}),0x77b2c1,0,length/2+.021,-.006);
  if(wide){
    // An intentionally different authored origin also exercises inverse grip-marker alignment.
    const authorRoot=new T.Group();group.position.set(.13,-.04,.06);
    group.rotation.set(.28,-.46,.17);authorRoot.add(group);
    return {id:'wide-sword',template:authorRoot,grip:markerName};
  }
  return {id:'short-sword',template:group,grip:markerName};
}
function makeShield(width,length,depth) {
  const group=new T.Group();group.name='LeftShield';addMarker(group);
  addBox(group,'ShieldGrip',width,length,depth,0x68503d,0,0,0);
  for(const y of [-.07,.07])addBox(group,'ShieldBrace',.022,.024,.094,0xc49969,0,y,.05);
  const outline=new T.Shape();
  outline.moveTo(-.15,.13);outline.lineTo(-.103,.202);outline.lineTo(.103,.202);
  outline.lineTo(.15,.13);outline.lineTo(.114,-.09);outline.lineTo(0,-.205);
  outline.lineTo(-.114,-.09);outline.closePath();
  mesh(group,'ShieldPlate',new T.ExtrudeGeometry(outline,{depth:.021,bevelEnabled:false}),0x4f7580,0,0,.09);
  const boss=mesh(group,'ShieldBoss',new T.SphereGeometry(.048,8,5),0xc7a26f,0,.01,.121);
  boss.scale.z=.55;
  return {id:'signal-shield',template:group,grip:markerName};
}
export function makeEquipment(root) {
  root.updateMatrixWorld(true);
  const right=root.getObjectByName('RightHand'),left=root.getObjectByName('LeftHand');
  const forearm=root.getObjectByName('LeftForeArm');
  if(!forearm?.isBone)throw Error('왼쪽 아래팔 뼈를 찾지 못했습니다.');
  const sourceParts=originalNames.map(name=>root.getObjectByName(name));
  if(sourceParts.some(obj=>!obj?.isMesh||obj.parent!==right))throw Error('기존 검의 손목 연결을 확인해 주세요.');
  const sourceGrip=sourceParts[1];sourceGrip.geometry.computeBoundingBox();
  const box=sourceGrip.geometry.boundingBox,size=box.getSize(v());
  const center=sourceGrip.localToWorld(box.getCenter(v()));
  const x=v(1,0,0).transformDirection(sourceGrip.matrixWorld);
  const y=v(0,0,1).transformDirection(sourceGrip.matrixWorld);
  const z=v().crossVectors(x,y).normalize();
  const frame=new T.Matrix4().makeBasis(x,y,z).setPosition(center);
  const elbowPoint=forearm.getWorldPosition(v()),wristPoint=left.getWorldPosition(v());
  const foreAxis=wristPoint.clone().sub(elbowPoint).normalize(),outward=v(0,1,0);
  outward.addScaledVector(foreAxis,-foreAxis.dot(outward)).normalize();
  const leftFrame=new T.Matrix4().makeBasis(v().crossVectors(foreAxis,outward).normalize(),foreAxis,outward);
  leftFrame.setPosition(elbowPoint.clone().lerp(wristPoint,.78).addScaledVector(outward,.038));
  const rightLocal=localFrame(right,frame),leftLocal=localFrame(left,leftFrame);
  const sourceTemplate=new T.Group();sourceTemplate.name='OriginalSword';
  for(const old of sourceParts){
    const copy=old.clone(false);copy.name='Equipped_'+old.name;
    sourceTemplate.add(copy);old.visible=false;
  }
  const marker=addMarker(sourceTemplate);
  rightLocal.decompose(marker.position,marker.quaternion,marker.scale);
  const templates={
    original:{id:'original-sword',template:sourceTemplate,grip:markerName},
    short:makeShort(size.x,size.z,size.y),
    wide:makeShort(size.x*1.3,size.z,size.y*1.3,true),
    shield:makeShield(size.x,size.z,size.y),
  };
  const sets={paired:{right:templates.original,left:templates.shield},short:{right:templates.short},wide:{right:templates.wide},
    shield:{left:templates.shield},empty:{}};
  const mounts=createWeaponAttachments(root,{right:frameSpec(right,rightLocal),left:frameSpec(forearm,localFrame(forearm,leftFrame))});
  const gripMaterials=new WeakMap(),ghostsByOriginal=new WeakMap();
  function seeGrip(on){
    for(const side of ['right','left']){
      const item=mounts.get(side);if(!item)continue;
      const name={'original-sword':'Equipped_StudySword_Grip','short-sword':'ShortSquareGrip','wide-sword':'ShortSquareGrip','signal-shield':'ShieldGrip'}[item.id];
      const handle=item.model.getObjectByName(name);
      let variants=gripMaterials.get(handle);
      if(!variants){
        if(!on)continue;
        const original=handle.material;
        let ghost=ghostsByOriginal.get(original);
        if(!ghost){
          ghost=original.clone();ghost.transparent=true;ghost.opacity=.22;ghost.depthWrite=false;
          ghostsByOriginal.set(original,ghost);
        }
        variants={original,ghost};gripMaterials.set(handle,variants);
      }
      handle.material=on?variants.ghost:variants.original;
    }
  }
  function equip(id){if(!Object.hasOwn(sets,id))throw Error('알 수 없는 장비 세트');mounts.replaceLoadout(sets[id]);}
  function isolate(slot) {
    for(const side of ['right','left']){const item=mounts.get(side);if(item)item.root.visible=side===slot;}
  }
  function read(){
    root.updateMatrixWorld(true);
    const out={};
    for(const side of ['right','left']){
      const socket=mounts.getSocket(side),item=mounts.get(side);
      const maxDelta=item?Math.max(...socket.matrixWorld.elements.map((a,i)=>Math.abs(a-item.grip.matrixWorld.elements[i]))):null;
      out[side]={id:item?.id??null,parentBone:socket.parent.name,objects:socket.children.length,matrixMaxDelta:maxDelta,
        socketLocal:socket.matrix.toArray(),socketWorld:socket.matrixWorld.toArray()};
      if(side==='right'&&item){
        const gripMesh=item.model.getObjectByName(item.id==='original-sword'?'Equipped_StudySword_Grip':'ShortSquareGrip');
        gripMesh.geometry.computeBoundingBox();const extent=gripMesh.geometry.boundingBox.getSize(v());
        out[side].gripWidthDepthLengthMeters=item.id==='original-sword'?[extent.x,extent.y,extent.z]:[extent.x,extent.z,extent.y];
      }
    }
    const item=mounts.get('right');
    if(item?.id==='original-sword')out.originalSwordWorldMaxDelta=Math.max(...sourceParts.flatMap(source=>
      item.model.getObjectByName('Equipped_'+source.name).matrixWorld.elements.map((n,i)=>Math.abs(n-source.matrixWorld.elements[i]))));
    return out;
  }
  return {mounts,equip,isolate,read,seeGrip,getTemplate:key=>Object.hasOwn(templates,key)?templates[key]:null,gripSize:[size.x,size.y,size.z],frames:{right:rightLocal,left:leftLocal}};
}
