const digits=['thumb','index','middle','ring','pinky'];
export function selectHandTriangles(mesh,slot){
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
