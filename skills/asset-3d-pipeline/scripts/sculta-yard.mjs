// Original modular industrial yard. Sculta-Pipe uses metres and Z up.
const colors={
 iron:'253846', blue:'425f6c', trim:'7095a0', dark:'16242c', brass:'dfa04d', copper:'ac633b',
 amber:'ffc063', fire:'ffdf98', sky:'378791', cyan:'1aa9c1', ice:'63d7ec', crystal:'135672',
 stone:'706969', clay:'884a3d', brick:'aa6247', soot:'582f2c', wood:'985536', oak:'c97c43', plank:'ac6336'
};
export function yard(lod=0){
 let lines=[],n=0;
 function piece(color,geometry,at,rotate){
   const rgb=colors[color].match(/../g).map(v=>parseInt(v,16)/255).map(v=>v.toFixed(4));
   const emission={amber:'1,0.57,0.14',fire:'1,0.65,0.17',sky:'0.04,0.24,0.27',cyan:'0.01,0.39,0.47',ice:'0.18,0.55,0.60'}[color];
   const metal=['iron','brass','blue','copper','trim'].includes(color)?0.32:0;
   const vec=v=>v.map(i=>Number(i.toFixed(5))).join(',');
   lines.push(color+'_'+(++n)+' = '+geometry+(rotate?' | rot('+vec(rotate)+')':'')+' | move('+vec(at)+') | mat("AL_'+color+'",color=('+rgb.join(',')+'),metallic='+metal+',roughness=0.68'+(emission?',emissive=('+emission+')':'')+') | flat()');
 }
 function box(m,x,y,z,w,d,h,b=0,r){
   piece(m,'box('+[w,d,h]+')'+(b&&!lod?' | bevel(vertical,'+b+')':''),[x,y,z],r);
 }
 function disc(m,x,y,z,a,b,h,s=12,r){
   const segments=lod?Math.max(6,Math.floor(s*.62)):s;
   piece(m,'cone('+[a,b,h]+',segs='+segments+')',[x,y,z],r);
 }
 function beam(m,a,b,w){
   const [x,y,z]=b.map((v,i)=>v-a[i]),l=Math.hypot(x,y,z);
   box(m,a[0]+x/2,a[1]+y/2,a[2]+z/2,l,w,w,0,[0,-Math.asin(z/l)*180/Math.PI,Math.atan2(y,x)*180/Math.PI]);
 }
 const end=()=>{const script=lines.join('\n')+'\n';n=0;lines=[];return script};
 const result={};
 // Factory with clerestory roof, ribbed siding and a light above its loading bay.
 box('dark',0,0,.16,4.44,3.46,.32,.08);
 box('clay',0,0,1.93,4,3,3.32,.05);
 for(const z of [.4,2.32,3.54])box('iron',0,0,z,4.14,3.16,.14);
 for(const x of [-1.97,1.97])for(const y of [-1.47,1.47]){
   box('blue',x,y,1.99,.2,.2,3.38,.02);
   for(const z of [.58,2.27,3.43])box('trim',x,y,z,.24,.24,.115)
 }
 for(const side of [-1,1]){
   for(const x of [-1.33,0,1.33]){
     const y=1.53*side;
     box('dark',x,y,2.94,1.14,.1,.94);
     for(let i=-1;i<=1;i++)for(const j of [-1,1])box((x===0||i===1&&x>0)&&side<0?'amber':'sky',x+i*.344,y+side*.065,2.94+.203*j,.304,.048,.35)
   }
   for(let j=0;j<3;j++){
     const x=2.04*side,y=j-1;
     box('iron',x,y,2.86,.1,.86,.8);
     for(let k of [-1,1])box(j===1?'amber':'sky',x+.06*side,y+.18*k,2.86,.07,.29,.67);
     box('iron',x,y,1.3,.095,.83,1.28);
     for(let h=0;h<(lod?3:6);h++)box('blue',x+.07*side,y,.83+h*(lod?.42:.19),.1,.74,.09)
   }
 }
 for(let i=0;i<11;i++)box(i%2?'blue':'iron',-1.8+i*.36,1.54,1.35,.32,.08,1.7);
 box('dark',-.39,-1.58,1.29,2.07,.18,1.89);
 for(let j=0;j<8;j++)box(j%2?'iron':'blue',-.39,-1.699,.53+.2*j,1.8,.08,.183);
 for(let s of [-1,1])box('copper',-.39+s,-1.7,1.23,.1,.16,1.95);
 box('iron',-.39,-1.8,2.27,2.39,.64,.115,.048);
 box('brass',-.39,-2.114,2.27,2.32,.05,.07);
 box('fire',-.39,-1.825,2.16,1.56,.19,.09);
 box('iron',1.17,-1.56,1.25,.78,.22,1.45,.04);
 for(let i of [-1,1])box('amber',1.17+.154*i,-1.686,1.52,.25,.047,.57);
 box('brass',1.17,-1.71,1,.34,.062,.074);
 for(const x of [-1.97,1.97])for(const z of [.74,2.5,3.26])disc('brass',x,-1.6,z,.044,.044,.086,8,[90,0,0]);
 if(!lod)for(let j=0;j<9;j++)for(const x of [-1.73,.737,1.72])
   box(j%3===0?'brick':'soot',x+(j%2)*.053,-1.511,.56+j*.182,.195,.034,.099);
 for(const s of [-1,1]){
   const r=[s*-21,0,0];
   box('blue',0,.857*s,3.94,4.51,1.89,.14,0,r);
   for(let j=-3;j<=3;j++)box('iron',j*.66,.857*s,4.021,.065,1.91,.066,0,r);
   box('iron',0,1.74*s,3.63,4.58,.11,.18);
   for(const x of [-2.08,2.08])box('copper',x,.857*s,4.044,.11,1.94,.072,0,r)
 }
 box('iron',0,0,4.32,4.57,.16,.17);
 for(const s of [-1,1])piece('clay','extrude2d([(-1.55,0),(1.55,0),(0,0.65)],-0.09,0.09)',[s*1.96,0,3.56],[90,0,90]);
 for(let j=0;j<2;j++){
   const x=-1.32+j*.69,z=5.68-j*.55;
   disc('soot',x,.59,(z+3.89)*.5,.3,.218,z-3.89,14);
   for(let h of [4.28,z-.34,z])disc(h===z?'iron':'copper',x,.59,h,.277,.277,.143,14);
   disc('dark',x,.59,z+.072,.188,.188,.013,14)
 }
 result.factory=end();
 // Lamp.
 disc('iron',0,0,.08,.35,.35,.16,8);
 for(const [z,b,t,h,m]of [[.21,.295,.25,.13,'brass'],[.56,.226,.153,.62,'blue'],[.9,.196,.195,.106,'iron'],[1,.15,.105,.14,'copper'],[1.96,.103,.073,1.86,'iron'],[2.85,.128,.128,.18,'blue'],[3.01,.14,.07,.17,'brass'],[3.15,.079,.008,.18,'iron']])disc(m,0,0,z,b,t,h);
 for(const z of [1.13,2.37,2.75,2.95])disc('brass',0,0,z,.123,.123,.059);
 box('iron',.4,0,2.85,1.16,.13,.127,.021);
 beam('copper',[0,0,2.41],[.62,0,2.84],.077);
 disc('iron',.82,0,2.69,.068,.068,.29);
 for(const [z,b,t,h,m]of [[2.61,.13,.065,.15,'brass'],[2.48,.388,.13,.15,'blue'],[2.392,.39,.394,.054,'brass'],[2.15,.192,.277,.461,'fire'],[1.905,.244,.244,.071,'iron'],[1.825,.055,.215,.12,'brass'],[1.73,.015,.056,.085,'iron']])disc(m,.82,0,z,b,t,h,8);
 for(let j=0;j<6;j++){let a=j*Math.PI/3;beam('iron',[.82+.19*Math.cos(a),.19*Math.sin(a),1.92],[.82+.285*Math.cos(a),.285*Math.sin(a),2.4],.033)}
 result.lamp=end();
 // Banded shipping crate.
 box('soot',0,0,.57,1.16,1.16,1.08,.04);
 for(let s of [-1,1]){
   for(let j=-2;j<=2;j++){
     box(j%2?'wood':'plank',j*.215,s*.58,.57,.202,.044,.895);
     box(j%2?'oak':'wood',s*.58,j*.215,.57,.044,.202,.895)
   }
   for(let k of [-1,1]){
     box('oak',s*.55,k*.55,.57,.136,.136,1.04,.018);
     for(const z of [.118,1.022]){
       box('iron',s*.55,k*.55,z,.194,.194,.229,.024);
       if(!lod)disc('brass',s*.55,k*.657,z,.037,.037,.03,8,[90,0,0])
     }
   }
   for(const z of [.072,1.068]){
     box('oak',0,s*.55,z,1.18,.14,.144);box('oak',s*.55,0,z,.14,1.08,.144)
   }
   beam('oak',[-.49,s*.616,.137],[.49,s*.616,1.003],.096);
   beam('plank',[s*.616,-.49,.14],[s*.616,.49,1.0],.094);
   box('iron',s*.315,0,1.142,.089,1.254,.047);
   box('iron',s*.315,-.636,.572,.089,.04,1.14);
   box('iron',s*.315,.636,.572,.089,.04,1.14)
 }
 for(let i=-2;i<=2;i++)box(i%2?'plank':'wood',0,i*.185,1.1,.95,.174,.05);
 box('brass',0,-.674,.57,.209,.033,.209,0,[0,45,0]);
 box('dark',0,-.696,.57,.116,.02,.116,0,[0,45,0]);
 result.crate=end();
 // Faceted power cell.
 for(const [z,r,b,h,m]of [[.09,.67,.67,.18,'iron'],[.21,.621,.552,.104,'copper'],[.29,.523,.523,.091,'blue'],[.353,.496,.496,.06,'cyan'],[.412,.54,.54,.08,'iron']])disc(m,0,0,z,r,b,h,10);
 for(let j=0;j<8;j++){
  const a=j*45,d=a*Math.PI/180;
  box('brass',Math.cos(d)*.564,Math.sin(d)*.564,.327,.123,.135,.31,.012,[0,0,a])
 }
 for(const [x,y,h,r,t,m]of [[0,.04,1.63,.34,-6,'cyan'],[-.32,-.13,.91,.18,-29,'crystal'],[.27,-.173,1.04,.214,25,'sky'],[.11,-.31,.61,.125,12,'ice']]){
   const p=(z,dx=0)=>[x+Math.sin(t*Math.PI/180)*z+dx,y,.32+Math.cos(t*Math.PI/180)*z];
   piece(m,'cone('+r*.65+','+r+','+h*.72+',segs=6)',p(h*.36),[0,t,0]);
   piece(m==='cyan'?'ice':'cyan','cone('+r+',0.008,'+h*.28+',segs=6)',p(h*.86),[0,t,0])
 }
 result.crystal=end();return result;
}
